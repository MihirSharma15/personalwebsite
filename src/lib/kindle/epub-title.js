import { fold } from './metadata.js';

const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const text = value => (typeof value === 'string' ? value : value?.['#text'] || '').trim();
export const partialTitle = /\b(?:sample|sampler|preview|excerpt|abridged|study guide|summary of|chapters? \d+ to \d+)\b/i;

// EPUB 3 refinements identify the element they describe by ID, regardless of order.
function refinements(metadata, property) {
  const values = new Map();
  for (const meta of list(metadata?.meta)) {
    if (meta?.['@_property'] === property && meta['@_refines']?.startsWith('#')) {
      values.set(meta['@_refines'].slice(1), text(meta).toLowerCase());
    }
  }
  return values;
}

export function epubAuthors(metadata) {
  const roles = refinements(metadata, 'role');
  const authors = new Set();
  for (const creator of list(metadata?.creator)) {
    const role = roles.get(creator?.['@_id']) || creator?.['@_role']?.toLowerCase();
    if (role && role !== 'aut' && role !== 'author') continue;
    const name = text(creator).replace(/\s+/g, ' ');
    if (name && name.length <= 1024) authors.add(name);
  }
  return [...authors].join(', ');
}

export function epubTitles(metadata) {
  const types = refinements(metadata, 'title-type');
  const titles = list(metadata?.title).map(node => ({
    name: text(node), type: types.get(node?.['@_id'])
  }));
  if (titles.some(({ name }) => name.length > 1024 || partialTitle.test(name))) return null;
  const main = titles.find(t => t.type === 'main') || titles.find(t => !t.type || t.type === 'expanded');
  if (!main?.name || !fold(main.name)) return null;

  // Some publishers repeat the subtitle inside the main title as well.
  let title = main.name;
  for (const { name, type } of titles) {
    if (type !== 'subtitle' || !name || fold(title).endsWith(' ' + fold(name))) continue;
    title += ': ' + name;
    if (title.length > 1024) return null;
  }
  return { title, mainTitle: main.name };
}

export function epubTitle(metadata) {
  return epubTitles(metadata)?.title ?? null;
}
