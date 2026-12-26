// Use edition metadata only to identify the matching Amazon store page.
const normalize = value => String(value || '').normalize('NFKD').toLowerCase()
  .replace(/[\p{M}.'’]/gu, '').replace(/&/g, ' and ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const bareTitle = title => title.replace(/\s*(?:\([^()]*#\d+[^()]*\)|: a novel)$/i, '').trim();

function matchEdition(rows, title, author, isbn) {
  let best = null;
  let highest = -1;
  for (const row of rows) {
    if (row?.type?.id !== 'ebook' || !/^\d+$/.test(row.id) || !Array.isArray(row.formats)) continue;
    if (normalize(row.title) !== title && normalize(row.title + ' ' + (row.subtitle || '')) !== title) continue;
    if (normalize(row.firstCreatorName) !== author &&
      !row.creators?.some(c => c.role === 'Author' && normalize(c.name) === author)) continue;

    const kindle = row.formats.find(f => f.id === 'ebook-kindle');
    const asin = kindle?.identifiers?.find(i => i.type === 'ASIN' && /^[A-Z0-9]{10}$/.test(i.value));
    const matchesIsbn = isbn && row.formats.some(f =>
      f.identifiers?.some(i => i.type === 'ISBN' && i.value === isbn));
    const english = row.languages?.some(l => l.id === 'en');
    const score = (matchesIsbn ? 8 : 0) + (english ? 4 : 0) + (kindle ? 2 : 0) + (asin ? 1 : 0);
    if (score <= highest) continue;
    highest = score;
    best = asin ? `https://www.amazon.com/dp/${asin.value}` : null;
  }
  return best;
}

export async function lookupKindleUrl({ title, author, isbn }) {
  if (typeof title !== 'string' || typeof author !== 'string' || title.length + author.length > 500) return null;
  const name = bareTitle(title);
  const writer = author.split(/, | & /)[0].trim();
  if (!normalize(name) || !normalize(writer)) return null;
  const url = new URL('https://nypl.overdrive.com/search');
  url.searchParams.set('query', name + ' ' + writer);
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(2500), cache: 'no-store',
      headers: { 'Accept-Language': 'en-US', 'User-Agent': 'JijaReads/1.0' }
    });
    if (!response.ok) return null;
    // Read only the JSON array in the results page. Never run the page's scripts.
    const html = await response.text();
    const data = html.match(/window\.OverDrive\.titleCollection\s*=\s*(\[.*?\]);\s*<\/script>/s);
    if (!data) return null;
    return matchEdition(JSON.parse(data[1]), normalize(name), normalize(writer), isbn);
  } catch {
    // A timeout or a catalog markup change should leave the other book links usable.
    return null;
  }
}
