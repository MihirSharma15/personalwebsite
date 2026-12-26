import { fetchEpub } from './epub.js';
import { fold, plainText } from './metadata.js';

const ORIGIN = 'https://unglue.it';

function validIsbn(value) {
  if (typeof value !== 'string' || !/^97[89]\d{10}$/.test(value)) return false;
  // ISBN-13 alternates weights of 1 and 3, including the final check digit.
  return [...value].reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}

async function page(path, options) {
  const response = await fetch(ORIGIN + path, options);
  if (response.status !== 200 || !response.body ||
      !response.headers.get('content-type')?.startsWith('text/html')) {
    await response.body?.cancel();
    if (response.status === 429 || response.status >= 500) throw new Error('Public catalog unavailable');
    return '';
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 128_000) return '';
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// ISBNs identify an edition. The free release may be listed separately, or
// have no ISBN at all. Only follow an exact work offered for download.
async function searchWork(book, options) {
  const title = book.title.replace(/\s*(?:\([^()]*#\d+[^()]*\)|: a novel)$/i, '').trim();
  const author = fold(book.author);
  const expected = fold(title);
  if (!author || !expected) return null;
  const html = await page('/search/?q=' + encodeURIComponent(title), options);
  const available = new Set(Array.from(html.matchAll(/href="\/work\/([1-9]\d{0,8})\/download\/"/g), m => m[1]));
  for (const [, id, name, writer] of html.matchAll(/<p><a href="\/work\/([1-9]\d{0,8})\/">([^<]+)<\/a><\/p>\s*<p>([^<]+)<\/p>/g)) {
    if (available.has(id) && fold(plainText(name)) === expected && fold(plainText(writer)) === author) return id;
  }
  return null;
}

async function download(work, book, options) {
  const list = await page('/work/' + work + '/download/', options);
  const licenses = list.matchAll(/href="\/download_ebook\/([1-9]\d{0,8})\/">\s*<img [^>]*?alt="CC BY(?:-NC)?(?:-ND|-SA)?"/g);
  const licensed = new Set(Array.from(licenses, m => m[1]));
  const links = list.matchAll(/href="\/download_ebook\/([1-9]\d{0,8})\/">epub\s+at (Unglue\.it|Internet Archive)<\/a>/gi);
  for (const [, id, source] of links) {
    const archive = source.toLowerCase() === 'internet archive';
    // Other formats of this work may carry a different license.
    if (archive && !licensed.has(id)) continue;
    const redirect = await fetch(ORIGIN + '/download_ebook/' + id + '/', { ...options, redirect: 'manual' });
    await redirect.body?.cancel();
    if (redirect.status === 429 || redirect.status >= 500) throw new Error('Public download unavailable');
    const url = redirect.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(redirect.status)) return null;
    const allowed = archive
      ? /^https:\/\/archive\.org\/download\/[a-z0-9_-][a-z0-9_.-]{0,150}\/(?:[a-z0-9_.()-]|%20){1,200}\.epub$/i
      : /^https:\/\/files\.unglue\.it\/ebf\/[a-f0-9]{32}\.epub$/;
    if (!allowed.test(url)) return null;
    const bytes = await fetchEpub(url, { signal: options.signal, archive, book });
    return bytes ? { bytes, source: archive ? 'Internet Archive' : 'Unglue.it' } : null;
  }
  return null;
}

export async function findUnglue(book, { byTitle = false, onUnavailable } = {}) {
  if (![book?.title, book?.author].every(
    value => typeof value === 'string' && value.length <= 480 && value.trim()
  )) return null;

  const signal = AbortSignal.timeout(7_500);
  const options = { signal, cache: 'no-store', credentials: 'omit', redirect: 'error' };
  let work;
  if (validIsbn(book.isbn)) {
    try {
      const widget = await page('/api/widget/' + book.isbn + '/', options);
      work = widget.match(/href="\/work\/([1-9]\d{0,8})\/download\/"/)?.[1];
      if (work) {
        const result = await download(work, book, options);
        if (result) return result;
      }
    } catch { onUnavailable?.(); }
  }
  if (!byTitle || signal.aborted) return null;
  try {
    const alternate = await searchWork(book, options);
    if (alternate && alternate !== work) return await download(alternate, book, options);
  } catch { onUnavailable?.(); }
  return null;
}
