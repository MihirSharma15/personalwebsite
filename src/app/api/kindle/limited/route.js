import { isAuthorized, reply } from '../../../../lib/kindle/delivery.js';
import { epubResponse, availableEdition, readBook } from '../../../../lib/kindle/lookup.js';
import { workKey } from '../../../../lib/kindle/metadata.js';
import { GuestVerification } from '../../../../lib/kindle/localshelf.js';
import { readerConfig } from '../../../../lib/kindle/personal.js';
import { privateSource, privateEpub, DownloadLimit } from '../../../../lib/kindle/private-source.js';

export const maxDuration = 40;

// A second tap or overlapping tab on this instance must not start another
// retrieval. Keep only the work key for the lifetime of the request.
const pending = new Set();

export async function POST(request) {
  const book = await readBook(request);
  if (book instanceof Response) return book;
  if (book.action !== 'use-one-download') return reply({ error: 'Choose a download first.' }, 400);
  const config = privateSource();
  const reader = readerConfig(config);
  if (!isAuthorized(request, reader) || (reader.shareOnly && !config)) return reply({ requiresCode: true }, 401);
  if (!config) return reply({ error: 'Z-Library isn’t connected.' }, 503);

  const key = workKey(book);
  if (pending.has(key)) return reply({ error: 'This book is already being checked.' }, 409);
  pending.add(key);
  try {
    request.signal.throwIfAborted();
    // Do not rely on the client having checked other sources first.
    const { edition, failed } = await availableEdition(request, { ...book, includeEdition: true });
    if (edition) return epubResponse(edition);
    if (failed) return reply({ skipped: true, error: 'Couldn’t finish checking other sources.' }, 503);
    request.signal.throwIfAborted();
    const file = await privateEpub(book, config, request.signal);
    return file ? epubResponse(file) : reply({ found: false }, 404);
  } catch (error) {
    if (error instanceof GuestVerification) return reply({ verification: true, downloadRequested: false }, 503);
    if (error instanceof DownloadLimit) return reply({ error: 'Download limit reached.' }, 429);
    return reply({ error: 'Couldn’t complete this download.' }, 503);
  } finally {
    pending.delete(key);
  }
}
