import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canShareEpub, epubFile, shareEpub } from '../src/lib/kindle/sharing.js';
import { kindleTitle } from '../src/lib/kindle/metadata.js';
import { makeEpub } from './epub-fixture.js';

test('Kindle labels omit file extensions and long subtitles without dropping book numbers', () => {
  const title = 'Everything Is Tuberculosis';
  const subtitle = 'The History and Persistence of Our Deadliest Infection';
  for (const separator of [': ', ' — ', ' - ']) {
    assert.equal(kindleTitle(title + separator + subtitle + '.epub'), title);
  }
  assert.equal(kindleTitle('  A &amp; B.EPUB.epub  '), 'A & B');
  assert.equal(kindleTitle('.epub'), 'Your EPUB');
  assert.equal(kindleTitle('2001: A Space Odyssey'), '2001: A Space Odyssey');
  assert.equal(kindleTitle('The 12:30 Train: A Very Long Subtitle About Railways'), 'The 12:30 Train');
  const volume = 'The Chronicles of the Lantern Orchard: Volume III';
  assert.equal(kindleTitle(volume), volume);
});

test('sharing preserves the checked EPUB bytes with a phone-friendly filename', async () => {
  const bytes = makeEpub();
  const file = epubFile(bytes, 'A / B: ' + '📚'.repeat(100));
  assert.equal(file.type, 'application/epub+zip');
  assert.match(file.name, /^A - B- 📚+\.epub$/u);
  assert.ok(Buffer.byteLength(file.name) <= 255);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
  assert.equal(epubFile(new Blob([bytes]), 'Blue Morning').name, 'Blue Morning.epub');
  assert.equal(epubFile(bytes, 'Blue Morning.EPUB.epub').name, 'Blue Morning.epub');
});

test('sharing checks support first and distinguishes cancellation from an unavailable share menu', async t => {
  const title = 'Blue Morning';
  const file = epubFile(makeEpub(), title);
  const calls = [];
  const browser = {
    canShare: ({ files }) => files.length === 1 && files[0] === file,
    share: data => calls.push(data)
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: browser, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  assert.equal(canShareEpub(file), true);
  assert.deepEqual(calls, []);
  const result = shareEpub(file, title);
  assert.deepEqual(calls, [{ files: [file], title }]);
  assert.equal(await result, 'shared');
  for (const apple of [{ vendor: 'Apple Computer, Inc.' }, { userAgent: 'Mozilla/5.0 (iPhone)' }]) {
    browser.vendor = apple.vendor;
    browser.userAgent = apple.userAgent;
    assert.equal(await shareEpub(file, title), 'shared');
    assert.deepEqual(calls.at(-1), { files: [file] });
  }
  browser.share = async () => { throw new DOMException('Cancelled', 'AbortError'); };
  assert.equal(await shareEpub(file, title), 'closed');
  browser.share = () => { throw new TypeError(); };
  assert.equal(await shareEpub(file, title), 'unavailable');
  browser.canShare = () => { throw new TypeError(); };
  assert.equal(canShareEpub(file), false);
  delete browser.share;
  assert.equal(canShareEpub(file), false);
});
