"""Run LocalShelf's guest connector for a single paired JijaReads request.

The pinned upstream module is installed separately. No Calibre library, book
files, login credentials or browser cookies are used by this adapter.
"""
import contextlib
import hashlib
import hmac
import http.cookiejar
import io
import json
from pathlib import Path
import re
import sys
import types
import unicodedata
import urllib.error
from urllib.parse import quote
import urllib.request as web

ROOT = Path(__file__).resolve().parents[1] / ".cache" / "localshelf"
REVISION = "57f6677fb27e1f6da7186b032ba38f067d1a2b12"
FILES = {
    "SHELFBRIDGE-LICENSE": "6e81dab82b10575bec5a800163da3e5c2bf63bf7285889967e645b75b410a7e7",
    "zlibrary.py": "beae236072cf2cc6eb805794901f91afc97a2dd6f2befafb9f29ef36c669a86e",
}
ORIGIN = "https://z-lib.sk"
MAX_PAGE = 3_000_000
MISSING, VERIFY, LIMIT, FAILED = 10, 11, 12, 13


def verified(name, data):
    if not hmac.compare_digest(hashlib.sha256(data).hexdigest(), FILES[name]):
        raise ValueError("Unexpected LocalShelf version")
    return data


def install():
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    for name in FILES:
        path = ROOT / name
        if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == FILES[name]:
            continue
        url = f"https://raw.githubusercontent.com/alexchomiak/localshelf/{REVISION}/server/{name}"
        with web.urlopen(url, timeout=15) as response:
            data = verified(name, response.read(100_000))
        path.write_bytes(data)
    print(f"Verified LocalShelf connector {REVISION[:12]}")


def load_connector():
    # Load the exact bytes we verified. Never fetch code during book requests.
    source = verified("zlibrary.py", (ROOT / "zlibrary.py").read_bytes())
    module = types.ModuleType("localshelf_zlibrary")
    exec(compile(source, "localshelf/zlibrary.py", "exec"), vars(module))
    return module


class MemoryBook:
    suffix = ".epub"

    def __init__(self):
        self.content = io.BytesIO()

    def open(self, mode):
        if mode != "xb" or self.content.tell():
            raise ValueError("Unexpected second write")
        return contextlib.nullcontext(self.content)


class BrowserCheck(Exception):
    pass


def read_page(client, url, timeout=8):
    req = web.Request(url, headers={"User-Agent": "LocalShelf/1.0"})
    try:
        page = client.open(req, timeout=timeout)
    except urllib.error.HTTPError as error:
        if error.code in (403, 503):
            with error:
                text = error.read(65_536).lower()
                if b"checking your browser" in text or b"verifying your browser" in text:
                    raise BrowserCheck() from None
                raise ValueError("Search unavailable") from None
        raise
    with page:
        data = page.read(MAX_PAGE + 1)
        if len(data) > MAX_PAGE or page.status != 200:
            raise ValueError("Incomplete search")
        lower = data[:65536].lower()
        if (b"checking your browser" in lower or b"verifying your browser" in lower) and not (
                b"<z-bookcard" in lower or b"data-book_id" in lower or b"book-item" in lower):
            raise BrowserCheck()
        return data


def normalized(value):
    value = unicodedata.normalize("NFKD", value.casefold()).replace("&", " and ")
    return "".join(c for c in value if c.isalnum())


def matches(item, titles, author, limit):
    if item["format"] != "epub" or item["size"] > limit:
        return False
    if not author or not item["title"] or normalized(item["title"]) not in titles:
        return False
    creator = item.get("author") or ""
    if creator.count(",") == 1:
        surname, given = creator.split(",")
        creator = given + " " + surname
    return normalized(creator) == author


def choose(rows, request):
    titles = {normalized(t) for t in request["titles"]}
    author = normalized(request["author"])
    for item, (reference, _) in rows:
        if matches(item, titles, author, request["limit"]):
            return reference
    return None


DETAILS = re.compile(r"/book/([0-9]{1,20})(?:/[A-Za-z0-9]{1,128}(?:/[A-Za-z0-9_-]{1,180}(?:\.html)?)?)?/?")
PARTIAL = re.compile(r"\b(?:sample|sampler|preview|excerpt|abridged|summary|study guide)\b", re.I)


def listing(connector, request, output):
    """Read one signed-out HTML page. Never start a transfer or follow a redirect."""
    query = request["titles"][0].strip() + " " + request["author"].strip()
    url = ORIGIN + "/s/" + quote(query, safe="") + "?page=1"
    client = web.build_opener(connector.NoFileRedirect())
    try:
        data = read_page(client, url, timeout=4)
    except urllib.error.HTTPError as error:
        if error.code in (302, 307) and error.headers.get("Location") == url:
            with error:
                if b"diamwall" in error.read(65_536).lower():
                    return VERIFY
                return FAILED
        raise

    class Listings(connector.Cards):
        def handle_starttag(self, tag, attrs):
            previous = self.card
            super().handle_starttag(tag, attrs)
            if not self.card:
                return
            values = dict(attrs)
            if self.card is not previous:
                self.card["language"] = values.get("language") or ""
                self.card["nested"] = tag == "z-bookcard"
            elif tag != "a" or not self.card["nested"]:
                return
            if "download" in values:
                return
            # Keep a detail link only if it was explicitly present on the
            # same card and names the very same book. Never construct one.
            path = (values.get("href") or "").removeprefix(ORIGIN)
            match = DETAILS.fullmatch(path)
            if match and match[1] == self.card.get("id") and not re.search(r"/(?:dl|download|file)/?$", path, re.I):
                self.card.setdefault("path", path)

    parser = Listings()
    parser.feed(data.decode("utf-8", "replace"))
    parser.close()
    if not parser.books:
        # An unknown HTML page (e.g. a login form) is inconclusive.
        return FAILED
    titles = {normalized(t) for t in request["titles"]}
    author = normalized(request["author"])
    for card in parser.books:
        if not re.fullmatch(r"[0-9]{1,20}", card.get("id") or ""):
            continue
        if card["language"].strip().lower() not in ("", "en", "eng", "english"):
            continue
        if PARTIAL.search(card["filename"].replace("_", " ")):
            continue
        size = str(card["filesize"])
        item = dict(card, format=card["extension"].lower().strip(". "),
                    size=int(size) if size.isdecimal() and len(size) < 16 else 0)
        if matches(item, titles, author, request["limit"]):
            output.write(card.get("path", "").encode("ascii"))
            return 0
    return MISSING


def acquire(provider, request, destination):
    # Inspect one page. Never try a second edition after a download attempt.
    rows = next(provider.pages(request["titles"][0] + " " + request["author"]), [])
    reference = choose(rows, request)
    if reference is None:
        return MISSING
    provider.download(reference, destination, request["limit"])
    return 0


class SingleTransfer(web.BaseHandler):
    """LocalShelf can follow redirects. Don't repeat a metered request."""
    def __init__(self):
        self.started = False

    def https_request(self, req):
        if not req.full_url.startswith(ORIGIN + "/"):
            raise ValueError("Unexpected origin")
        if req.full_url.startswith(ORIGIN + "/dl/"):
            if self.started:
                raise ValueError("A transfer was already requested")
            self.started = True
        return req


def main(request, output):
    try:
        connector = load_connector()
        if request.get("listing") is True:
            return listing(connector, request, output)
        # Keep one ordinary cookie jar for both steps. Stop on sign-in,
        # browser checks and quota responses. Never forward to a second host.
        client = web.build_opener(connector.NoFileRedirect(), SingleTransfer(),
                                  web.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        provider = connector.ZLibrary(ORIGIN, lambda: client, read_page)
        book = MemoryBook()
        status = acquire(provider, request, book)
        if status == 0:
            output.write(book.content.getbuffer())
        return status
    except BrowserCheck:
        return VERIFY
    except urllib.error.HTTPError as error:
        error.close()
        return LIMIT if error.code == 429 else FAILED
    except (ValueError, OSError, KeyError, TypeError, AttributeError):
        return FAILED


if __name__ == "__main__":
    if sys.argv[1:] == ["--install"]:
        install()
    else:
        sys.exit(main(json.load(sys.stdin.buffer), sys.stdout.buffer))
