import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server.js';
import { webListing } from '../src/lib/kindle/web-listing.js';
import { POST as lookup } from '../src/app/api/kindle/epub/route.js';
import { POST as pair } from '../src/app/api/kindle/setup/route.js';
import { atomicFixture } from './epub-fixture.js';

const book = { title: 'Atomic Habits', author: 'James Clear' };
const search = 'https://z-lib.sk/s/Atomic%20Habits%20James%20Clear?page=1';
const card = '<z-bookcard id="42" title="Atomic Habits" author="James Clear" extension="epub"></z-bookcard>';
const html = (text, status = 200) => new Response(text, { status, headers: { 'Content-Type': 'text/html' } });

test('a web listing makes one credential-free search and only trusts the matched card’s detail page', async t => {
  const page = '<z-bookcard id="42" extension="EPUB" language="English">' +
    '<span slot="title">Atomic Habits: An Easy &amp; Proven Way to Build Good Habits &amp; Break Bad Ones</span>' +
    '<span slot="author">Clear, James</span><a href="/book/43/other">Other</a>' +
    '<a href="https://z-lib.sk/book/42/abcdef/atomic-habits.html">Details</a></z-bookcard>';
  const service = t.mock.method(globalThis, 'fetch', async () => html(page));
  assert.deepEqual(await webListing({ ...book, url: 'https://evil.invalid/', action: 'use-one-download' }),
    { state: 'matched', path: '/book/42/abcdef/atomic-habits.html' });
  assert.equal(service.mock.callCount(), 1);
  const [url, options] = service.mock.calls[0].arguments;
  assert.equal(url, search);
  assert.equal(options.method, 'GET');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'manual');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.headers, undefined);
  for (const path of ['/dl/42', '/book/42/abc/download', '/book/123', 'https://evil.invalid/book/42',
    '//evil.invalid/book/42', '/book/42#secret', '/book/42?token=private', '/book/42/file.epub']) {
    service.mock.mockImplementation(async () => html(card.replace('id=', 'href="' + path + '" id=')));
    assert.deepEqual(await webListing(book), { state: 'matched' });
  }
});

test('a near match, preview, different format, language, or oversized edition does not qualify', async t => {
  const rows = ['title="Atomic Habits Workbook"', 'author="Another Writer"', 'extension="pdf"',
    'filesize="25000001"', 'filename="Atomic_Habits_Sample.epub"', 'language="French"'].map(attr => {
    const [name] = attr.split('=');
    return card.replace(new RegExp(' ' + name + '="[^"]*"'), '').replace('id=', attr + ' id=');
  });
  t.mock.method(globalThis, 'fetch', () => html(rows.join('')));
  assert.deepEqual(await webListing(book), { state: 'missing' });
});

test('no redirects, retries, or false confirmations on challenge, denial, large response, or outage', async t => {
  const service = t.mock.method(globalThis, 'fetch');
  for (const [reply, state] of [
    [html('Checking your browser'), 'verify'], [html('Verifying your browser', 503), 'verify'],
    [html('307 Temporary Redirect DiamWall', 307), 'verify'],
    [Response.redirect('https://evil.invalid/book/42', 302), 'search'],
    [html('Access denied', 403), 'search'], [html(card, 429), 'limit'],
    [html('Sign in first'), 'search'], [html(card + ' '.repeat(1_000_000)), 'search'],
    [new Response(card, { headers: { 'Content-Type': 'application/epub+zip' } }), 'search'],
    [null, 'search']
  ]) {
    const before = service.mock.callCount();
    service.mock.mockImplementation(async () => {
      if (!reply) throw Error('unavailable');
      return reply;
    });
    assert.deepEqual(await webListing(book), { state });
    assert.equal(service.mock.callCount(), before + 1);
  }
  const before = service.mock.callCount();
  await assert.rejects(webListing(book, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(service.mock.callCount(), before);
});

function request(endpoint, body, cookie = '') {
  return new NextRequest('https://reader.invalid/api/kindle/' + endpoint, {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
}

test('only paired opt-in handoffs after existing sources can make a web listing request', async t => {
  const code = 'test-web-pairing-code';
  delete process.env.SMTP_PASS;
  delete process.env.SMTP_HOST;
  delete process.env.KINDLE_EMAIL;
  delete process.env.KINDLE_LOCALSHELF_GUEST;
  delete process.env.ZLIBRARY_API_URL;
  delete process.env.KINDLE_EPUB_SOURCES;
  process.env.KINDLE_ACCESS_CODE = code;
  process.env.KINDLE_WEB_LISTINGS = '1';
  const service = t.mock.method(globalThis, 'fetch', async url => {
    if (url === search) return html(card);
    if (url === 'https://reader.invalid/book') return new Response(atomicFixture());
    return html('<html></html>');
  });
  const checks = () => service.mock.calls.filter(c => new URL(c.arguments[0]).hostname === 'z-lib.sk').length;
  const read = (cookie, options) => lookup(request('epub', {
    ...book, includeEdition: true, includeHandoff: true, ...options
  }, cookie));
  assert.equal((await (await read('')).json()).handoff.state, 'search');
  const paired = await pair(request('setup', { code }));
  assert.equal(paired.status, 200);
  const cookie = paired.headers.get('set-cookie').split(';')[0];
  await read(cookie, { includeHandoff: false });
  assert.equal(checks(), 0);
  assert.equal((await (await read(cookie)).json()).handoff.state, 'matched');
  assert.equal(checks(), 1);
  service.mock.mockImplementationOnce(async () => html('Temporary outage', 503));
  const outage = await (await read(cookie, { title: 'Of Mice and Men', author: 'John Steinbeck' })).json();
  assert.equal(outage.incomplete, true);
  assert.equal(outage.found, false);
  assert.equal(checks(), 1, 'Do not start a guest search after an incomplete lookup');
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([{ ...book, url: 'https://reader.invalid/book' }]);
  const personal = await pair(request('setup', { code }));
  const personalCookie = personal.headers.get('set-cookie').split(';')[0];
  assert.equal((await read(personalCookie)).headers.get('x-book-source'), 'Personal collection');
  assert.equal(checks(), 1);
  delete process.env.KINDLE_EPUB_SOURCES;
  delete process.env.KINDLE_WEB_LISTINGS;
  assert.equal((await (await read(cookie)).json()).handoff.state, 'search');
  assert.equal(checks(), 1);
});
