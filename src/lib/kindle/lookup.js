import { readPost, reply } from './delivery.js';
import { findEpub, MAX_EPUB_BYTES } from './epub.js';
import { findContemporary } from './contemporary.js';
import { personalEdition } from './personal.js';

export async function readBook(request) {
  const book = await readPost(request, 'application/json', 4096);
  if (book instanceof Response) return book;
  if (![book?.title, book?.author].every(s => typeof s === 'string' && s.trim() && s.length <= 480)) {
    return reply({ error: 'Missing title or author.' }, 400);
  }
  return book;
}

export async function publicEdition(book) {
  let failed = false;
  const unavailable = () => { failed = true; };
  const edition = await findEpub(book).catch(unavailable) || await findContemporary(book, unavailable).catch(unavailable);
  return { edition, failed };
}

// Prefer a paired reader's verified copy. A temporary outage can fall back
// to a free edition but must not spend a metered download.
export async function availableEdition(request, book) {
  let failed = false;
  const copy = await personalEdition(request, book).catch(() => { failed = true; });
  if (copy) return { edition: copy, failed: false };
  const result = await publicEdition(book);
  return { edition: result.edition, failed: failed || result.failed };
}

export function epubResponse(edition) {
  const body = edition.bytes.length > MAX_EPUB_BYTES ? new Blob([edition.bytes]).stream() : edition.bytes;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/epub+zip', 'Cache-Control': 'private, no-store',
      'Content-Disposition': 'attachment; filename="book.epub"', 'X-Book-Source': edition.source,
      'X-Content-Type-Options': 'nosniff', 'X-Book-Length': String(edition.bytes.length)
    }
  });
}
