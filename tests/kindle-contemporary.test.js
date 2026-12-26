import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { NextRequest } from 'next/server.js';
import { POST } from '../src/app/api/kindle/epub/route.js';
import { searchBooks } from '../src/lib/kindle/catalog.js';
import { freeBooks, freeFiction } from '../src/lib/kindle/free-books.js';
import { makeEpub } from './epub-fixture.js';

const john = { title: 'Zombicorns', author: 'John Green' };
const mirror = 'https://ia800405.us.archive.org/34/items/Zombicorns_Green/Zombicorns.epub';
const request = book => POST(new NextRequest('https://example.org/api/kindle/epub', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(book)
}));

beforeEach(() => { delete process.env.ZLIBRARY_API_URL; });

test('both named authors and the free shelf remain searchable when catalog services are offline', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const ali = await searchBooks('Aly Hazelwood');
  assert.ok(calls.mock.calls.every(c => c.arguments[0].includes('Ali%20Hazelwood')));
  assert.equal(ali.books[0].title, 'The Love Hypothesis');
  const green = await searchBooks('John Green');
  assert.equal(green.books[0].title, 'The Fault in Our Stars');
  assert.equal(green.books[1].title, john.title);
  assert.equal(green.books[1].free, true);
  assert.equal((await searchBooks('Warbreaker')).books[0].author, 'Brandon Sanderson');
  assert.equal((await searchBooks('Laika Wallace')).books[0].author, 'Laika Wallace');
  assert.ok(freeFiction.every(b => b.cover && b.free && !b.url && !b.hash));
  assert.equal(new Set(freeFiction.map(b => b.id)).size, freeFiction.length);
});

test('author and title choose a verified archive book, never client-provided file URLs or aliases', async t => {
  const bytes = makeEpub(john);
  const calls = t.mock.method(globalThis, 'fetch', async url => String(url) === mirror
    ? new Response(bytes) : Response.redirect(mirror));
  const result = await request({ ...john, url: 'https://untrusted.example', epubTitle: 'Another book', includeEdition: true });
  assert.equal(result.headers.get('x-book-source'), 'Internet Archive');
  assert.equal(result.headers.get('content-type'), 'application/epub+zip');
  assert.match(result.headers.get('cache-control'), /no-store/);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
  assert.equal(calls.mock.callCount(), 2);
  const [first, second] = calls.mock.calls.map(call => call.arguments);
  assert.equal(first[0], 'https://archive.org/download/Zombicorns_Green/Zombicorns.epub');
  assert.equal(first[1].redirect, 'manual');
  assert.equal(second[1].redirect, 'error');
  assert.equal(first[1].signal, second[1].signal);
  for (const [, options] of [first, second]) {
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers, undefined);
  }
});

test('archive mirrors must serve the same file over HTTPS and cannot redirect again', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => null);
  for (const target of [
    mirror.replace('https:', 'http:'), mirror.replace('.org/', '.org.evil.test/'),
    mirror.replace('Zombicorns.epub', 'sample.epub'), mirror.replace('https://', 'https://name@'),
    mirror.replace('.org/', '.org:8888/'), mirror + '?other=true'
  ]) {
    calls.mock.resetCalls();
    calls.mock.mockImplementation(async () => Response.redirect(target));
    const res = await request(john);
    assert.equal(res.status, 404);
    assert.equal(calls.mock.callCount(), 1);
  }
});

test('author releases and licensed catalog picks require matching creator and book contents', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => null);
  for (const [book, expectedSource] of [
    [{ title: 'Bank Notes', author: 'Courtney Milan' }, 'Author website'],
    [{ title: 'Warbreaker', author: 'Brandon Sanderson' }, 'Unglue.it'],
    [{ title: 'Whisper in the Woods', author: 'Laika Wallace' }, 'Internet Archive']
  ]) {
    const expected = freeBooks.find(b => b.title === book.title);
    assert.ok(expected);
    const title = book.title === 'Whisper in the Woods' ? book.title + ': Shimmering Lake Summer Camp Book One' : book.title;
    calls.mock.mockImplementation(async () => new Response(makeEpub({ ...book, title })));
    const result = await request(book);
    assert.equal(result.headers.get('x-book-source'), expectedSource);
    calls.mock.mockImplementation(async () => new Response(makeEpub({ title, author: 'Someone Else' })));
    assert.equal((await request(book)).status, 404);
  }
});

test('unavailable books can have Amazon metadata without returning a borrowing link or a transferable EPUB', async t => {
  const book = { title: 'Deep End', author: 'Ali Hazelwood' };
  const row = {
    id: '123456', type: { id: 'ebook' }, title: book.title, firstCreatorName: book.author,
    formats: [{ id: 'ebook-epub-adobe' }, { id: 'ebook-kindle', identifiers: [{ type: 'ASIN', value: 'B0D3C17M1Z' }] }]
  };
  const calls = t.mock.method(globalThis, 'fetch', async () =>
    new Response('<script>window.OverDrive.titleCollection = ' + JSON.stringify([row]) + ';</script>'));
  const result = await request({ ...book, includeEdition: true });
  assert.match(result.headers.get('content-type'), /application\/json/);
  assert.match(result.headers.get('cache-control'), /no-store/);
  assert.equal(result.headers.get('x-book-source'), null);
  assert.deepEqual(await result.json(), {
    found: false, kindleUrl: 'https://www.amazon.com/dp/B0D3C17M1Z', limited: false
  });
  assert.equal((await request(book)).status, 404);
  assert.deepEqual(calls.mock.calls.map(c => new URL(c.arguments[0]).hostname),
    ['unglue.it', 'nypl.overdrive.com']);
});

test('recent publisher stories are discoverable by title or format, using the publisher download only', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const { books } = await searchBooks('short fiction');
  assert.ok(books.length > 0 && books.every(book => book.free && book.story));
  const [{ title, author, publisherPage }] = (await searchBooks('Knots of Red and Black')).books;
  assert.equal(author, 'Victoria Brun');
  assert.match(publisherPage, /^https:\/\/giganotosaurus\.org\/2026\//);
  calls.mock.resetCalls();
  calls.mock.mockImplementation(async () => new Response(makeEpub({ title, author })));
  const response = await request({ title, author, publisherPage: 'https://example.org', includeEdition: true });
  assert.equal(response.headers.get('x-book-source'), 'GigaNotoSaurus');
  assert.equal(calls.mock.callCount(), 1);
  assert.match(calls.mock.calls[0].arguments[0], /^https:\/\/giganotosaurus\.org\/ebooks\/2026\/.*\.epub$/);
});

test('a stale indexed URL still allows a verified alternate edition before a guest search', async t => {
  const html = body => new Response(body, { headers: { 'Content-Type': 'text/html' } });
  const book = { title: 'Bank Notes', author: 'Courtney Milan' };
  const bytes = makeEpub(book);
  const file = 'https://files.unglue.it/ebf/0123456789abcdef0123456789abcdef.epub';
  const calls = t.mock.method(globalThis, 'fetch', async url => {
    if (url === 'https://www.courtneymilan.com/uploads/Bank-Notes.epub') return new Response(null, { status: 404 });
    if (url.includes('/search/')) return html('<p><a href="/work/12/">Bank Notes</a></p><p>Courtney Milan</p><a href="/work/12/download/">Read</a>');
    if (url.endsWith('/work/12/download/')) return html('<a href="/download_ebook/34/">epub at Unglue.it</a>');
    if (url.endsWith('/download_ebook/34/')) return Response.redirect(file);
    if (url === file) return new Response(bytes);
    throw new Error('Unexpected request');
  });
  const response = await request({ ...book, includeEdition: true, includeHandoff: true });
  assert.equal(response.headers.get('x-book-source'), 'Unglue.it');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal(calls.mock.callCount(), 5);
});

test('Kindle exclusives have a direct store destination and never carry a free EPUB label', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const { books } = await searchBooks('Ali Hazelwood');
  assert.deepEqual(books.filter(b => b.kindleAsin).map(b => b.kindleAsin), ['B0D9KNVB11', 'B0F8NVX5QV']);
  assert.ok(books.every(book => !book.free));
});
