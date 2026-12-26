import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { guestListing } from '../src/lib/kindle/localshelf.js';

const book = {
  title: 'Atomic Habits: An Easy & Proven Way to Build Good Habits & Break Bad Ones',
  author: 'James Clear',
  // A reader cannot switch to transfer mode or inject a URL.
  url: 'https://elsewhere.invalid/', listing: false, limit: 1
};
const card = (attributes = '', children = '') =>
  '<z-bookcard id="42" extension="epub" ' + attributes + '>' +
  '<span slot="title">Atomic Habits: Tiny Changes, Remarkable Results</span>' +
  '<span slot="author">Clear, James</span>' + children + '</z-bookcard>';

test('a cancelled listing never starts a process', async t => {
  t.mock.method(childProcess, 'execFile', () => assert.fail('Unexpected process'));
  await assert.rejects(guestListing(book, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(childProcess.execFile.mock.callCount(), 0);
});

const installed = existsSync('.cache/localshelf/zlibrary.py');
test('read-only listings use exactly one offline search with no file, credentials, or redirect', {
  skip: installed ? false : 'Install the optional LocalShelf connector first'
}, async t => {
  const fixture = { listing: true };
  const run = childProcess.execFile;
  const child = t.mock.method(childProcess, 'execFile', (bin, args, options, callback) => {
    assert.equal(bin, 'python3');
    assert.deepEqual(args, ['-I', '-B', 'scripts/localshelf.py']);
    assert.ok(options.timeout > 0 && options.timeout <= 5000);
    assert.ok(options.maxBuffer <= 1024);
    assert.equal(options.env.KINDLE_ACCESS_CODE, undefined);
    assert.equal(options.env.ZLIBRARY_USER_KEY, undefined);
    const proc = run(bin, ['-I', '-B', 'tests/localshelf-transport.py'], options, callback);
    proc.stdin.write(JSON.stringify(fixture) + '\n');
    return proc;
  });
  const check = async (page, expected, mode = 'ok') => {
    Object.assign(fixture, { page, mode });
    const before = child.mock.callCount();
    const result = await guestListing(book, new AbortController().signal);
    assert.deepEqual(result, expected, mode + ': ' + page.slice(0, 85));
    assert.equal(child.mock.callCount(), before + 1);
  };

  const wrong = [
    '<z-bookcard id="1" title="Atomic Habits Workbook" author="James Clear" extension="epub"></z-bookcard>',
    '<z-bookcard id="2" title="Atomic Habits" author="Someone Else" extension="epub"></z-bookcard>',
    '<z-bookcard id="3" title="Atomic Habits" author="James Clear" extension="pdf"></z-bookcard>',
    card('filesize="25000001"'),
    card('filename="Atomic_Habits_Preview.epub"'),
    card('language="Spanish"')
  ].join('');
  await check(wrong, { state: 'missing' });
  await check(card(), { state: 'matched' });
  await check(card('language="eng" href="https://z-lib.sk/book/42/abc9/atomic-habits.html"'),
    { state: 'matched', path: '/book/42/abc9/atomic-habits.html' });
  await check(card('', '<a href="/book/42/abc/">Details</a>'), { state: 'matched', path: '/book/42/abc/' });
  await check(card('', [
    '/dl/42', '/book/43/abc', 'https://evil.invalid/book/42/abc', '//z-lib.sk/book/42',
    '/book/42/abc/file.epub', '/book/42/abc/../dl', '/book/42/abc?secret=1',
    '/book/42/abc#link', '/book/42/abc%2Fother', '/book/42/abc/download'
  ].map(link => '<a href="' + link + '">Bad link</a>').join('')), { state: 'matched' });
  await check('<html>Checking your browser</html>', { state: 'verify' });
  await check('', { state: 'verify' }, 'verify');
  await check('', { state: 'verify' }, 'wall');
  await check('', { state: 'limit' }, 'search-quota');
  await check('<html>Please sign in</html>', { state: 'search' });
  await check('', { state: 'search' }, 'denied');
});
