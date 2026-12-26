import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import nodemailer from 'nodemailer';
import { POST as lookup } from '../src/app/api/kindle/epub/route.js';
import { POST as acquire } from '../src/app/api/kindle/limited/route.js';
import { POST as pair } from '../src/app/api/kindle/setup/route.js';
import { POST as send } from '../src/app/api/kindle/send/route.js';
import { privateSource } from '../src/lib/kindle/private-source.js';
import { essayFixture, makeEpub } from './epub-fixture.js';

const site = 'https://example.org/api/kindle/';
const api = 'https://catalog.invalid/eapi';
const file = 'https://files.invalid/download';
const book = { title: 'Blue Morning', author: 'Robin May', isbn: '9780000000001' };
const entry = { ...book, id: 42, hash: 'ABC', extension: 'epub', language: 'English' };

beforeEach(t => {
  Object.assign(process.env, {
    KINDLE_EMAIL: 'reader@kindle.com', KINDLE_ACCESS_CODE: 'test-pairing-code',
    SMTP_HOST: 'smtp.invalid', SMTP_USER: 'test@example.org', SMTP_PASS: 'demo', SMTP_PORT: '587',
    ZLIBRARY_API_URL: api + '/', ZLIBRARY_FILE_HOSTS: 'files.invalid',
    ZLIBRARY_USER_ID: '42', ZLIBRARY_USER_KEY: 'secret-test-key'
  });
  delete process.env.SMTP_FROM;
  delete process.env.KINDLE_EPUB_SOURCES;
  t.mock.method(nodemailer, 'createTransport', () => assert.fail('Unexpected email'));
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected fetch'));
});

function request(path, data, cookie = '', signal) {
  const headers = { cookie };
  if (!(data instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    data = JSON.stringify(data);
  }
  return new NextRequest(site + path, { method: 'POST', headers, body: data, signal });
}

async function pairDevice() {
  const response = await pair(request('setup', { code: 'test-pairing-code' }));
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}

function limited(cookie, data = book, signal) {
  return acquire(request('limited', { ...data, action: 'use-one-download' }, cookie, signal));
}

// These public hosts only receive synthetic HTML. All other requests are
// recorded separately so unexpected download attempts cannot go unnoticed.
function publicHost(url) {
  return ['unglue.it', 'nypl.overdrive.com'].includes(new URL(url).hostname);
}

function providerCalls() {
  return fetch.mock.calls.map(call => call.arguments).filter(([url]) => !publicHost(url));
}

function mockProvider(provider) {
  fetch.mock.resetCalls();
  fetch.mock.mockImplementation(async (url, options) => {
    if (publicHost(url)) return new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } });
    return provider(String(url), options);
  });
}

function responses(...queue) {
  mockProvider(async () => {
    const next = queue.shift();
    assert.ok(next, 'Unexpected provider call');
    return next instanceof Response ? next : Response.json(next);
  });
}

test('unconfigured or insecure endpoints cannot enable private lookup', async () => {
  for (const endpoint of ['', 'invalid-url', 'http://catalog.invalid', 'https://user:pass@catalog.invalid']) {
    process.env.ZLIBRARY_API_URL = endpoint;
    assert.equal(privateSource(), null);
    const result = await lookup(request('epub', { ...book, endpoint: api }));
    assert.equal(result.status, 404);
    assert.deepEqual(await result.json(), { found: false });
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('a public lookup cannot query the private account or send even a valid book', async () => {
  const result = await lookup(request('epub', { ...book, code: 'test-pairing-code' }));
  assert.equal(result.status, 404);
  assert.deepEqual(await result.json(), { found: false });
  assert.equal((await limited('', { ...book, code: 'test-pairing-code' })).status, 401);
  const upload = new FormData();
  upload.set('file', new Blob([makeEpub()]), 'blue.epub');
  assert.deepEqual(await lookup(request('epub', upload)).then(r => r.json()), { valid: true });
  assert.equal((await send(request('send', upload))).status, 401);
  assert.equal(nodemailer.createTransport.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test('public editions are preferred without consuming private downloads', async () => {
  const classic = { title: 'Pride and Prejudice', author: 'Jane Austen' };
  const cookie = await pairDevice();
  for (const read of [() => lookup(request('epub', classic, cookie)), () => limited(cookie, classic)]) {
    responses(new Response(makeEpub(classic)));
    const result = await read();
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('X-Book-Source'), 'Project Gutenberg');
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(new URL(fetch.mock.calls[0].arguments[0]).host, 'www.gutenberg.org');
  }
});

test('a paired reader receives a verified matching EPUB without exposing the session', async () => {
  const bytes = makeEpub();
  responses(
    { books: [{ ...entry, id: 7, isbn: '000' }, { ...entry, title: 'BLUE MORNING' }] },
    { file: { downloadLink: file } },
    new Response(bytes)
  );
  const result = await limited(await pairDevice());
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'application/epub+zip');
  assert.equal(result.headers.get('x-book-source'), 'Z-Library');
  assert.match(result.headers.get('cache-control'), /private, no-store/);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
  assert.ok(fetch.mock.calls.some(c => String(c.arguments[0]).startsWith('https://unglue.it/search/')));
  const calls = providerCalls();
  assert.deepEqual(calls.map(([url]) => String(url)), [
    api + '/book/search', api + '/book/42/ABC/file', file
  ]);
  assert.equal(calls[0][1].body.get('message'), 'Blue Morning Robin May');
  assert.equal(calls[0][1].body.get('extensions[]'), 'epub');
  for (const [, options] of calls) {
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
  }
  assert.match(calls[0][1].headers.Cookie, /secret-test-key/);
  assert.match(calls[1][1].headers.Cookie, /secret-test-key/);
  assert.equal(new Headers(calls[2][1].headers).has('cookie'), false);
  assert.equal(calls[2][1].credentials, 'omit');
});

test('a paired phone can validate and share a large private EPUB without a mail account', async () => {
  delete process.env.SMTP_PASS;
  const target = { title: 'The Anthropocene Reviewed', author: 'John Green', isbn: '9780525555223' };
  const title = target.title + ': Essays on a Human-Centered Planet';
  const bytes = essayFixture({ title, extra: { 'art.jpg': 'x'.repeat(6_400_000) } });
  responses(
    { books: [{ ...entry, ...target, title, language: 'eng', filesize: bytes.length }] },
    { file: { downloadLink: file } }, new Response(bytes)
  );
  assert.equal((await limited('', target)).status, 401);
  const pairing = await pair(request('setup', { code: 'test-pairing-code' }));
  assert.deepEqual(await pairing.json(), { configured: true, shareOnly: true, requiresCode: false });
  const cookie = pairing.headers.get('set-cookie').split(';')[0];
  assert.doesNotMatch(cookie, /secret-test-key|catalog\.invalid/);
  const browse = await lookup(request('epub', { ...target, includeEdition: true }, cookie));
  assert.equal((await browse.json()).limited, true);
  assert.equal(providerCalls().length, 0);
  const result = await limited(cookie, target);
  assert.equal(result.status, 200);
  assert.equal(Number(result.headers.get('x-book-length')), bytes.length);
  assert.match(result.headers.get('cache-control'), /private, no-store/);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
  assert.equal(providerCalls().length, 3);
  assert.equal((await send(request('send', new FormData(), cookie))).status, 503);
  assert.equal(nodemailer.createTransport.mock.callCount(), 0);
});

test('a phone must pair again when adding or replacing a private account', async () => {
  delete process.env.SMTP_PASS;
  delete process.env.ZLIBRARY_API_URL;
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([{ ...book, url: file }]);
  const personal = await pairDevice();
  process.env.ZLIBRARY_API_URL = api;
  assert.equal((await limited(personal)).status, 401);
  const paired = await pairDevice();
  process.env.ZLIBRARY_USER_KEY = 'replacement-key';
  assert.equal((await limited(paired)).status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});

test('near titles, other authors, and incompatible editions never reach the file API', async () => {
  responses({ books: [
    { ...entry, title: 'Blue Morning 2' }, { ...entry, title: 'Blue Morning Sample' },
    { ...entry, author: 'Roberta May' }, { ...entry, extension: 'PDF' },
    { ...entry, language: 'Spanish' }, { ...entry, hash: '../other' },
    { ...entry, filesize: '25000001' }
  ] });
  const result = await limited(await pairDevice());
  assert.equal(result.status, 404);
  assert.equal(providerCalls().length, 1);
});

test('insecure, unlisted or credential-bearing download links stop before file retrieval', async () => {
  const cookie = await pairDevice();
  for (const link of [
    'http://files.invalid/download', 'https://files.invalid.other.invalid/download',
    'https://files.invalid:8443/download', 'https://user:pass@files.invalid/download'
  ]) {
    responses({ books: [entry] }, { file: { downloadLink: link } });
    const result = await limited(cookie);
    assert.equal(result.status, 503);
    assert.equal(providerCalls().length, 2);
    assert.doesNotMatch(await result.text(), /secret-test-key|files\.invalid/);
  }
});

test('mislabeled files are rejected and service errors stay private', async () => {
  const cookie = await pairDevice();
  responses({ books: [entry, { ...entry, id: 43 }] }, { file: { downloadLink: file } },
    new Response(makeEpub({ title: 'Another Book' })));
  assert.equal((await limited(cookie)).status, 404);
  assert.equal(providerCalls().length, 3, 'an invalid first file must not trigger a second download');
  responses(new Response('sensitive provider details', { status: 500 }));
  const error = await limited(cookie);
  assert.equal(error.status, 503);
  assert.doesNotMatch(await error.text(), /sensitive|secret-test-key/);
  assert.equal((await lookup(request('epub', { author: book.author }, cookie))).status, 400);
  const upload = new FormData();
  upload.set('file', new Blob(['not a book']), 'blue.epub');
  assert.equal((await lookup(request('epub', upload, cookie))).status, 422);
  assert.equal(providerCalls().length, 1);
});

test('a paired browser can never spend a download via the public endpoint', async () => {
  const cookie = await pairDevice();
  responses();
  for (const includeEdition of [false, true]) {
    const result = await lookup(request('epub', { ...book, includeEdition, action: 'use-one-download' }, cookie));
    assert.equal(result.status, includeEdition ? 200 : 404);
    assert.deepEqual(await result.json(), includeEdition
      ? { found: false, kindleUrl: null, limited: true }
      : { found: false });
  }
  assert.equal(providerCalls().length, 0);
});

test('limited requests require complete book details and the exact action from a paired browser', async () => {
  const cookie = await pairDevice();
  for (const action of [undefined, false, true, 'true', 'use-one-download ', ['use-one-download']]) {
    const result = await acquire(request('limited', { ...book, action }, cookie));
    assert.equal(result.status, 400);
  }
  assert.equal((await limited(cookie, { author: book.author })).status, 400);
  assert.equal((await limited(cookie, { title: book.title })).status, 400);
  assert.equal((await limited('kindle_device=expired')).status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});

test('an empty download link does not trigger a second candidate', async () => {
  responses({ books: [entry, { ...entry, id: 43 }] }, { file: { downloadLink: '' } });
  const result = await limited(await pairDevice(), { title: book.title, author: book.author });
  assert.equal(result.status, 404);
  assert.match(String(fetch.mock.calls[0].arguments[0]), /^https:\/\/unglue\.it\/search\//);
  assert.equal(providerCalls().length, 2);
});

test('leaving during the catalog search stops the file request even if the search returns a hit', async () => {
  const controller = new AbortController();
  mockProvider(async () => {
    controller.abort();
    return Response.json({ books: [entry] });
  });
  const result = await limited(await pairDevice(), book, controller.signal);
  assert.ok(!result.ok);
  assert.deepEqual(providerCalls().map(([url]) => String(url)), [api + '/book/search']);
});

test('a second click cannot start another download for the same book while one is pending', async () => {
  const cookie = await pairDevice();
  let release, started;
  const pause = new Promise(resolve => { release = resolve; });
  const searching = new Promise(resolve => { started = resolve; });
  let searches = 0;
  mockProvider(async url => {
    if (url === api + '/book/search') {
      if (++searches === 1) {
        started();
        await pause;
      }
      return Response.json({ books: [entry] });
    }
    if (url === api + '/book/42/ABC/file') return Response.json({ file: { downloadLink: file } });
    if (url === file) return new Response(makeEpub());
    assert.fail('Unexpected provider call');
  });
  const first = limited(cookie);
  try {
    await searching;
    assert.equal((await limited(cookie)).status, 409);
  } finally {
    release();
  }
  assert.equal((await first).status, 200);
  assert.equal(searches, 1);
  assert.equal(providerCalls().length, 3);
});

test('browsing and retries leave all five downloads available and the sixth explicit request surfaces the limit', async () => {
  const cookie = await pairDevice();
  let credits = 5;
  let searches = 0;
  let attempts = 0;
  let transfers = 0;
  mockProvider(async url => {
    if (url === api + '/book/search') {
      searches++;
      return Response.json({ books: [entry, { ...entry, id: 43 }] });
    }
    if (url === api + '/book/42/ABC/file') {
      attempts++;
      if (!credits) return new Response('sensitive quota details', { status: 429 });
      credits--;
      return Response.json({ file: { downloadLink: file } });
    }
    if (url === file) {
      transfers++;
      return new Response(makeEpub());
    }
    assert.fail('Unexpected provider call');
  });

  for (let i = 0; i <= 5; i++) {
    for (let retry = 0; retry < 2; retry++) {
      const result = await lookup(request('epub', { ...book, includeEdition: true }, cookie));
      assert.equal(result.status, 200);
      assert.deepEqual(await result.json(), { found: false, kindleUrl: null, limited: true });
    }
    assert.equal(searches, i);
    assert.equal(attempts, i);
    assert.equal(credits, 5 - i);
    const result = await limited(cookie);
    if (i < 5) {
      assert.equal(result.status, 200);
      assert.equal(result.headers.get('content-type'), 'application/epub+zip');
    } else {
      assert.equal(result.status, 429);
      assert.doesNotMatch(await result.text(), /sensitive|secret-test-key/);
    }
  }
  assert.equal(attempts, 6);
  assert.equal(transfers, 5);
  assert.equal(credits, 0);
  assert.equal(providerCalls().length, 17);
});

test('an unavailable public book source stops the private request', async () => {
  const classic = { title: 'Pride and Prejudice', author: 'Jane Austen' };
  mockProvider(async () => new Response(null, { status: 503 }));
  const result = await limited(await pairDevice(), classic);
  assert.equal(result.status, 503);
  assert.ok(providerCalls().length > 0);
  assert.ok(providerCalls().every(([url]) => new URL(url).hostname === 'www.gutenberg.org'));
});

test('a limit from the catalog or transfer host also stops the request and hides provider details', async () => {
  const cookie = await pairDevice();
  for (const prefix of [[], [
    { books: [entry, { ...entry, id: 43 }] }, { file: { downloadLink: file } }
  ]]) {
    responses(...prefix, new Response('sensitive quota details', { status: 429 }));
    const result = await limited(cookie);
    assert.equal(result.status, 429);
    assert.equal(providerCalls().length, prefix.length + 1);
    assert.doesNotMatch(await result.text(), /sensitive|secret-test-key/);
  }
});

test('a temporary issue with the live public catalog never counts as permission to spend quota', async () => {
  const cookie = await pairDevice();
  for (const failure of [() => new Response(null, { status: 503 }), () => { throw new Error('Network unavailable'); }]) {
    fetch.mock.resetCalls();
    fetch.mock.mockImplementation(async () => failure());
    const result = await limited(cookie);
    assert.equal(result.status, 503);
    assert.equal((await result.json()).skipped, true);
    assert.equal(providerCalls().length, 0);
  }
});

test('a limited option needs both pairing and provider configuration', async () => {
  responses();
  delete process.env.KINDLE_ACCESS_CODE;
  const result = await lookup(request('epub', { ...book, includeEdition: true }));
  assert.deepEqual(await result.json(), { found: false });
  assert.equal(providerCalls().length, 0);
});
