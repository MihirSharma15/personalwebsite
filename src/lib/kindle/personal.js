import { deliveryConfig, isAuthorized } from './delivery.js';
import { fetchShareableEpub } from './epub.js';
import { privateSource } from './private-source.js';
import { matchesEditionTitle, fold } from './metadata.js';

// Server-managed, repeatable links only. Never take a URL from the browser
// or persist the response. Treat the link and its query string as secrets.
export function personalBooks() {
  try {
    const entries = JSON.parse(process.env.KINDLE_EPUB_SOURCES || '[]');
    if (!Array.isArray(entries)) return [];
    return entries.filter(entry => {
      if (![entry?.title, entry?.author].every(v => typeof v === 'string' && v.trim() && v.length <= 480)) return false;
      if (typeof entry.url !== 'string' || !URL.canParse(entry.url)) return false;
      const link = new URL(entry.url);
      return link.protocol === 'https:' && !link.username && !link.password && !link.hash &&
        (entry.sha256 === undefined || (typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(entry.sha256)));
    });
  } catch {
    return [];
  }
}

// Device sharing uses the reader's own Kindle app. It never authorizes
// a server-side delivery, personal collection or metered download.
export function deviceSharingOnly(source = privateSource()) {
  return !source && !process.env.KINDLE_EPUB_SOURCES && !process.env.KINDLE_EMAIL && !process.env.SMTP_HOST;
}

// Only protected services can issue a pairing cookie. Bind private
// catalog access to the account so another pairing cannot spend downloads.
export function readerConfig(source = privateSource()) {
  const mail = deliveryConfig();
  if (mail) return mail;
  const code = process.env.KINDLE_ACCESS_CODE;
  if (!code || code.trim().length < 12 || code.length > 128) return null;
  if (source?.guest) return { code, pass: code, to: 'guest:' + source.url, shareOnly: true };
  if (source) return { code, pass: source.cookie, to: 'catalog:' + source.url, shareOnly: true };
  if (personalBooks().length) return { code, pass: code, to: 'personal-books', shareOnly: true };
  return null;
}

export async function readPersonalBook(entry, signal) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  const bytes = await fetchShareableEpub(entry.url, entry, timeout, entry.sha256);
  return bytes ? { bytes, source: 'Personal collection' } : null;
}

export async function personalEdition(request, book) {
  const matches = personalBooks().filter(item =>
    matchesEditionTitle(item.title, book.title) && fold(item.author) === fold(book.author));
  // Don't pick an arbitrary file if multiple subtitles share a short title.
  const entry = matches.length === 1 ? matches[0] :
    matches.find(item => fold(item.title) === fold(book.title));
  if (!entry || !isAuthorized(request, readerConfig())) return null;
  const edition = await readPersonalBook(entry, request.signal);
  if (!edition) throw new Error('Personal book unavailable');
  return edition;
}
