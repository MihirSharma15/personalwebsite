import { fetchEpub } from './epub.js';
import { freeEdition } from './free-books.js';
import { findUnglue } from './unglue.js';

export async function findContemporary(book, onUnavailable) {
  const match = freeEdition(book);
  if (match) {
    const archive = match.source === 'Internet Archive';
    // Some publishers include a series subtitle only in the file. Use the
    // known edition's complete title, never a client-supplied alias or URL.
    const expected = { title: match.epubTitle || match.title, author: match.author };
    try {
      const bytes = await fetchEpub(match.url, { book: expected, archive });
      if (bytes) return { bytes, source: match.source };
    } catch { onUnavailable?.(); }
    // An indexed link can disappear while a different release remains available.
    if (!book.includeEdition) return null;
  }
  return findUnglue(book, { byTitle: book.includeEdition === true, onUnavailable });
}
