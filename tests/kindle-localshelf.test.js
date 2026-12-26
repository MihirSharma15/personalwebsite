import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { NextRequest } from 'next/server.js';
import { POST as pair } from '../src/app/api/kindle/setup/route.js';
import { POST as lookup } from '../src/app/api/kindle/epub/route.js';
import { POST as download } from '../src/app/api/kindle/limited/route.js';
import { privateSource } from '../src/lib/kindle/private-source.js';
import { guestSearchUrl, rememberGuestReturn, takeGuestReturn } from '../src/lib/kindle/guest-search.js';
import { atomicFixture, makeEpub } from './epub-fixture.js';

const target = { title: 'Atomic Habits', author: 'James Clear', isbn: '9780735211308' };
test('mobile return is tab-local, single-use, time-limited and bound to one book', t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'sessionStorage', old);
    else delete globalThis.sessionStorage;
  });
  const values = new Map();
  const storage = {
    setItem: (key, value) => values.set(key, value),
    getItem: key => values.get(key) ?? null,
    removeItem: key => values.delete(key)
  };
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
  let time = Date.now();
  t.mock.method(Date, 'now', () => time);
  const id = 'gr-40121378';
  rememberGuestReturn(id);
  assert.deepEqual(JSON.parse([...values.values()][0]), { id, expires: time + 900000 });
  assert.equal(takeGuestReturn('gr-55145261'), false);
  assert.equal(takeGuestReturn(id), true);
  assert.equal(takeGuestReturn(id), false);
  rememberGuestReturn(id);
  time += 900000;
  assert.equal(takeGuestReturn(id), false);
  assert.equal(values.size, 0);
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw Error('disabled'); } });
  rememberGuestReturn(id);
  assert.equal(takeGuestReturn(id), false);
});

test('only a confirmed pre-download challenge offers a browser search for this work', () => {
  for (const response of [null, {}, { skipped: true }, { verification: true },
    { verification: true, downloadRequested: true }, { verification: 'true', downloadRequested: false }]) {
    assert.equal(guestSearchUrl(target, response), null);
  }
  const challenge = { verification: true, downloadRequested: false, url: 'https://evil.invalid/' };
  const book = { ...target, title: 'Atomic Habits: An Easy & Proven Way to Build Good Habits & Break Bad Ones' };
  assert.equal(guestSearchUrl(book, challenge), 'https://z-lib.sk/s/Atomic%20Habits%20James%20Clear?page=1');
  const special = new URL(guestSearchUrl({ title: 'A/B? #1', author: 'A & B' }, challenge));
  assert.equal(special.origin, 'https://z-lib.sk');
  assert.equal(special.pathname, '/s/A%2FB%3F%20%231%20A%20%26%20B');
  assert.equal(special.search, '?page=1');
  assert.equal(special.hash, '');
});

const wrong = [
  '<z-bookcard id="1" title="Atomic Habits Workbook" author="James Clear" extension="epub"></z-bookcard>',
  '<z-bookcard id="2" title="Atomic Habits" author="Someone Else" extension="epub"></z-bookcard>',
  '<z-bookcard id="3" title="Atomic Habits" author="James Clear" extension="pdf"></z-bookcard>',
  '<z-bookcard id="4" title="Atomic Habits" author="James Clear" extension="epub" filesize="26000000"></z-bookcard>'
].join('');
const page = wrong + '<z-bookcard id="42" extension="epub">' +
  '<span slot="title">Atomic Habits: Tiny Changes, Remarkable Results</span>' +
  '<span slot="author">Clear, James</span></z-bookcard>' +
  '<z-bookcard id="45" title="Atomic Habits" author="James Clear" extension="epub"></z-bookcard>';

function request(path, body, cookie = '') {
  return new NextRequest('https://reader.invalid/api/kindle/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body)
  });
}

test('guest provider is opt-in and never takes a browser-supplied server', () => {
  delete process.env.ZLIBRARY_API_URL;
  delete process.env.KINDLE_LOCALSHELF_GUEST;
  assert.equal(privateSource(), null);
});

const installed = existsSync('.cache/localshelf/zlibrary.py');
test('LocalShelf uses its actual connector with an offline HTTPS transport', {
  skip: installed ? false : 'Install the optional LocalShelf connector first'
}, async t => {
  process.env.KINDLE_LOCALSHELF_GUEST = '1';
  process.env.KINDLE_ACCESS_CODE = 'local-only-test-code';
  process.env.ZLIBRARY_USER_KEY = 'unrelated-private-secret';
  delete process.env.SMTP_PASS;
  delete process.env.KINDLE_EPUB_SOURCES;
  const fixture = { mode: 'ok', page, book: '' };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(['unglue.it', 'nypl.overdrive.com'].includes(new URL(url).hostname));
    return new Response('<html></html>');
  });
  const run = childProcess.execFile;
  const child = t.mock.method(childProcess, 'execFile', (bin, args, options, callback) => {
    assert.equal(bin, 'python3');
    assert.deepEqual(args, ['-I', '-B', 'scripts/localshelf.py']);
    assert.equal(options.env.KINDLE_ACCESS_CODE, undefined);
    assert.equal(options.env.ZLIBRARY_USER_KEY, undefined);
    const proc = run(bin, ['-I', '-B', 'tests/localshelf-transport.py'], options, callback);
    proc.stdin.write(JSON.stringify(fixture) + '\n');
    return proc;
  });
  const getOne = cookie => download(request('limited', { ...target, action: 'use-one-download',
    url: 'https://evil.invalid', titles: ['Wrong Book'], limit: 1 }, cookie));
  assert.equal((await getOne('')).status, 401);
  const setup = await pair(request('setup', { code: process.env.KINDLE_ACCESS_CODE }));
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const found = await lookup(request('epub', { ...target, includeEdition: true }, cookie));
  assert.equal((await found.json()).limited, true);
  assert.equal(child.mock.callCount(), 0);
  fixture.mode = 'challenge';
  const blocked = await getOne(cookie);
  assert.equal(blocked.status, 503);
  assert.deepEqual(await blocked.json(), { verification: true, downloadRequested: false });
  fixture.mode = 'missing';
  fixture.page = wrong;
  assert.equal((await getOne(cookie)).status, 404);
  fixture.page = page;
  fixture.mode = 'quota';
  assert.equal((await getOne(cookie)).status, 429);
  fixture.mode = 'redirect';
  assert.equal((await getOne(cookie)).status, 503);
  fixture.mode = 'ok';
  fixture.book = makeEpub(target).toString('base64');
  assert.equal((await getOne(cookie)).status, 404);
  const complete = atomicFixture({ extra: { 'art.jpg': 'x'.repeat(4_100_000) } });
  fixture.book = complete.toString('base64');
  const result = await getOne(cookie);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('x-book-source'), 'LocalShelf');
  assert.match(result.headers.get('cache-control'), /private, no-store/);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), complete);
  assert.equal(child.mock.callCount(), 6);
});
