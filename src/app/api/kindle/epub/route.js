import { isAuthorized, readPost, reply } from '../../../../lib/kindle/delivery.js';
import { guestListing } from '../../../../lib/kindle/localshelf.js';
import { webListing } from '../../../../lib/kindle/web-listing.js';
import { readerConfig } from '../../../../lib/kindle/personal.js';
import { validateEpub, MAX_EPUB_BYTES } from '../../../../lib/kindle/epub.js';
import { privateSource } from '../../../../lib/kindle/private-source.js';
import { epubResponse, availableEdition, readBook } from '../../../../lib/kindle/lookup.js';
import { lookupKindleUrl } from '../../../../lib/kindle/overdrive.js';

export const maxDuration = 30;

export async function POST(request) {
  if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
    const form = await readPost(request, 'multipart/form-data', MAX_EPUB_BYTES + 2048);
    if (form instanceof Response) return form;
    const file = form.get('file');
    if (file?.size && await validateEpub(Buffer.from(await file.arrayBuffer()))) return reply({ valid: true });
    return reply({ error: 'Choose a complete, DRM-free EPUB file.' }, 422);
  }
  const book = await readBook(request);
  if (book instanceof Response) return book;

  // This endpoint runs on page load, reload, pairing and retry. Even a paired
  // browser must never spend a limited download here.
  const { edition, failed } = await availableEdition(request, book);
  if (edition) return epubResponse(edition);
  // The reader handles downloads in a separate tab. Only paired readers can
  // run a metadata check here. No sign-in or file transfer is attempted.
  if (book.includeEdition === true && book.includeHandoff === true) {
    const source = privateSource();
    const listing = source?.guest ? guestListing :
      !source && process.env.KINDLE_WEB_LISTINGS === '1' ? webListing : null;
    const canCheck = !failed && listing && isAuthorized(request, readerConfig(source));
    const [kindleUrl, handoff] = await Promise.all([
      lookupKindleUrl(book),
      canCheck ? listing({ title: book.title, author: book.author }, request.signal) : { state: 'search' }
    ]);
    return reply({ found: false, kindleUrl, handoff, incomplete: failed });
  }
  if (failed) return reply({ error: 'Book source unavailable.' }, 503);
  if (book.includeEdition === true) {
    const kindleUrl = await lookupKindleUrl(book);
    const source = privateSource();
    const limited = Boolean(source && readerConfig(source));
    if (kindleUrl || limited) return reply({ found: false, kindleUrl, limited });
  }
  return reply({ found: false }, 404);
}
