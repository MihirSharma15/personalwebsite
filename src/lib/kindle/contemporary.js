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
    const bytes = await fetchEpub(match.url, { book: expected, archive });
    return bytes ? { bytes, source: match.source } : null;
  }
  return findUnglue(book, { byTitle: book.includeEdition === true, onUnavailable });
}
