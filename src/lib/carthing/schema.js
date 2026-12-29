export const MAX_FILE = 3 * 1024 ** 2;
export const MAX_BODY = 3.5 * 1024 ** 2;
export const MAX_JPEG = 160 * 1024;
export const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const segments = new Intl.Segmenter('en', { granularity: 'grapheme' });
export function count(text) {
  return Array.from(segments.segment(text)).length;
}
export function normalize(value) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ');
}
export function errorFor(field, raw) {
  const name = field === 'name';
  const limit = name ? 32 : 120;
  if (
    typeof raw !== 'string' ||
    raw.length > limit * 16 ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name ? raw : raw.replace(/[\n\r\t]/g, ''))
  )
    return 'Use plain text without control characters.';
  const text = normalize(raw);
  if ((name || text) && !text.replace(/[\s\p{Default_Ignorable_Code_Point}\p{M}]/gu, ''))
    return name ? 'Add your name.' : 'Remove invisible characters.';
  if (count(text) > limit) return 'Keep this to ' + limit + ' characters.';
  return '';
}
export class Failure extends Error {
  constructor(status, code, field, retry) {
    super(code);
    Object.assign(this, { status, code, field, retry });
  }
}
