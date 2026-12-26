"""Refresh the local title, author and ID index. Never downloads any book files."""

import csv
import gzip
import io
import json
from pathlib import Path
import re
from urllib.request import urlopen


def author_name(authors):
    # The first contributor is normally the author. Drop lifespans and aliases.
    author = re.sub(r"\s*\([^)]*\)", "", authors.split(";")[0])
    parts = [part.strip() for part in author.split(",")]
    if len(parts) > 1 and not re.search(r"\d", parts[1]):
        return f"{parts[1]} {parts[0]}".strip()
    return parts[0]


url = "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv"
output = Path(__file__).resolve().parents[1] / "src/data/gutenberg.json.gz"
with urlopen(url, timeout=60) as response:
    rows = csv.DictReader(io.TextIOWrapper(response, encoding="utf-8-sig", newline=""))
    books = [
        [int(row["Text#"]), row["Title"], author_name(row["Authors"])]
        for row in rows
        if row["Type"] == "Text" and row["Language"] == "en" and row["Authors"]
    ]

if len(books) < 50000:
    raise RuntimeError("The catalog looks incomplete. Kept the previous index.")
data = json.dumps(books, ensure_ascii=False, separators=(",", ":")).encode()
output.write_bytes(gzip.compress(data, mtime=0))
print(f"Indexed {len(books)} titles.")
