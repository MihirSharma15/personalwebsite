"""Refresh the independent fiction index from Unglue.it. Only metadata goes to disk."""

from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import re
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import build_opener, HTTPRedirectHandler
from xml.etree import ElementTree

DATA = Path(__file__).resolve().parents[1] / "src/data"
# OPDS is paginated in tens. Focus on fiction, including the more specific
# collections that have independent fantasy and science fiction series.
PAGES = {"Fiction": 9, "Fantasy": 3, "Science Fiction": 4, "Eschatology": 1,
         "Alternative histories": 1, "Romance": 1, "Young adult fiction": 1}
# The catalog shortens these titles or uses a nickname. Use the names in
# the actual EPUB metadata so the delivery code can check identity strictly.
OPF_NAMES = {
    "130413": {"author": "Jacob Hartnell"},
    "153526": {"title": "The Case of the Worthless Newspapers: Calling All Irregulars"},
    "200355": {"title": "Thoughtcrime Experiments", "author": "Sumana Harihareswara"},
}
with gzip.open(DATA / "gutenberg.json.gz") as source:
    classics = {author.casefold() for _, _, author in json.load(source)}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def lookup(path):
    try:
        with build_opener(NoRedirect).open("https://unglue.it" + path, timeout=30) as page:
            return page.read(1_000_000).decode()
    except HTTPError as redirect:
        if redirect.code == 302 and path.startswith("/download_ebook/"):
            return redirect.headers.get("Location", "")
        raise


def read_feed(path):
    root = ElementTree.fromstring(lookup(path).strip())
    books = []
    for entry in root.findall("{*}entry"):
        def text(tag):
            return entry.findtext("{*}" + tag, "").strip()

        year = text("issued").split("-")[0]
        author = text("author/{*}name")
        if text("language") != "en" or not re.fullmatch("20[0-9]{2}", year):
            continue
        if not author or author.casefold() in classics or not text("title"):
            continue
        if not any(link.get("{http://purl.org/dc/terms/}rights", "").startswith("CC BY")
                   for link in entry.findall("{*}link")):
            continue
        work = text("id").rstrip("/").split("/")[-1]
        if not work.isdigit():
            continue
        cover = next((link.get("href") for link in entry.findall("{*}link")
                      if link.get("rel") == "http://opds-spec.org/image"
                      and link.get("href", "").startswith("https://files.unglue.it/cache/")), "")
        isbn = re.search(r"urn:ISBN:(97[89]\d{10})", text("identifier"), re.I)
        book = dict(title=text("title"), author=author, year=year, workId=work,
                    isbn=isbn[1] if isbn else "", cover=cover)
        books.append({**book, **OPF_NAMES.get(work, {})})
    return books


def edition(book):
    # OPDS may advertise only the PDF. Check the specific EPUB's license on
    # the linked work page and accept only the publisher's own file host.
    page = lookup(f"/work/{book['workId']}/download/")
    link = re.search(r'href="(/download_ebook/\d+/)">epub\s+at Unglue\.it</a>', page)
    if not link:
        return None
    license = re.search(r'alt="(CC BY(?:-NC)?(?:-ND|-SA)?)"', page[page.index(link[1]):link.start()])
    if not license:
        return None
    target = lookup(link[1])
    file = re.fullmatch(r"https://files\.unglue\.it/ebf/([0-9a-f]{32})\.epub", target)
    if file:
        return {**book, "license": license[1], "hash": file[1]}


if __name__ == "__main__":
    paths = [f"/api/opds/kw.{quote(topic)}/?order_by=popular" + (f"&page={i}" if i else "")
             for topic, pages in PAGES.items() for i in range(pages)]
    with ThreadPoolExecutor(max_workers=3) as pool:
        works = {b["workId"]: b for page in pool.map(read_feed, paths) for b in page}
        print(f"Checking {len(works)} works for Creative Commons EPUBs.", flush=True)
        books = [b for b in pool.map(edition, works.values()) if b]
    if not books:
        raise RuntimeError("No matching EPUBs found. Kept the previous index.")
    books.sort(key=lambda b: b["title"])
    (DATA / "unglue.json").write_text(json.dumps(books, indent=2, ensure_ascii=False) + "\n")
    print(f"Indexed {len(books)} books.")
