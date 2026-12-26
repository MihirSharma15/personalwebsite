import { books as shelf, kindleEditions } from './shelf.js';
import { freeBooks } from './free-books.js';
import { editionTitle, fold, plainText, workKey } from './metadata.js';

async function json(url, signal) {
  const response = await fetch(url, {
    signal,
    cache: 'no-store',
    headers: { 'Accept-Language': 'en-US', 'User-Agent': 'KindleBookSearch/1.0' }
  });
  if (!response.ok) throw new Error(`Catalog unavailable (${response.status})`);
  return response.json();
}

// Goodreads' public search suggestions include direct book IDs and cover art,
// but only the top few titles and a short excerpt of each description.
async function goodreads(q, signal) {
  const rows = await json(`https://www.goodreads.com/book/auto_complete?format=json&q=${q}`, signal);
  return rows.filter(b => b.bookId && b.author?.name && b.title).map(b => ({
    id: `gr-${b.bookId}`,
    goodreadsId: String(b.bookId),
    title: b.bookTitleBare || b.title,
    seriesTitle: b.title,
    author: b.author.name.replace(/\s+/g, ' '),
    cover: b.imageUrl?.includes('/books/') ? b.imageUrl.replace(/\._S[XY]\d+_\./, '.') : '',
    description: plainText(b.description?.html),
    pages: String(b.numPages || ''),
    rating: b.ratingsCount ? String(b.avgRating || '') : '',
    year: '',
    isbn: '',
    popularity: b.ratingsCount
  }));
}

function appleCredits(artistName) {
  // Apple joins contributors with a final "&". A comma alone can mark
  // surname-first order or a suffix, so only split full names in a list.
  const groups = artistName.trim().split(/,?\s+&\s+/);
  if (groups.length === 1) return { author: groups[0] };
  const [author, ...coauthors] = groups.flatMap(group => {
    const names = group.split(/,\s+(?=[^\s,]+\s+[^\s,])/);
    return names[0].includes(' ') ? names : [group];
  });
  return { author, coauthors };
}

async function apple(q, signal) {
  const { results } = await json(`https://itunes.apple.com/search?term=${q}&entity=ebook&limit=50`, signal);
  return results.filter(b => b.trackId && b.artistName && b.trackName).map(b => ({
    id: `apple-${b.trackId}`,
    title: b.trackName.replace(/ \(Enhanced Edition\)$/i, ''),
    ...appleCredits(b.artistName),
    cover: b.artworkUrl100?.replace('100x100bb', '600x600bb') || '',
    description: plainText(b.description),
    year: b.releaseDate?.slice(0, 4) || '',
    isbn: b.artworkUrl100?.match(/\/(97[89]\d{10})(?:\.d)?\.jpg\//)?.[1] || '',
    popularity: b.userRatingCount
  }));
}

async function openLibrary(q, signal, offset = 0) {
  const fields = 'key,author_name,title,first_publish_year,cover_i,id_project_gutenberg,ratings_count,isbn';
  const { docs, numFound } = await json(`https://openlibrary.org/search.json?q=${q}&limit=40&offset=${offset}&fields=${fields}`, signal);
  const books = docs.filter(b => b.key && b.title && b.author_name?.length).map(b => ({
    id: `ol-${b.key.split('/').pop()}`,
    title: b.title,
    author: b.author_name[0],
    coauthors: b.author_name.length > 1 ? b.author_name.slice(1) : undefined,
    cover: b.cover_i ? `https://covers.openlibrary.org/b/id/${b.cover_i}-L.jpg` : '',
    gutenbergId: b.id_project_gutenberg?.[0],
    year: String(b.first_publish_year || ''),
    description: '',
    isbn: b.isbn?.find(code => code === q && code.length === 13) || b.isbn?.find(code => /^97[89]\d{10}$/.test(code)) || '',
    popularity: b.ratings_count
  }));
  const end = offset + docs.length;
  return { books, nextOffset: docs.length && end < numFound ? end : null };
}

function relevance(book, query, seriesTitle) {
  const title = fold(editionTitle(book.title));
  const credits = [...book.author.split(' & '), ...(book.coauthors || [])].map(fold);
  // Guides sometimes include both the original title and author in their title.
  if (credits.some(name => query === title + ' ' + name || query === name + ' ' + title ||
    query === title + ' by ' + name)) return 170;
  if (title === query || title === 'the ' + query || query === book.isbn) return 160;
  if (book.story && ['short fiction', 'short stories', 'giganotosaurus'].includes(query)) return 125;
  if (credits.includes(query)) return 150;
  if (book.coauthors?.some(author => fold(author).includes(query))) return 105;
  const author = fold(book.author);
  const names = author.split(' ');
  const shortName = names[0] + ' ' + names.at(-1);
  const terms = `${title} ${author} ${book.isbn || ''}`;
  if (author.replaceAll(' ', '') === query.replaceAll(' ', '')) return 150;
  if (shortName === query) return 140;
  if (shortName.startsWith(query) && query.includes(' ')) return 105;
  if (title.startsWith(query) || title.startsWith('the ' + query)) return 90;
  if (author.endsWith(' ' + query)) return 85;
  if (author.includes(query)) return 80;
  if (title.includes(query)) return 70;
  if (seriesTitle && fold(seriesTitle).includes(query)) return 65;
  if (query.split(' ').every(part => (' ' + terms).includes(' ' + part))) return 60;
  return 0;
}

// Keep the shelf's IDs and curated covers, then enrich matching editions from
// other catalogs. Never collapse unrelated books that happen to share a title.
function combine(query, sources) {
  const matches = new Map();
  const supplemental = /\b(summar+(?:y|ies)|workbook|study guide|analysis of|movie review|audio edition|audiobook|dramatized adaptation|conversation starters|sneak peek|first (?:\d+|three|two) chapters)\b/i;
  for (const [source, rows] of sources) {
    const local = ['shelf', 'freeBooks', 'kindleEditions'].includes(source);
    for (const { popularity, seriesTitle, ...book } of rows) {
      if (!supplemental.test(query) && supplemental.test(book.title + ' ' + book.author)) continue;
      const rank = relevance(book, query, seriesTitle);
      // Remote catalogs can match a translated title, another edition's ISBN,
      // or a series name that isn't in the returned record.
      if (local && !rank) continue;
      const key = workKey(book);
      const match = matches.get(key);
      const votes = Math.max(0, Number(popularity) || 0);
      // Rank by the best text match, then readership and catalog relevance.
      // Availability and file format are deliberately not ranking signals.
      const score = rank * 100 + Math.min(80, Math.log10(1 + votes) * 10)
        + (source === 'goodreads' ? 5 : 0) + (book.cover ? 1 : 0)
        - (fold(book.author) === fold(book.title) ? 90 : 0);
      if (!match) {
        matches.set(key, { book, score, local });
        continue;
      }
      match.score = Math.max(match.score, score);
      const existing = match.book;
      for (const field of ['cover', 'isbn', 'year', 'goodreadsId', 'pages', 'rating', 'gutenbergId']) {
        if (!existing[field] && book[field]) existing[field] = book[field];
      }
      if (!existing.coauthors && existing.author === book.author) existing.coauthors = book.coauthors;
      if (source === 'openLibrary' && book.year && !match.local && book.year < existing.year) existing.year = book.year;
      if (!existing.description || existing.description.endsWith('…')) existing.description = book.description || existing.description;
    }
  }
  return [...matches.values()].sort((a, b) => b.score - a.score).map(match => match.book);
}

export async function searchBooks(query, signal, offset = null) {
  // Initials can appear as J K, J. K. or J.K. across editions.
  query = query.trim().replace(/\b(?:[a-z]\.?\s+){2,}(?=[a-z]{2})/gi, initials =>
    initials.replace(/[.\s]/g, '').split('').join('.') + '. ');
  query = query.replace(/\baly\s+(?=hazelwood\b)/i, 'Ali ')
    .replace(/\banthropencene\b/i, 'Anthropocene');
  if (/^(?:97[89][- ]?)?(?:\d[- ]?){9}[\dX]$/i.test(query)) query = query.replace(/[- ]/g, '');
  const normalized = fold(editionTitle(query));
  if (!normalized) return { books: [], degraded: false };
  const q = encodeURIComponent(query.trim());
  const deadline = ms => signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  // Goodreads and Apple supply a single set of suggestions. Open Library
  // includes print titles and supports paging through the broader catalog.
  if (offset !== null) {
    const page = await openLibrary(q, deadline(6500), offset);
    return { books: combine(normalized, [['openLibrary', page.books]]), nextOffset: page.nextOffset, degraded: false };
  }
  const [gr, itunes, ol] = await Promise.allSettled([
    goodreads(q, deadline(3200)),
    apple(q, deadline(2700)),
    openLibrary(q, deadline(2800))
  ]);
  const books = combine(normalized, [
    ['shelf', shelf], ['freeBooks', freeBooks], ['kindleEditions', kindleEditions], ['goodreads', gr.value || []],
    ['apple', itunes.value || []], ['openLibrary', ol.value?.books || []]
  ]);
  const degraded = [gr, itunes, ol].every(provider => provider.status === 'rejected');
  // A slower catalog can still be requested after the first matches render.
  const nextOffset = ol.status === 'fulfilled' ? ol.value.nextOffset : degraded ? null : 0;
  return { books, degraded, nextOffset };
}
