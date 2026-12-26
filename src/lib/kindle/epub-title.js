import { fold } from './metadata.js';

const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const text = value => (typeof value === 'string' ? value : value?.['#text'] || '').trim();
export const partialTitle = /\b(?:sample|sampler|preview|excerpt|abridged|study guide|summary of|chapters? \d+ to \d+)\b/i;

// EPUB 3 associates title-type refinements with dc:title IDs. Their order
// in the package is independent of the order in which they should be read.
export function epubTitle(metadata) {
  const types = new Map();
  for (const meta of list(metadata?.meta)) {
    if (meta?.['@_property'] === 'title-type' && meta['@_refines']?.startsWith('#')) {
      types.set(meta['@_refines'].slice(1), text(meta).toLowerCase());
    }
  }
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
  return title;
}
