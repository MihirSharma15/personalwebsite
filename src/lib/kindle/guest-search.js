import { editionTitle } from './metadata.js';

export function isBookPage(path) {
  return typeof path === 'string' &&
    /^\/book\/\d{1,20}(?:\/[a-z0-9]{1,128}(?:\/[a-z0-9_-]{1,180}(?:\.html)?)?)?\/?$/i.test(path) &&
    !/\/(?:dl|download|file)\/?$/i.test(path);
}

// Only ordinary search and book pages can open in the reader's tab. A source
// cannot supply an arbitrary host, a transfer URL, query parameters or tokens.
export function guestSearchUrl(book, response) {
  const match = response?.state === 'matched';
  if (match && isBookPage(response.path)) {
    return 'https://z-lib.sk' + response.path;
  }
  if (!match && !['search', 'verify'].includes(response?.state) &&
      !(response?.verification === true && response.downloadRequested === false)) return null;
  const query = editionTitle(book.title).trim() + ' ' + book.author.trim();
  return 'https://z-lib.sk/s/' + encodeURIComponent(query) + '?page=1';
}

// A provider timeout and a completed search with no copy require different
// next steps, even though both may include the same manual search link.
export function availabilityState(book, result) {
  if (result.incomplete) return 'fallback';
  const listing = result.handoff || { state: 'search' };
  if (guestSearchUrl(book, listing)) return 'discover';
  return listing.state === 'limit' ? 'limit' : 'missing';
}

// A phone may unload the reader while another tab is open. Keep a short-lived
// return marker in this tab only. It cannot authorize any provider request.
const returnKey = 'jijareads:pending-import';
const returnWindow = 15 * 60 * 1000;

export function rememberGuestReturn(id) {
  if (!id) return;
  try {
    sessionStorage.setItem(returnKey, JSON.stringify({ id, expires: Date.now() + returnWindow }));
  } catch { /* The existing tab can still import without browser storage. */ }
}

export function takeGuestReturn(id) {
  if (!id) return false;
  try {
    const entry = JSON.parse(sessionStorage.getItem(returnKey));
    if (!entry) return false;
    const remaining = entry.expires - Date.now();
    if (entry.id === id || !(remaining > 0 && remaining <= returnWindow)) sessionStorage.removeItem(returnKey);
    return entry.id === id && remaining > 0 && remaining <= returnWindow;
  } catch { return false; }
}
