import { decodeHTMLStrict } from 'entities/decode';

export const fold = (s) => s.normalize('NFKD').toLowerCase()
  .replace(/[\p{M}.'’]/gu, '')
  .replace(/&/g, ' and ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function decodeText(text = '') {
  // Normalize spaces after decoding, including &nbsp;, &#160; and &#xa0;.
  return decodeHTMLStrict(text).replace(/\s+/g, ' ').trim();
}

export function plainText(html = '') {
  return decodeText(html.replace(/<[^>]+>/g, ' ')).slice(0, 5000);
}

const atomicName = 'Atomic Habits';
const atomicShort = 'Tiny Changes, Remarkable Results';
const atomicLong = 'An Easy & Proven Way to Build Good Habits & Break Bad Ones';
const atomicTitles = [
  atomicName, atomicName + ': ' + atomicShort, atomicName + ': ' + atomicLong,
  atomicName + ': ' + atomicShort + ': ' + atomicLong
];
const atomicKeys = new Set(atomicTitles.map(fold));

// Catalog IDs, grouping and metered lookups need stable, unambiguous keys.
// Optional subtitle matching is a pairwise comparison below.
export function editionTitle(title) {
  if (/^Atomic Habits\b/i.test(title) && atomicKeys.has(fold(title))) return atomicName;
  return title
    .replace(/^(The Anthropocene Reviewed)\s*[:–—-]\s*Essays on a Human[- ]Centered Planet$/i, '$1')
    .replace(/ \([^()]*#\d+[^()]*\)$/, '')
    .replace(/: (?:A Novel|[^:]+ Book Club|[^:]+ Pick)$/i, '');
}

// A metered transfer needs an exact title match before the file is requested.
export function editionNames(title) {
  const base = editionTitle(title);
  if (base === atomicName) return atomicTitles;
  return [...new Set([base, title])];
}

const titleKey = value => fold(value).replace(/^the /, '').replaceAll(' ', '');
const companion = /\b(?:workbook|study guide|reading guide|summary|analysis|companion|adaptation|graphic novel|audiobook|abridged|preview|sample|excerpt|sequel|prequel|omnibus|box set)\b/i;
const numbered = /\b(?:book|bk|vol|volume|part|chapter|episode|issue|season)s?\s*(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i;

// A subtitle needs a boundary. Don't split hyphenated words or times.
function withoutSubtitle(title) {
  const split = title.replace(/(\d):(?=\d)/g, '$1 ').search(/[:：–—]|\s-\s|\s\((?=[^()]+\)$)/u);
  if (split <= 0) return null;
  const suffix = title.slice(split);
  const label = fold(suffix);
  if (!label || companion.test(label) || numbered.test(label) ||
      /#\s*\d/.test(suffix) || /^(?:\d+|[ivxlcdm]+)$/i.test(label)) return null;
  return title.slice(0, split);
}

// Only shorten the handoff label. Identity checks still see the complete title.
export function kindleTitle(value) {
  const title = decodeText(value).replace(/(?:\s*\.epub)+$/i, '').trim();
  // Keep short titles with meaningful punctuation, e.g. 2001: A Space Odyssey.
  const main = title.length > 45 ? withoutSubtitle(title) : null;
  return main?.trim() || title || 'Your EPUB';
}

export function matchesEditionTitle(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = a.trim();
  const right = b.trim();
  if (!titleKey(left) || !titleKey(right)) return false;
  if (titleKey(editionTitle(left)) === titleKey(editionTitle(right))) return true;
  // Match a complete title to the other's main title. Comparing two
  // shortened titles would silently accept conflicting subtitles.
  const shortLeft = withoutSubtitle(left);
  const shortRight = withoutSubtitle(right);
  if (shortLeft && !shortRight) return titleKey(shortLeft) === titleKey(right);
  if (shortRight && !shortLeft) return titleKey(shortRight) === titleKey(left);
  return false;
}

// Preserve different authors who share an initial and surname and volume numbers.
export function workKey(book) {
  const title = editionTitle(book.title);
  const author = book.author.split(/, | & /)[0];
  return fold(title) + '|' + fold(author).replaceAll(' ', '');
}
