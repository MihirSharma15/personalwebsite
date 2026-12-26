// Next already ships this non-executing HTML parser. No browser, Python
// process, provider account or file request is involved in this check.
import html from 'next/dist/compiled/node-html-parser/index.js';
import { guestSearchUrl, isBookPage } from './guest-search.js';
import { MAX_LOCAL_EPUB_BYTES } from './local-epub.js';
import { editionNames, fold } from './metadata.js';

const maxPage = 1_000_000;
const partial = /\b(sample|sampler|excerpt|preview|abridged|summary|study guide)\b/i;
const challenge = /checking your browser|verifying your browser|diamwall/i;

async function readPage(response, signal) {
  if (!response.body || Number(response.headers.get('content-length')) > maxPage ||
      !/^(?:text\/(?:html|plain)|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel();
    return '';
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    size += chunk.length;
    if (size > maxPage) return '';
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function details(card, id) {
  for (const element of [card, ...card.querySelectorAll('a[href]')]) {
    if (element.hasAttribute('download')) continue;
    const path = element.getAttribute('href')?.replace(/^https:\/\/z-lib\.sk\//, '/');
    if (isBookPage(path) && path.split('/')[2] === id) return path;
  }
}

function listing(page, book) {
  const titles = new Set(editionNames(book.title).map(fold));
  const author = fold(book.author);
  const cards = html.parse(page).querySelectorAll('z-bookcard, [data-book_id], .book-item');
  let recognized = false;
  for (const card of cards.slice(0, 100)) {
    const id = card.getAttribute('data-book_id') || card.getAttribute('id');
    if (!/^\d{1,20}$/.test(id)) continue;
    const title = card.querySelector('[slot=title], .book-title, h3')?.text || card.getAttribute('title');
    const creator = card.querySelector('[slot=author], [slot=authors], .book-author, .authors, .author')?.text ||
      card.getAttribute('author');
    const extension = card.getAttribute('extension')?.trim();
    if (!title || !creator || !extension) continue;
    recognized = true;
    if (!/^\.?epub$/i.test(extension) || !titles.has(fold(title)) ||
        fold(creator.replace(/^([^,]+),\s*([^,]+)$/, '$2 $1')) !== author ||
        !/^(?:en|eng|english)?$/i.test(card.getAttribute('language')?.trim() || '') ||
        Number(card.getAttribute('filesize')) > MAX_LOCAL_EPUB_BYTES ||
        partial.test((card.getAttribute('filename') || '').replaceAll('_', ' '))) continue;
    const path = details(card, id);
    return path ? { state: 'matched', path } : { state: 'matched' };
  }
  if (!recognized && challenge.test(page)) return { state: 'verify' };
  return { state: recognized ? 'missing' : 'search' };
}

// Never follow a redirect or retry. Reading one listing cannot authorize
// a download. A challenge leaves verification entirely in the reader's tab.
export async function webListing(book, signal) {
  const deadline = AbortSignal.timeout(4000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    stop.throwIfAborted();
    if (!fold(book.title) || !fold(book.author)) return { state: 'search' };
    const url = guestSearchUrl(book, { state: 'search' });
    const response = await fetch(url, {
      method: 'GET', signal: stop, credentials: 'omit', redirect: 'manual', cache: 'no-store'
    });
    if (response.status === 429) {
      await response.body?.cancel();
      return { state: 'limit' };
    }
    const page = await readPage(response, stop);
    stop.throwIfAborted();
    if (response.status !== 200) return { state: challenge.test(page) ? 'verify' : 'search' };
    return listing(page, book);
  } catch {
    signal?.throwIfAborted();
    return { state: 'search' };
  }
}
