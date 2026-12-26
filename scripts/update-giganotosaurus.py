"""Index the latest GigaNotoSaurus fiction listings. Requires Node and npm dependencies."""

from html import unescape
import json
from pathlib import Path
import re
from subprocess import PIPE, run
from time import sleep
from urllib.parse import quote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
HOST = "https://giganotosaurus.org"
OUTPUT = ROOT / "src/data/giganotosaurus.json"


def stories():
    for number in range(1, 4):
        suffix = f"page/{number}/" if number > 1 else ""
        with urlopen(HOST + "/category/fiction/" + suffix, timeout=20) as response:
            page = response.read(1_000_000).decode()
        for article in re.findall(r"<article\b.*?</article>", page, re.S):
            entry = re.search(r'<h4 class="entry_title[^>]*><a href="([^"]+)">([^<]+)', article)
            authors = [unescape(a).strip() for a in re.findall(r'/people/[^>]+>([^<]+)', article)]
            book = re.search(r'href="([^"]+\.epub)"', article)
            if not entry or not authors or not book:
                continue
            article_path = re.fullmatch(r"https://giganotosaurus\.org/(\d{4})/\d\d/\d\d/([a-z0-9-]+)/", entry[1])
            url = quote(unescape(book[1]), safe=":/%")
            if not article_path or not re.fullmatch(
                r"https://giganotosaurus\.org/(?:wp-content/uploads/\d{4}/\d\d|ebooks/\d{4})/[^/]+\.epub", url
            ):
                continue
            story = dict(title=unescape(entry[2]).strip(), author=authors[0],
                         year=article_path[1], slug=article_path[2], cover="", url=url, page=entry[1])
            if len(authors) > 1:
                story["coauthors"] = authors[1:]
            yield story
        sleep(0.6)


# Reuse the site's size, integrity, title and author checks. Process one file at
# a time in memory and leave only a list of matching records on stdout.
VERIFY = """
import { mkdir, writeFile } from 'node:fs/promises';
import { fromBufferPromise } from 'yauzl';
import { buffer } from 'node:stream/consumers';
import { fetchEpub } from './src/lib/kindle/epub.js';
import { setTimeout as pause } from 'node:timers/promises';
import { json } from 'node:stream/consumers';

// The listings lack thumbnails. Keep just the publisher's JPEG cover.
async function saveCover(bytes, book) {
  const zip = await fromBufferPromise(bytes, { strictFileNames: true });
  for await (const entry of zip.eachEntry()) {
    if (!/^cover[.]jpe?g$/i.test(entry.fileName) || entry.uncompressedSize > 500_000) continue;
    const jpeg = await buffer(await zip.openReadStreamPromise(entry));
    if (jpeg[0] !== 255 || jpeg[1] !== 216 || jpeg[2] !== 255) return;
    book.cover = '/kindle/stories/' + book.slug + '.jpg';
    await writeFile('public' + book.cover, jpeg);
    return;
  }
}

await mkdir('public/kindle/stories', { recursive: true });
const verified = [];
for (const book of await json(process.stdin)) {
  const bytes = await fetchEpub(book.url, { book });
  if (bytes) {
    await saveCover(bytes, book);
    verified.push(book);
  } else console.error('Missing or mismatched edition:', book.slug);
  await pause(650);
}
console.log(JSON.stringify(verified));
"""

if __name__ == "__main__":
    candidates = list(stories())
    result = run(["node", "--input-type=module", "-e", VERIFY], cwd=ROOT,
                 input=json.dumps(candidates), text=True, stdout=PIPE, check=True)
    books = json.loads(result.stdout)
    if not books or len(books) < len(candidates) / 2:
        raise RuntimeError("Too few verified editions. Kept the previous index.")
    OUTPUT.write_text(json.dumps(books, indent=2, ensure_ascii=False) + "\n")
    print(f"Verified {len(books)} of {len(candidates)} stories.")
