import { fetchShareableEpub } from './epub.js';
import { MAX_LOCAL_EPUB_BYTES } from './local-epub.js';
import { editionTitle } from './metadata.js';
import { DownloadLimit, guestConfig, guestEpub } from './localshelf.js';

const key = value => String(value || '').normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');

// The owner supplies a trusted HTTPS endpoint. Keep the API session on the
// server, never forwarding credentials to redirects or file servers.
export function privateSource() {
  // Select one provider per installation. No fallback on quota or login errors.
  if (process.env.KINDLE_LOCALSHELF_GUEST === '1') return guestConfig();
  const { ZLIBRARY_API_URL: endpoint, ZLIBRARY_USER_ID: id, ZLIBRARY_USER_KEY: secret } = process.env;
  if (!endpoint || !URL.canParse(endpoint) || !/^\d+$/.test(id || '') || !/^[\w.-]+$/.test(secret || '')) return null;
  const base = new URL(endpoint);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) return null;
  return {
    url: base.href.replace(/\/$/, ''),
    cookie: `remix_userid=${id}; remix_userkey=${secret}`,
    hosts: new Set([base.host, ...(process.env.ZLIBRARY_FILE_HOSTS || '').split(',').map(s => s.trim())])
  };
}

export { DownloadLimit };

export async function privateEpub(book, config, clientSignal) {
  if (config.guest) return guestEpub(book, clientSignal);
  const signal = AbortSignal.any([clientSignal, AbortSignal.timeout(12000)]);
  async function api(path, options) {
    signal.throwIfAborted();
    const res = await fetch(config.url + path, {
      ...options, signal, cache: 'no-store', redirect: 'error',
      headers: { Cookie: config.cookie, Accept: 'application/json' }
    });
    if (res.status === 429) throw new DownloadLimit();
    if (!res.ok) throw new Error('Catalog unavailable');
    const data = await res.json();
    if (data.success === 0 || data.success === false) throw new Error('Catalog declined the request');
    return data;
  }

  const body = new URLSearchParams({
    message: book.title + ' ' + book.author, 'extensions[]': 'epub', page: '1', limit: '12'
  });
  const { books } = await api('/book/search', { method: 'POST', body });
  const candidates = books.filter(item =>
    /^epub$/i.test(item.extension) && /^\d+$/.test(item.id) && /^[a-z0-9]+$/i.test(item.hash || '') &&
    (!item.language || /^(?:en|eng|english)$/i.test(item.language)) &&
    !(Number(item.filesize) > MAX_LOCAL_EPUB_BYTES) &&
    typeof item.title === 'string' && key(editionTitle(item.title)) === key(editionTitle(book.title)) &&
    key(item.author) === key(book.author)
  );
  const isbn = key(book.isbn);
  candidates.sort((a, b) => Number(key(b.isbn) === isbn) - Number(key(a.isbn) === isbn));
  // Requesting a file can spend quota even when its contents fail validation.
  // Exactly one candidate is eligible for each explicit action.
  const item = candidates[0];
  if (!item) return null;
  try {
    const { file } = await api(`/book/${item.id}/${item.hash}/file`);
    if (typeof file?.downloadLink !== 'string' || !file.downloadLink.trim()) return null;
    const link = new URL(file.downloadLink, config.url);
    if (link.protocol !== 'https:' || !config.hosts.has(link.host) || link.username || link.password) {
      throw new Error('Unapproved file host');
    }
    signal.throwIfAborted();
    const bytes = await fetchShareableEpub(link, book, signal);
    return bytes ? { bytes, source: 'Z-Library' } : null;
  } catch (error) {
    if (error.status === 429) throw new DownloadLimit();
    throw error;
  }
}
