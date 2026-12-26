import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import childProcess from 'node:child_process';
import { NextRequest } from 'next/server.js';
import { availabilityState, guestSearchUrl } from '../src/lib/kindle/guest-search.js';
import { POST as lookup } from '../src/app/api/kindle/epub/route.js';
import { POST as pair } from '../src/app/api/kindle/setup/route.js';
import { atomicFixture } from './epub-fixture.js';

const book = { title: 'Atomic Habits', author: 'James Clear' };
const search = 'https://z-lib.sk/s/Atomic%20Habits%20James%20Clear?page=1';
const payload = { ...book, includeHandoff: true, includeEdition: true, action: 'use-one-download' };
const code = 'test-handoff-only';
function request(endpoint, body, cookie = '') {
  return new NextRequest('https://reader.invalid/api/kindle/' + endpoint, {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
}

test('listing links accept only book pages on the configured site and never link to a transfer', () => {
  assert.equal(guestSearchUrl(book, { state: 'matched', path: '/book/42/abCD/atomic-habits.html' }),
    'https://z-lib.sk/book/42/abCD/atomic-habits.html');
  for (const path of [null, '/dl/42', '//elsewhere.invalid/book/42', '/book/3/abc/download',
    'https://evil.invalid/', '/book/42?secret', '/book/42/a/../b', '/book/42/a/1.epub', '/book/42#dl']) {
    assert.equal(guestSearchUrl(book, { state: 'matched', path }), search);
  }
  for (const state of ['search', 'verify']) assert.equal(guestSearchUrl(book, { state, path: '/book/43' }), search);
  for (const state of ['limit', 'missing']) assert.equal(guestSearchUrl(book, { state }), null);
});

test('without a pairing only a manual search is offered, even if another source times out', async t => {
  process.env.KINDLE_LOCALSHELF_GUEST = '1';
  process.env.KINDLE_ACCESS_CODE = code;
  const service = t.mock.method(globalThis, 'fetch', async () => new Response('<html></html>'));
  const runs = t.mock.method(childProcess, 'execFile', () => assert.fail('Unexpected connector'));
  for (const error of [false, true]) {
    if (error) service.mock.mockImplementation(async () => { throw Error('Outage'); });
    const response = await lookup(request('epub', payload));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.handoff, { state: 'search' });
    assert.equal(result.incomplete, error);
    assert.equal(availabilityState(book, result), error ? 'fallback' : 'discover');
    assert.equal(result.found, false);
    assert.equal(result.limited, undefined);
    assert.match(response.headers.get('cache-control'), /private, no-store/);
  }
  assert.equal(runs.mock.callCount(), 0);
});

test('a validated existing copy skips the manual flow and all guest traffic', async t => {
  process.env.KINDLE_ACCESS_CODE = code;
  process.env.KINDLE_LOCALSHELF_GUEST = '1';
  process.env.KINDLE_EPUB_SOURCES = JSON.stringify([{ ...book, url: 'https://reader.invalid/my-copy' }]);
  const cookie = (await pair(request('setup', { code }))).headers.get('set-cookie').split(';')[0];
  const runs = t.mock.method(childProcess, 'execFile', () => assert.fail('Unexpected connector'));
  const bytes = atomicFixture();
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  const response = await lookup(request('epub', payload, cookie));
  assert.equal(response.headers.get('content-type'), 'application/epub+zip');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal(runs.mock.callCount(), 0);
});

test('the paired book page requests listing metadata only, including when a browser check is needed', {
  skip: !existsSync('.cache/localshelf/zlibrary.py') && 'Optional LocalShelf module not installed'
}, async t => {
  delete process.env.KINDLE_EPUB_SOURCES;
  process.env.KINDLE_LOCALSHELF_GUEST = '1';
  process.env.KINDLE_ACCESS_CODE = code;
  const cookie = (await pair(request('setup', { code }))).headers.get('set-cookie').split(';')[0];
  t.mock.method(globalThis, 'fetch', async () => new Response('<html></html>'));
  const fixture = {
    listing: true, mode: 'ok',
    page: '<z-bookcard title="Atomic Habits" author="James Clear" id="42" extension="epub" href="/book/42/abc/atomic-habits.html"></z-bookcard>'
  };
  const run = childProcess.execFile;
  const calls = t.mock.method(childProcess, 'execFile', (bin, args, options, callback) => {
    const child = run(bin, ['-I', '-B', 'tests/localshelf-transport.py'], options, callback);
    child.stdin.write(JSON.stringify(fixture) + '\n');
    return child;
  });
  for (const [mode, expected] of [['ok', 'matched'], ['wall','verify'], ['search-quota','limit']]) {
    fixture.mode = mode;
    const response = await lookup(request('epub', { ...payload, listing: false, url: 'https://evil.invalid' }, cookie));
    const result = await response.json();
    assert.equal(result.found, false);
    assert.equal(result.handoff.state, expected);
    if (expected === 'matched') assert.equal(result.handoff.path, '/book/42/abc/atomic-habits.html');
  }
  assert.equal(calls.mock.callCount(), 3);
});
