import childProcess from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { editionNames } from './metadata.js';
import { isBookPage } from './guest-search.js';
import { MAX_LOCAL_EPUB_BYTES, validateLocalEpub } from './local-epub.js';

export class GuestVerification extends Error {}
export class DownloadLimit extends Error {}

export function guestConfig() {
  if (!existsSync(join(process.cwd(), '.cache/localshelf/zlibrary.py')) ||
      !existsSync(join(process.cwd(), 'scripts/localshelf.py'))) return null;
  return { guest: true, url: 'https://z-lib.sk' };
}

// Keep application secrets, including email and private catalog credentials,
// out of the connector. The title travels on stdin, never on a command line.
const allowed = ['PATH', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR'];
function runConnector(book, signal, listing = false) {
  const env = Object.fromEntries(allowed.filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const input = { titles: editionNames(book.title), author: book.author, limit: MAX_LOCAL_EPUB_BYTES, listing };
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const proc = childProcess.execFile('python3', ['-I', '-B', 'scripts/localshelf.py'], {
      env, signal, timeout: listing ? 5_000 : 18_000,
      maxBuffer: listing ? 1024 : MAX_LOCAL_EPUB_BYTES, encoding: 'buffer'
    }, (error, bytes) => {
      if (!error) return resolve(bytes);
      // Only fixed result codes cross the API boundary. Never log stderr,
      // response bodies, session cookies, or a URL returned by the provider.
      if (error.code === 10) return resolve(null);
      if (error.code === 11) return reject(new GuestVerification());
      if (error.code === 12) return reject(new DownloadLimit());
      reject(new Error('Guest request failed'));
    });
    proc.stdin.on('error', () => reject(new Error('Guest connector unavailable')));
    proc.stdin.end(JSON.stringify(input));
  });
}

// Only the presence of an exact metadata match is known here. The reader
// chooses the file in their own browser and it still needs full validation.
export async function guestListing(book, signal) {
  try {
    const result = await runConnector(book, signal, true);
    signal.throwIfAborted();
    if (result === null) return { state: 'missing' };
    const path = result.toString('utf8');
    return isBookPage(path) ? { state: 'matched', path } : { state: 'matched' };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof GuestVerification) return { state: 'verify' };
    if (error instanceof DownloadLimit) return { state: 'limit' };
    return { state: 'search' };
  }
}

export async function guestEpub(book, signal) {
  const bytes = await runConnector(book, signal);
  signal.throwIfAborted();
  if (!bytes || !await validateLocalEpub(bytes, book)) return null;
  return { bytes, source: 'LocalShelf' };
}
