import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { inspectLocalEpub, inspectStandaloneEpub, MAX_LOCAL_EPUB_BYTES } from '../src/lib/kindle/local-epub.js';
import { makeEpub } from './epub-fixture.js';

function withPackage(edit) {
  const opf = strFromU8(unzipSync(makeEpub())['book.opf']);
  return makeEpub({ extra: { 'book.opf': edit(opf) } });
}

function withBody(body) {
  return makeEpub({ extra: { 'one.xhtml': '<html><body>' + body + '</body></html>' } });
}

test('standalone inspection returns general evidence and plain metadata without external lookups', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const book = { title: 'Evening & Morning', author: 'Robin May' };
  const bytes = makeEpub(book);
  const general = await inspectStandaloneEpub(bytes);
  assert.deepEqual(general, { ...await inspectLocalEpub(bytes, book), ...book });
  assert.equal(general.level, 'uncertain');
  assert.ok(general.words > 0);
  assert.equal((await inspectLocalEpub(bytes, { ...book, author: 'Other Writer' })).reason, 'identity');
  assert.equal(fetch.mock.callCount(), 0);
});

test('standalone inspection allows missing display metadata and respects title refinements', async () => {
  const anonymous = withPackage(xml => xml.replace(/<dc:title>.*<\/dc:creator>/, ''));
  const result = await inspectStandaloneEpub(anonymous);
  assert.equal(result.level, 'uncertain');
  assert.equal(result.title, undefined);
  assert.equal(result.author, undefined);
  assert.equal((await inspectLocalEpub(anonymous, null)).level, 'invalid');

  const refined = withPackage(xml => xml.replace(/<dc:title>.*<\/dc:title>/,
    '<dc:title id="sub">A Journal</dc:title><dc:title id="main">Blue Morning</dc:title>' +
    '<meta refines="#main" property="title-type">main</meta>' +
    '<meta refines="#sub" property="title-type">subtitle</meta>'));
  const { title, mainTitle } = await inspectStandaloneEpub(refined);
  assert.equal(title, 'Blue Morning: A Journal');
  assert.equal(mainTitle, 'Blue Morning');
});

test('the author field uses credited writers and excludes other contributors', async () => {
  const credited = withPackage(xml => xml.replace(/<dc:creator>.*<\/dc:creator>/,
    '<dc:creator id="translator">Sky Reed</dc:creator>' +
    '<dc:creator id="writer">Robin May</dc:creator>' +
    '<dc:creator opf:role="ill">Lee Wood</dc:creator>' +
    '<dc:creator opf:role="aut">Wren Park</dc:creator>' +
    '<meta refines="#writer" property="role">aut</meta>' +
    '<meta refines="#translator" property="role">trl</meta>'));
  assert.equal((await inspectStandaloneEpub(credited)).author, 'Robin May, Wren Park');
});

for (const book of [
  { title: 'Atomic Habits', author: 'James Clear' },
  { title: 'The Anthropocene Reviewed', author: 'John Green' }
]) {
  test('only standalone mode skips the coverage check for ' + book.title, async () => {
    const bytes = makeEpub(book);
    const report = await inspectStandaloneEpub(bytes);
    assert.equal(report.title, book.title);
    assert.equal(report.level, 'uncertain');
    assert.equal(report.reason, 'limited');
    for (const catalogBook of [book, null]) {
      const matched = await inspectLocalEpub(bytes, catalogBook);
      assert.equal(matched.level, 'incomplete');
      assert.equal(matched.reason, 'coverage');
    }
  });
}

test('general sample, chapter and empty-shell checks still apply', async () => {
  for (const [bytes, reason] of [
    [makeEpub({ title: 'Blue Morning (Preview)' }), 'sample'],
    [withBody('<p>End of sample.</p>'), 'sample'],
    [withBody('<h1>Chapter 1</h1><h1>Chapter 2</h1><h1>Chapter 4</h1>'), 'chapterGap'],
    [withBody('<p/><div>&nbsp;</div>'), 'missingFile'],
    [withBody('<p hidden>invisible</p><nav>Contents</nav>'), 'missingFile']
  ]) {
    const report = await inspectStandaloneEpub(bytes);
    assert.equal(report.level, 'incomplete');
    assert.equal(report.reason, reason);
  }
});

test('short and illustrated books need no minimum number of words', async () => {
  for (const markup of ['<p>Listen.</p>', '<svg><path d="M0 0 L10 5"/></svg>']) {
    assert.equal((await inspectStandaloneEpub(withBody(markup))).level, 'uncertain');
  }
});

test('standalone mode retains protection, size, integrity and cancellation checks', async () => {
  const damaged = makeEpub({ extra: { 'art.svg': '<svg><text>Illustration</text></svg>' } });
  damaged[damaged.indexOf('Illustration')] ^= 1;
  for (const bytes of [
    damaged, makeEpub().subarray(0, -1), new Uint8Array(MAX_LOCAL_EPUB_BYTES + 1),
    makeEpub({ extra: { 'META-INF/encryption.xml': '<encryption/>' } })
  ]) assert.equal((await inspectStandaloneEpub(bytes)).level, 'invalid');
  await assert.rejects(inspectStandaloneEpub(makeEpub(), AbortSignal.abort()), { name: 'AbortError' });
});
