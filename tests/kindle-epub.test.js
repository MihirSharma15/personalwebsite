import { unzipSync, strFromU8 } from 'fflate';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchEpub, findEpub, validateEpub, MAX_EPUB_BYTES } from '../src/lib/kindle/epub.js';
import { makeEpub, essayFixture } from './epub-fixture.js';

const book = { title: 'Pride and Prejudice', author: 'Jane Austen' };

test('checks embedded title and author, allowing initials, accents and alternate titles', async () => {
  const bytes = makeEpub({ title: 'Jane Eyre: An Autobiography', author: 'Charlotte Brontë' });
  assert.equal(await validateEpub(bytes), true);
  assert.equal(await validateEpub(bytes, { title: 'Jane Eyre', author: 'C. Bronte' }), true);
  assert.equal(await validateEpub(bytes, { title: 'Jane Eyre', author: 'Brontë, Charlotte' }), true);
  assert.equal(await validateEpub(bytes, { title: 'Jane Eyre', author: 'Emily Brontë' }), false);
  assert.equal(await validateEpub(bytes, book), false);
});

test('rejects error pages, samples, broken chapters, corruption, and protected books', async () => {
  const broken = makeEpub();
  broken[broken.indexOf('bluejay')] ^= 1; // damage chapter data without updating its CRC
  for (const file of [
    broken,
    Buffer.from('<html>Sign in to download</html>'),
    makeEpub().subarray(0, -1),
    makeEpub({ title: 'Blue Morning (Free Preview)' }),
    makeEpub({ extra: { mimetype: 'application/zip' } }),
    makeEpub({ extra: { 'META-INF/encryption.xml': '<encryption/>' } }),
    makeEpub({ extra: { 'META-INF/container.xml': '<container/>' } }),
    makeEpub({ extra: { 'one.xhtml': '' } }),
    makeEpub({ extra: { '../one.xhtml': 'Extra file' } }),
  ]) assert.equal(await validateEpub(file), false);
});

test('does not make an external request for the wrong author, a sample or a missing title', async t => {
  const provider = t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected request'));
  assert.equal(await findEpub({ ...book, author: 'Julia Austen' }), null);
  assert.equal(await findEpub({ ...book, title: 'Pride and Prejudice (Excerpt)' }), null);
  assert.equal(await findEpub({ ...book, title: 'Blue Morning', gutenbergId: '../123' }), null);
  assert.equal(provider.mock.callCount(), 0);
});

test('looks up Gutenberg IDs and falls back to the lighter full edition for oversized books', async t => {
  const provider = t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('-images.epub')) return new Response(null, { headers: { 'content-length': '5000000' } });
    return new Response(makeEpub(book));
  });
  const result = await findEpub(book);
  assert.equal(result.source, 'Project Gutenberg');
  assert.equal(await validateEpub(result.bytes), true);
  assert.deepEqual(provider.mock.calls.map(call => call.arguments[0]), [
    'https://www.gutenberg.org/cache/epub/1342/pg1342-images.epub',
    'https://www.gutenberg.org/cache/epub/1342/pg1342.epub'
  ]);
});

test('bounds unknown-size downloads and distinguishes absent books from provider failures', async t => {
  const url = 'https://example.org/fiction.epub';
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response(Buffer.alloc(MAX_EPUB_BYTES + 1)));
  assert.equal(await fetchEpub(url), null);
  const options = provider.mock.calls[0].arguments[1];
  assert.equal(options.cache, 'no-store');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  provider.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  assert.equal(await findEpub(book), null);
  provider.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  await assert.rejects(findEpub(book), /503/);
});

test('archive-only repair corrects a MIME line ending and preserves the full reading contents', async t => {
  const url = 'https://archive.org/download/example/story.epub';
  const make = extra => makeEpub({ ...book, extra: { mimetype: 'application/epub+zip\n', ...extra } });
  const original = make();
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response(original));
  assert.equal(await validateEpub(original, book), false);
  assert.equal(await fetchEpub(url, { book }), null);
  const fixed = await fetchEpub(url, { book, archive: true });
  assert.equal(await validateEpub(fixed, book), true);
  const before = unzipSync(original), after = unzipSync(fixed);
  assert.equal(strFromU8(after.mimetype), 'application/epub+zip');
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const path of Object.keys(before)) {
    if (path !== 'mimetype') assert.deepEqual(after[path], before[path]);
  }
  const damaged = make();
  damaged[damaged.indexOf('bluejay')] ^= 1;
  for (const bytes of [
    damaged, make({ 'one.xhtml': '' }), make({ 'META-INF/rights.xml': '<rights/>' }),
    make({ 'META-INF/encryption.xml': '<encryption/>' }), make({ 'META-INF/signatures.xml': '<signatures/>' }),
    make({ mimetype: 'application/zip\n' }), makeEpub({ extra: { mimetype: 'application/epub+zip\n' } })
  ]) {
    provider.mock.mockImplementation(async () => new Response(bytes));
    assert.equal(await fetchEpub(url, { book, archive: true }), null);
  }
});

test('US subtitle and short title match without accepting samples, summaries or a different author', async () => {
  const book = { title: 'The Anthropocene Reviewed', author: 'John Green' };
  const title = book.title + ': Essays on a Human-Centered Planet';
  assert.equal(await validateEpub(essayFixture({ ...book, title }), book), true);
  assert.equal(await validateEpub(essayFixture(book), { ...book, title }), true);
  for (const wrong of [
    { ...book, title: title + ' (Sample)' },
    { ...book, title: book.title + ': A Companion' },
    { ...book, title: 'Summary of ' + book.title },
    { title, author: 'Another Writer' },
  ]) assert.equal(await validateEpub(essayFixture(wrong), book), false);
});
