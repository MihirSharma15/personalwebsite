import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../src/app/api/kindle/search/route.js';
import { books as shelf } from '../src/lib/kindle/shelf.js';

const search = q => GET(new Request('https://example.com/api/kindle/search?q=' + encodeURIComponent(q)));

function catalogs(t) {
  const title = 'A Thousand Valleys';
  const author = 'Zoë Amis';
  t.mock.method(global, 'fetch', async url => {
    switch (new URL(url).hostname) {
      case 'www.goodreads.com':
        return Response.json([
          { bookId: '1', title: 'A Thousand Valleys Forever', author: { name: 'J. X. Cain' } },
          { bookId: '2', title, author: { name: author }, description: { html: 'Short…' },
            imageUrl: 'https://i.gr-assets.com/books/123/2._SY75_.jpg' },
          { bookId: '3', title: 'Study Guide: A Thousand Valleys', author: { name: 'J. X. Cain' } }
        ]);
      case 'itunes.apple.com':
        return Response.json({ results: [
          { trackId: 1, trackName: title, artistName: author, releaseDate: '2023-02-01',
            description: '<b>North</b> &amp; South' },
          { trackId: 2, trackName: title, artistName: 'Another Writer' }
        ] });
      case 'openlibrary.org':
        return Response.json({ docs: [{ key: '/works/OL123W', title, author_name: [author],
          first_publish_year: 1923, id_project_gutenberg: ['990'] }] });
      default: throw new Error('unexpected provider');
    }
  });
}

test('exact title wins, matching editions enrich a single record, unrelated authors stay distinct', async t => {
  catalogs(t);
  const result = await search('a thousand valleys');
  assert.equal(result.status, 200);
  const { books, degraded } = await result.json();
  assert.equal(degraded, false);
  assert.deepEqual(books.map(b => b.id), ['gr-2', 'apple-2', 'gr-1']);
  assert.equal(books[0].cover, 'https://i.gr-assets.com/books/123/2.jpg');
  assert.equal(books[0].description, 'North & South');
  assert.equal(books[0].year, '1923');
  assert.equal(books[0].gutenbergId, '990');
});

test('partial author and title matching ignores diacritics and case', async t => {
  catalogs(t);
  for (const query of ['zoe am', 'Valley AMIS']) {
    const { books } = await (await search(query)).json();
    assert.equal(books[0].id, 'gr-2');
  }
});

test('catalog outage keeps the curated shelf searchable without caching the error', async t => {
  t.mock.method(global, 'fetch', async () => new Response(null, { status: 503 }));
  const response = await search(shelf[0].title);
  const { books, degraded } = await response.json();
  assert.equal(degraded, true);
  assert.equal(books[0].id, shelf[0].id);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('empty or oversized input does not call providers', async t => {
  const fetch = t.mock.method(global, 'fetch', async () => {});
  assert.deepEqual(await (await search('   ')).json(), { books: [], degraded: false });
  assert.equal((await search('a'.repeat(181))).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
});

test('one slow or rate-limited provider does not discard results from the others', async t => {
  t.mock.method(global, 'fetch', async url => {
    if (new URL(url).hostname !== 'itunes.apple.com') return new Response(null, { status: 429 });
    return Response.json({ results: [{
      trackId: 1, trackName: 'The Quiet Journey', artistName: 'L. Hawthorne',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/a/100x100bb.jpg'
    }] });
  });
  const { books, degraded } = await (await search('quiet jour')).json();
  assert.equal(degraded, false);
  assert.equal(books[0].cover, 'https://is1-ssl.mzstatic.com/a/600x600bb.jpg');
});

test('edition variants preserve the local cover and ID and do not mutate the shelf', async t => {
  const original = structuredClone(shelf[0]);
  t.mock.method(global, 'fetch', async url => {
    if (new URL(url).hostname !== 'itunes.apple.com') return new Response(null, { status: 500 });
    return Response.json({ results: [{
      trackId: 2, trackName: original.title + ': A Novel', artistName: original.author
    }] });
  });
  const { books } = await (await search(original.title)).json();
  assert.equal(books.length, 1);
  assert.equal(books[0].cover, original.cover);
  assert.equal(books[0].id, original.id);
  assert.deepEqual(shelf[0], original);
});

test('author queries with spaced initials use the same catalog spelling', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async url => {
    if (new URL(url).hostname === 'www.goodreads.com') {
      return Response.json([{ bookId: '4', title: 'The River', author: { name: 'A.J. Gray' } }]);
    }
    return new Response(null, { status: 503 });
  });
  for (const query of ['A J Gray', 'A. J. Gray']) {
    const { books } = await (await search(query)).json();
    assert.equal(books[0].author, 'A.J. Gray');
    assert.ok(calls.mock.calls.every(c => c.arguments[0].includes('A.J.%20Gray')));
  }
});

function mockResults(t, { goodreads = [], apple = [], openLibrary = [] }) {
  const responses = {
    'www.goodreads.com': goodreads,
    'itunes.apple.com': { results: apple },
    'openlibrary.org': { docs: openLibrary }
  };
  t.mock.method(globalThis, 'fetch', async url => Response.json(responses[new URL(url).hostname]));
}

const steinbeck = {
  trackId: 357998291, trackName: 'Of Mice and Men', artistName: 'John Steinbeck & Susan Shillinglaw',
  artworkUrl100: 'https://is1-ssl.mzstatic.com/a/9781440633904.jpg/100x100bb.jpg'
};

test('the full title and author outrank a guide whose title includes both', async t => {
  mockResults(t, {
    apple: [steinbeck],
    openLibrary: [
      { key: '/works/OL24753766W', title: 'Of mice & men John Steinbeck', author_name: ['Lorna Smith'] },
      { key: '/works/OL9838680W', title: 'The Pearl/Of Mice and Men John Steinbeck', author_name: ['Myra Jean Warren'] }
    ]
  });
  for (const query of ['Of Mice and Men John Steinbeck', 'John Steinbeck Of Mice and Men', 'Of Mice and Men by John Steinbeck']) {
    const { books } = await (await search(query)).json();
    assert.equal(books[0].id, 'apple-357998291');
    assert.equal(books[0].author, 'John Steinbeck');
    assert.deepEqual(books[0].coauthors, ['Susan Shillinglaw']);
    assert.equal(books[0].isbn, '9781440633904');
    assert.ok(books.some(b => b.author === 'Lorna Smith'));
  }
});

test('Apple contributor credits survive merging with the Goodreads edition', async t => {
  mockResults(t, {
    goodreads: [{ bookId: '890', title: 'Of Mice and Men', author: { name: 'John Steinbeck' } }],
    apple: [steinbeck]
  });
  const { books } = await (await search('Of Mice and Men')).json();
  assert.deepEqual(books.map(b => b.id), ['gr-890']);
  assert.equal(books[0].author, 'John Steinbeck');
  assert.deepEqual(books[0].coauthors, ['Susan Shillinglaw']);
});

test('Apple lists preserve surname-first names and suffixes as part of a single credit', async t => {
  mockResults(t, { apple: [
    { trackId: 1, trackName: 'River One', artistName: 'Steinbeck, John' },
    { trackId: 2, trackName: 'River Two', artistName: 'Kurt Vonnegut, Jr.' },
    { trackId: 3, trackName: 'River Three', artistName: 'Kurt Vonnegut, Jr., Jane Doe & Alex Green' }
  ] });
  const { books } = await (await search('River')).json();
  const credits = id => {
    const book = books.find(b => b.id === 'apple-' + id);
    return [book.author, ...(book.coauthors || [])];
  };
  assert.deepEqual(credits(1), ['Steinbeck, John']);
  assert.deepEqual(credits(2), ['Kurt Vonnegut, Jr.']);
  assert.deepEqual(credits(3), ['Kurt Vonnegut, Jr.', 'Jane Doe', 'Alex Green']);
});

test('Apple and Goodreads descriptions decode hexadecimal, decimal and named HTML references', async t => {
  mockResults(t, {
    apple: [{
      trackId: 6443053161, trackName: 'The Book of Delights', artistName: 'Ross Gay',
      description: '<b>The </b><i>New York Times </i>bestselling book&#xa0;of essays celebrating&#xa0;ordinary delights<br />Ross Gay&#X2019;s essays'
    }],
    goodreads: [{
      bookId: '42', title: 'More Delights', author: { name: 'Ross Gay' },
      description: { html: '&ldquo;One&#160;&amp;&nbsp;two&rdquo; &mdash; &#x1F33F;' }
    }]
  });
  const { books } = await (await search('Ross Gay')).json();
  const description = id => books.find(book => book.id === id).description;
  assert.equal(description('apple-6443053161'), 'The New York Times bestselling book of essays celebrating ordinary delights Ross Gay’s essays');
  assert.equal(description('gr-42'), '“One & two” — 🌿');
});

test('search keeps relevant titles beyond 30 even when none has a known EPUB', async t => {
  const author = 'Hester Alderwick';
  const titles = Array.from({ length: 36 }, (_, i) => 'The Long Crossing, Volume ' + (i + 1));
  mockResults(t, {
    apple: titles.slice(0, 24).map((trackName, i) => ({ trackId: i + 1, trackName, artistName: author })),
    openLibrary: titles.slice(24).map((title, i) => ({ key: '/works/OL' + (i + 1) + 'W', title, author_name: [author] }))
  });
  const { books } = await (await search(author)).json();
  assert.deepEqual(books.map(b => b.title).sort(), [...titles].sort());
});

test('an exact title without a cover outranks a popular illustrated prefix match', async t => {
  mockResults(t, {
    goodreads: [{
      bookId: '9001', title: 'Bramble Falls Forever', author: { name: 'Dana Lane' },
      imageUrl: 'https://i.gr-assets.com/books/123/9001.jpg', ratingsCount: 2_000_000
    }],
    openLibrary: [{ key: '/works/OL9002W', title: 'Bramble Falls', author_name: ['Kris Mills'] }]
  });
  const { books } = await (await search('Bramble Falls')).json();
  assert.deepEqual(books.map(b => b.title), ['Bramble Falls', 'Bramble Falls Forever']);
});

test('John Green’s most popular titles rank above the free novella, which stays discoverable', async t => {
  mockResults(t, {
    goodreads: [
      { bookId: '10268370', title: 'Zombicorns', ratingsCount: 2000 },
      { bookId: '99561', title: 'Looking for Alaska', ratingsCount: 1_500_000 },
      { bookId: '6442769', title: 'Paper Towns', ratingsCount: 1_000_000 }
    ].map(b => ({ ...b, author: { name: 'John Green' }, imageUrl: 'https://i.gr-assets.com/books/123/' + b.bookId + '.jpg' }))
  });
  const { books } = await (await search('John Green')).json();
  const titles = books.map(b => b.title);
  const novella = titles.indexOf('Zombicorns');
  assert.equal(books.filter(b => b.title === 'Zombicorns' && b.free).length, 1);
  for (const title of ['Looking for Alaska', 'Paper Towns']) {
    assert.ok(titles.includes(title) && titles.indexOf(title) < novella, title);
  }
});

test('different writers with the same initials and surname retain their own books', async t => {
  const title = 'Three Quiet Summers';
  mockResults(t, {
    goodreads: [{ bookId: '9003', title, author: { name: 'Jamie Morgan' } }],
    apple: [{ trackId: 9004, trackName: title, artistName: 'Jenna Morgan' }]
  });
  const { books } = await (await search(title)).json();
  assert.deepEqual(books.map(b => b.author).sort(), ['Jamie Morgan', 'Jenna Morgan']);
});

test('Open Library books can be found by their second credited author', async t => {
  const title = 'The Border Lantern';
  mockResults(t, {
    openLibrary: [{ key: '/works/OL9005W', title, author_name: ['Nell Banks', 'Vera Mendoza'] }]
  });
  const { books } = await (await search('Vera Mendoza')).json();
  assert.equal(books[0]?.title, title);
  assert.equal(books[0].author, 'Nell Banks');
  assert.ok(books[0].coauthors.includes('Vera Mendoza'));
});

test('more pages include print-only works and advance by raw catalog records before deduplication', async t => {
  const first = { title: 'The Orchard', author_name: ['Wren Field'], key: '/works/OL42W' };
  const calls = t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    if (u.hostname === 'www.goodreads.com') return Response.json([]);
    if (u.hostname === 'itunes.apple.com') return Response.json({ results: [] });
    const docs = u.searchParams.get('offset') === '2'
      ? [{ ...first, title: 'In Winter', key: '/works/OL44W' }]
      : [first, { ...first, key: '/works/OL43W' }];
    return Response.json({ docs, numFound: 3 });
  });
  const initial = await (await search('Wren Field')).json();
  assert.equal(initial.nextOffset, 2);
  assert.deepEqual(initial.books.map(b => b.title), ['The Orchard']);
  calls.mock.resetCalls();
  const page = await GET(new Request('https://example.com/api/kindle/search?q=Wren%20Field&offset=2'));
  const result = await page.json();
  assert.deepEqual(result.books.map(b => b.title), ['In Winter']);
  assert.equal(result.nextOffset, null);
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(new URL(calls.mock.calls[0].arguments[0]).hostname, 'openlibrary.org');
});

test('a slow Open Library can be retried without discarding other catalog results', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async url => {
    if (new URL(url).hostname === 'www.goodreads.com') {
      return Response.json([{ bookId: '619', title: 'Thornwood', author: { name: 'Lee Bell' } }]);
    }
    return new Response(null, { status: 503 });
  });
  const first = await (await search('Thornwood')).json();
  assert.equal(first.books[0].title, 'Thornwood');
  assert.equal(first.nextOffset, 0);
  const more = offset => GET(new Request('https://example.com/api/kindle/search?q=Thornwood&offset=' + offset));
  assert.equal((await more(0)).status, 503);
  mock.mock.resetCalls();
  for (const bad of ['-3', 'foo', '1.5', '999999999999']) assert.equal((await more(bad)).status, 400);
  assert.equal(mock.mock.callCount(), 0);
});

test('a title match outranks catalog records that repeat that title as the author', async t => {
  mockResults(t, {openLibrary: [
    { key: '/works/OL1W', title: 'The Love Hypothesis, Love on the Brain', author_name: ['The Love Hypothesis'] },
    { key: '/works/OL2W', title: 'The Love Hypothesis', author_name: ['The Love Hypothesis'] },
  ]});
  const { books } = await (await search('The Love Hypothesis')).json();
  assert.equal(books[0].author, 'Ali Hazelwood');
});

test('the Atomic Habits detail page is resolvable without a prior tab or a live metadata response', async t => {
  t.mock.method(global, 'fetch', async () => { throw Error('offline'); });
  for (const query of ['Atomic Habits', '9780735211308', 'James Clear']) {
    const { books, degraded } = await (await search(query)).json();
    assert.equal(degraded, true);
    assert.equal(books[0].id, 'gr-40121378');
    assert.equal(books[0].author, 'James Clear');
    assert.equal(books[0].year, '2018');
    assert.equal(books[0].free, undefined);
    assert.equal(books[0].url, undefined);
  }
});

test('John Green’s essay collection keeps a single verified edition without implying a free EPUB', async t => {
  const title = 'The Anthropocene Reviewed';
  const full = title + ': Essays on a Human-Centered Planet';
  const author = 'John Green';
  mockResults(t, {
    goodreads: [{ bookId: '55145261', title: full, author: { name: author }, ratingsCount: 200_000 }],
    openLibrary: [{ key: '/works/OL36858446W', title: 'Anthropocene Reviewed', author_name: ['Perfection Learning Corp.'] }],
    apple: [
      { trackName: title, trackId: 1529358085, artistName: author, releaseDate: '2019-01-01' },
      { trackName: title, trackId: 200, artistName: 'Another Author' }
    ]
  });
  for (const q of [title, full, 'anthropencene reviewed', '9780525555223']) {
    const { books } = await (await search(q)).json();
    assert.equal(books.filter(b => b.author === author).length, 1);
    assert.equal(books[0].author, author);
    assert.equal(books[0].title, title);
    assert.equal(books[0].year, '2021');
    assert.equal(books[0].isbn, '9780525555223');
    assert.equal(books[0].kindleAsin, 'B08GJVLGGX');
    assert.equal(books[0].free, undefined);
    assert.equal(books[0].url, undefined);
  }
});
