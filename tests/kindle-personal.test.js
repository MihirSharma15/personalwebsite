import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, beforeEach } from 'node:test';
import { NextRequest } from 'next/server.js';
import { POST as lookup } from '../src/app/api/kindle/epub/route.js';
import { GET as status, POST as pair } from '../src/app/api/kindle/setup/route.js';
import { POST as send } from '../src/app/api/kindle/send/route.js';
import { POST as limited } from '../src/app/api/kindle/limited/route.js';
import { validateEpub } from '../src/lib/kindle/epub.js';
import { validateLocalEpub } from '../src/lib/kindle/local-epub.js';
import { personalBooks } from '../src/lib/kindle/personal.js';
import { makeEpub, essayFixture } from './epub-fixture.js';

const url = 'https://reader.invalid/api/kindle/';
const book = { title: 'The Anthropocene Reviewed', author: 'John Green' };
const source = { ...book, url: 'https://files.invalid/books/essay.epub?key=private-test-key' };
const code = 'paired-reader-test-only';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const request = (endpoint, data, cookie = '') => new NextRequest(url + endpoint, {
  method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', cookie }
});
const enroll = async () => {
  const res = await pair(request('setup', { code }));
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
};
const read = (cookie, data = book) => lookup(request('epub', data, cookie));

beforeEach(() => {
  delete process.env.SMTP_PASS;
  delete process.env.ZLIBRARY_API_URL;
  process.env.KINDLE_ACCESS_CODE = code;
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([source]);
});

test('device sharing requires no code or cookie and never grants server access', async () => {
  delete process.env.KINDLE_EPUB_SOURCES;
  for (const existingCode of [true, false]) {
    if (!existingCode) delete process.env.KINDLE_ACCESS_CODE;
    const response = status(new NextRequest(url + 'setup'));
    assert.deepEqual(await response.json(), { configured: true, shareOnly: true, requiresCode: false });
    assert.equal(response.headers.has('set-cookie'), false);
    const attempt = await pair(request('setup', { code }));
    assert.equal(attempt.status, 400);
    assert.equal(attempt.headers.has('set-cookie'), false);
    assert.equal((await send(request('send', {}))).status, 503);
    assert.equal((await limited(request('limited', { ...book, action: 'use-one-download' }))).status, 401);
  }
});

test('removing a setup code closes an existing private session', async t => {
  const cookie = await enroll();
  delete process.env.KINDLE_ACCESS_CODE;
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  assert.equal((await read(cookie)).status, 404);
  assert.equal(provider.mock.callCount(), 0);
  assert.equal((await pair(request('setup', { code }))).status, 503);
});

test('a paired phone can reopen a large verified source repeatedly without email or a stored copy', async t => {
  const copy = essayFixture({ extra: { 'art.jpg': '0'.repeat(6_000_000) } });
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([{ ...source, sha256: hash(copy) }]);
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response(copy));
  assert.deepEqual(await status(new NextRequest(url+'setup')).json(),
    { configured: true, shareOnly: true, requiresCode: true });
  assert.equal((await read()).status, 404);
  assert.equal(provider.mock.callCount(), 0);
  const cookie = await enroll();
  assert.equal((await limited(request('limited', { ...book, action: 'use-one-download' }, cookie))).status, 401);
  assert.equal((await send(request('send', {}, cookie))).status, 503);

  for (const title of [book.title, book.title + ': Essays on a Human-Centered Planet', book.title]) {
    const res = await read(cookie, { ...book, title, url: 'https://bad.invalid/elsewhere' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /private, no-store/);
    assert.equal(res.headers.get('content-type'), 'application/epub+zip');
    assert.equal(Number(res.headers.get('x-book-length')), copy.length);
    assert.doesNotMatch(JSON.stringify([...res.headers]), /private-test-key|files\.invalid/);
    assert.equal(hash(Buffer.from(await res.arrayBuffer())), hash(copy));
  }
  assert.equal(provider.mock.callCount(), 3);
  for (const { arguments: [link, options] } of provider.mock.calls) {
    assert.equal(link, source.url);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'omit');
  }
  process.env.KINDLE_ACCESS_CODE += 'rotated';
  assert.equal((await read(cookie)).status, 404);
  assert.equal(provider.mock.callCount(), 3);
});

test('a short title can find one paired edition but cannot choose between conflicting subtitles', async t => {
  const name = { title: 'The Lantern Orchard', author: 'Robin May' };
  const first = { ...name, title: name.title + ': A Winter in the Hills', url: 'https://files.invalid/first' };
  const second = { ...name, title: name.title + ': A Summer by the Sea', url: 'https://files.invalid/second' };
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response(makeEpub(first)));
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([first]);
  const cookie = await enroll();
  assert.equal((await read(cookie, name)).status, 200);
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([second, first]);
  assert.equal((await read(cookie, name)).status, 404);
  assert.equal(provider.mock.callCount(), 1);
  assert.equal((await read(cookie, first)).status, 200);
  assert.equal(provider.mock.calls[1].arguments[0], first.url);
});

test('changing file contents, failed responses, and a wrong work never cause automatic delivery', async t => {
  const original = essayFixture();
  const cookie = await enroll();
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([{ ...source, sha256: hash(original) }]);
  const provider = t.mock.method(globalThis, 'fetch', async () => new Response(essayFixture({ extra: { 'other.txt': 'edited' } })));
  assert.equal((await read(cookie, { ...book, author: 'Another Writer' })).status, 404);
  assert.equal(provider.mock.callCount(), 0);
  assert.equal((await read(cookie)).status, 503);
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([source]);
  for (const body of [makeEpub(book), makeEpub(), 'Login required', new Response(null,{status:429})]) {
    provider.mock.mockImplementation(async () => body instanceof Response ? body : new Response(body));
    const res = await read(cookie);
    assert.equal(res.status, 503);
    assert.doesNotMatch(await res.text(), /private-test-key|files\.invalid/);
  }
  provider.mock.mockImplementation(async () => new Response(original));
  assert.equal((await read(cookie)).status, 200);
});

test('a mislabeled excerpt, a table of contents alone or a missing ending fails on phone and server', async () => {
  const filler = 'test word '.repeat(22000);
  for (const text of [
    'Canada Geese The Yips The Notes App ' + filler,
    'Canada Geese ' + filler + ' The Yips ' + filler,
    '<nav>Canada Geese ' + filler + ' The Yips ' + filler + ' The Notes App</nav>' + filler,
    'Canada Geese ' + filler + ' The Yips ' + filler + ' The Notes App'
  ]) {
    const preview = makeEpub({ ...book, extra: { 'one.xhtml': '<html><body>' + text + '</body></html>' } });
    assert.equal(await validateEpub(preview, book), false);
    assert.equal(await validateLocalEpub(preview, book), false);
  }
});

test('missing, malformed or untrusted source configuration leaves private access disabled', async () => {
  for (const spec of ['bad json', '[]', ...[
    { url: 'http://files.invalid/book' }, { url: 'https://a:secret@files.invalid/book' },
    { sha256: 'broken' }, { author: '' }, { title: '' }
  ].map(change => JSON.stringify([{ ...source, ...change }]))]) {
    process.env.KINDLE_EPUB_SOURCES = spec;
    assert.deepEqual(personalBooks(), []);
    assert.deepEqual(await status(new NextRequest(url+'setup')).json(), { configured: false, requiresCode: false });
  }
});
