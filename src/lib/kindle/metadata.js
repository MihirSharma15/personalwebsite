export const fold = (s) => s.normalize('NFKD').toLowerCase()
  .replace(/[\p{M}.'’]/gu, '')
  .replace(/&/g, ' and ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function plainText(html = '') {
  // Provider descriptions are HTML. Only pass plain text to the reader.
  const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ', rsquo: '’', lsquo: '‘', mdash: '—', hellip: '…' };
  return html.replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|[a-z]+);/gi, (match, name) =>
      name.startsWith('#') && Number(name.slice(1)) <= 0x10ffff
        ? String.fromCodePoint(Number(name.slice(1))) : (entities[name] ?? match))
    .replace(/\s+/g, ' ').trim().slice(0, 5000);
}

const atomicName = 'Atomic Habits';
const atomicShort = 'Tiny Changes, Remarkable Results';
const atomicLong = 'An Easy & Proven Way to Build Good Habits & Break Bad Ones';
const atomicTitles = [
  atomicName, atomicName + ': ' + atomicShort, atomicName + ': ' + atomicLong,
  atomicName + ': ' + atomicShort + ': ' + atomicLong
];
const atomicKeys = new Set(atomicTitles.map(fold));

// Only remove known edition labels. Subtitles in general can distinguish
// a different volume, an adaptation or a study guide from the requested book.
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

export function matchesEditionTitle(a, b) {
  const key = value => fold(editionTitle(value)).replace(/^the /, '').replaceAll(' ', '');
  return !!a && !!b && key(a) === key(b);
}

// Preserve different authors who share an initial and surname and volume numbers.
export function workKey(book) {
  const title = editionTitle(book.title);
  const author = book.author.split(/, | & /)[0];
  return fold(title) + '|' + fold(author).replaceAll(' ', '');
}
