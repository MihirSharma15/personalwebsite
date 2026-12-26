import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { MAX_LOCAL_EPUB_BYTES, validateLocalEpub } from '../src/lib/kindle/local-epub.js';
import { makeEpub } from './epub-fixture.js';

const book = { title: 'Blue Morning', author: 'Robin May' };

function compressedBook(change = () => {}) {
  const files = unzipSync(makeEpub());
  files.mimetype = [files.mimetype, { level: 0 }];
  files['META-INF/container.xml'] = strToU8(strFromU8(files['META-INF/container.xml'])
    .replace('book.opf', 'OPS/book.opf'));
  files['OPS/book.opf'] = strToU8(strFromU8(files['book.opf'])
    .replace('href="one.xhtml"', 'href="../one.xhtml"')
    .replace('</manifest>', '<item id="two" href="chapter%202.xhtml" media-type="application/xhtml+xml"/></manifest>')
    .replace('</spine>', '<itemref idref="two"/></spine>'));
  delete files['book.opf'];
  files['OPS/chapter 2.xhtml'] = strToU8('<html><body>' +
    Array.from({ length: 4000 }, (_, i) => '<p>Test paragraph ' + i + '</p>').join('') + '</body></html>');
  change(files);
  return zipSync(files);
}

test('accepts compressed chapters with relative paths and a valid file over the mail limit locally', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Local validation must not upload the book'));
  const bytes = compressedBook(files => { files['artwork.jpg'] = [new Uint8Array(4_100_000), { level: 0 }]; });
  assert.ok(bytes.length > 4_000_000);
  assert.equal(await validateLocalEpub(bytes, book), true);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(MAX_LOCAL_EPUB_BYTES, 25_000_000);
  assert.equal(await validateLocalEpub(new Uint8Array(MAX_LOCAL_EPUB_BYTES + 1), book), false);
});

test('matches the intended edition and creator, rejecting samples and unrelated works', async () => {
  const bytes = makeEpub({ title: 'Blue Morning: A Novel', author: 'May, Robin' });
  assert.equal(await validateLocalEpub(bytes, book), true);
  assert.equal(await validateLocalEpub(bytes, { ...book, author: 'R. May' }), true);
  assert.equal(await validateLocalEpub(bytes, { ...book, author: 'Robert May' }), false);
  assert.equal(await validateLocalEpub(bytes, { ...book, title: 'Blue Morning II' }), false);
  assert.equal(await validateLocalEpub(bytes, {}), false);
  for (const title of ['Blue Morning (Sample)', 'Blue Morning Preview', 'Blue Morning: Abridged']) {
    assert.equal(await validateLocalEpub(makeEpub({ title }), { ...book, title }), false);
  }
});

test('checks later chapters, including the declared content type, existence and integrity', async () => {
  for (const replacement of ['', '<html>missing body</html>', '<body>truncated', '<body> </body>']) {
    const bytes = compressedBook(files => { files['OPS/chapter 2.xhtml'] = strToU8(replacement); });
    assert.equal(await validateLocalEpub(bytes, book), false);
  }
  for (const change of [
    files => { delete files['OPS/chapter 2.xhtml']; },
    files => { files['OPS/book.opf'] = strToU8(strFromU8(files['OPS/book.opf']).replaceAll('application/xhtml+xml', 'image/jpeg')); },
    files => { files['OPS/book.opf'] = strToU8(strFromU8(files['OPS/book.opf']).replace('chapter%202.xhtml', 'https://example.org/chapter')); }
  ]) assert.equal(await validateLocalEpub(compressedBook(change), book), false);
  const damaged = makeEpub();
  damaged[damaged.indexOf('bluejay')] ^= 1;
  assert.equal(await validateLocalEpub(damaged, book), false);
});

test('rejects protected files, bad ZIPs, unsafe paths, and invalid XML', async () => {
  const encrypted = makeEpub();
  encrypted.writeUInt16LE(1, 6);
  encrypted.writeUInt16LE(1, encrypted.indexOf('PK\x01\x02') + 8);
  for (const bytes of [
    encrypted, null, strToU8('not a file'), makeEpub().subarray(0, -1),
    makeEpub({ extra: { mimetype: 'application/zip' } }),
    makeEpub({ extra: { 'META-INF/encryption.xml': '<encryption/>' } }),
    makeEpub({ extra: { 'META-INF/rights.xml': '<rights/>' } }),
    makeEpub({ extra: { '../../book.opf': '<package/>' } }),
    makeEpub({ extra: { 'META-INF/container.xml': '<container/>' } }),
    makeEpub({ extra: { 'book.opf': '<!DOCTYPE x><package/>' } }),
  ]) assert.equal(await validateLocalEpub(bytes, book), false);
});

test('rejects oversized expansion claims and understated compressed chapter sizes', async () => {
  const bytes = Buffer.from(compressedBook());
  const pos = bytes.lastIndexOf('OPS/chapter 2.xhtml') - 46;
  assert.equal(bytes.readUInt32LE(pos), 0x02014b50);
  const local = bytes.readUInt32LE(pos + 42);
  for (const size of [0xffffffff, 100]) {
    bytes.writeUInt32LE(size, local + 22);
    bytes.writeUInt32LE(size, pos + 24);
    assert.equal(await validateLocalEpub(bytes, book), false);
  }
});
