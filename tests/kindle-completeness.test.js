import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync, zipSync } from 'fflate';
import { validateEpub } from '../src/lib/kindle/epub.js';
import { inspectLocalEpub } from '../src/lib/kindle/local-epub.js';
import { makeEpub } from './epub-fixture.js';

const book = { title: 'The Observatory Log', author: 'Lin Fenn' };
const xhtml = (title, body) => `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>${title}</title></head><body>${body}</body></html>`;

// Original text generated entirely in memory. Page numbering stays continuous
// even when a chapter is omitted, so the two signals can be tested separately.
function page(number, ncx) {
  const marker = ncx ? '' :
    `<span epub:type="pagebreak" role="doc-pagebreak" id="page-${number}" aria-label="${number}" title="${number}"/>`;
  return marker + Array.from({ length: 16 }, (_, row) => {
    const station = (number - 1) * 16 + row + 1;
    return `<p>An hour before dusk, Nia carried the brass lantern up the path by the observatory.
      The entry for station ${station} described a bright arc above the ridge. She recorded an angle
      of ${station % 90} degrees and went inside to compare the observations.</p>`;
  }).join('');
}

function chapterBook({ chapters = [1, 2, 3, 4, 5], brokenLink = false, sample = false, ncx = false, edit } = {}) {
  const extra = {};
  let pageNumber = 0;
  const sections = chapters.map(number => {
    const id = 'ch' + number;
    const href = 'text/' + id + '.xhtml';
    const label = 'Chapter ' + number;
    const pages = Array.from({ length: 5 }, () => page(++pageNumber, ncx)).join('');
    const end = sample && number === chapters.at(-1) ? '<p>End of sample.</p>' : '';
    extra[href] = xhtml(label, `<h1 id="${id}">${label}</h1>${pages}${end}`);
    return { id, href, label };
  });
  sections.push({ id: 'thanks', href: 'one.xhtml', label: 'Acknowledgements' });
  extra['one.xhtml'] = xhtml('Acknowledgements',
    '<h1 id="thanks">Acknowledgements</h1><p>Thank you to the keepers of the old observatory.</p>');

  // A bad link only changes navigation. Every spine entry remains readable.
  const links = sections.map(({ id, href, label }, i) => {
    const target = brokenLink && id === 'ch3' ? 'text/missing.xhtml#ch3' : href + '#' + id;
    return ncx
      ? `<navPoint id="p${i}" playOrder="${i + 1}"><navLabel><text>${label}</text></navLabel><content src="${target}"/></navPoint>`
      : `<li><a href="${target}">${label}</a></li>`;
  }).join('');
  if (ncx) {
    extra['toc.ncx'] = `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
      <head><meta name="dtb:uid" content="urn:fixture:log"/></head>
      <docTitle><text>${book.title}</text></docTitle><navMap>${links}</navMap></ncx>`;
  } else {
    extra['toc.xhtml'] = xhtml('Contents', `<nav epub:type="toc"><ol>${links}</ol></nav>`);
  }
  const navigation = ncx
    ? '<item id="toc" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
    : '<item id="toc" href="toc.xhtml" media-type="application/xhtml+xml" properties="nav"/>';
  const items = sections.map(({ id, href }) =>
    `<item id="${id}" href="${href}" media-type="application/xhtml+xml"/>`).join('');
  const spine = sections.map(({ id }) => `<itemref idref="${id}"/>`).join('');
  extra['book.opf'] = `<package xmlns="http://www.idpf.org/2007/opf" version="${ncx ? '2.0' : '3.0'}" unique-identifier="uid">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:identifier id="uid">urn:fixture:log</dc:identifier><dc:language>en</dc:language>
      <dc:title>${book.title}</dc:title><dc:creator>${book.author}</dc:creator>
      ${ncx ? '' : '<meta property="dcterms:modified">2025-01-01T00:00:00Z</meta>'}
    </metadata>
    <manifest>${navigation}${items}</manifest>
    <spine${ncx ? ' toc="toc"' : ''}>${spine}</spine>
  </package>`;
  edit?.(extra);
  return makeEpub({ ...book, extra });
}

test('substantial numbered chapters, matching navigation, pages and back matter support likely completeness', async () => {
  const result = await inspectLocalEpub(chapterBook(), book);
  assert.equal(result.level, 'likely');
});

test('a readable short story alone leaves completeness uncertain', async () => {
  const story = xhtml(book.title, `
    <nav epub:type="toc"><ol><li><a href="#story">${book.title}</a></li></ol></nav>
    <h1 id="story">${book.title}</h1>
    <p>Nia opened the old logbook to the night of her birth. The telescope had been packed away
    for repairs. In the margin her father had drawn a small bright star.</p>
    <p>That evening she returned with a pencil and drew another star beside it for her son.</p>`);
  const result = await inspectLocalEpub(makeEpub({ ...book, extra: { 'one.xhtml': story } }), book);
  assert.equal(result.level, 'uncertain');
});

test('a gap in numbered chapters is detected even when the contents match the spine', async () => {
  const result = await inspectLocalEpub(chapterBook({ chapters: [1, 2, 4, 5] }), book);
  assert.equal(result.level, 'incomplete');
});

test('an intact EPUB 2 NCX is readable without EPUB 3 page markers', async () => {
  const result = await inspectLocalEpub(chapterBook({ ncx: true }), book);
  assert.ok(['likely', 'uncertain'].includes(result.level));
});

for (const ncx of [false, true]) {
  test(`a missing chapter target in the ${ncx ? 'EPUB 2 NCX' : 'EPUB 3 navigation'} signals incomplete content`, async () => {
    const result = await inspectLocalEpub(chapterBook({ ncx, brokenLink: true }), book);
    assert.equal(result.level, 'incomplete');
  });
}

test('an explicit sample ending overrides otherwise strong evidence', async () => {
  const result = await inspectLocalEpub(chapterBook({ sample: true }), book);
  assert.equal(result.level, 'incomplete');
});

for (const [issue, file, pattern, replacement] of [
  ['a gap in printed pages', 'text/ch3.xhtml', /<span [^>]*id="page-12"[^>]*\/>/, ''],
  ['the final chapter ending mid-sentence', 'text/ch5.xhtml', 'compare the observations.</p></body>', 'compare the</p></body>'],
  ['a short trailing fragment', 'text/ch5.xhtml', '</body>', '<p>They looked up and saw the</p></body>'],
  ['a broken contents anchor', 'toc.xhtml', 'ch3.xhtml#ch3', 'ch3.xhtml#missing']
]) {
  test(`${issue} makes completeness uncertain`, async () => {
    const bytes = chapterBook({ edit(files) { files[file] = files[file].replace(pattern, replacement); } });
    const result = await inspectLocalEpub(bytes, book);
    assert.equal(result.level, 'uncertain');
  });
}

test('a corrupted binary asset outside the spine invalidates a readable book', async () => {
  const files = unzipSync(chapterBook({ edit(files) {
    files['book.opf'] = files['book.opf'].replace('</manifest>',
      '<item id="star" href="star.gif" media-type="image/gif"/></manifest>');
  } }));
  files['star.gif'] = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
  const bytes = Buffer.from(zipSync(files, { level: 0 }));
  assert.equal((await inspectLocalEpub(bytes, book)).level, 'likely');
  const offset = bytes.indexOf(files['star.gif']);
  assert.ok(offset >= 0);
  bytes[offset + 13] ^= 1;
  assert.equal((await inspectLocalEpub(bytes, book)).level, 'invalid');
});

test('server attachment validation rejects missing navigation targets and samples', async () => {
  assert.equal(await validateEpub(chapterBook()), true);
  assert.equal(await validateEpub(chapterBook({ brokenLink: true })), false);
  assert.equal(await validateEpub(chapterBook({ sample: true })), false);
});

test('a corrupt chapter cannot be mistaken for a readable book', async () => {
  const bytes = chapterBook();
  const offset = bytes.indexOf('brass lantern');
  assert.ok(offset >= 0);
  bytes[offset] ^= 1;
  const result = await inspectLocalEpub(bytes, book);
  assert.ok(['invalid', 'incomplete'].includes(result.level));
});

test('an unnumbered heading between numbered chapters makes a gap ambiguous', async () => {
  const bytes = chapterBook({ chapters: [1, 2, 4, 5], edit(files) {
    files['text/ch2.xhtml'] = files['text/ch2.xhtml'].replace('</body>', '<h1>Chapter the Third</h1>' + page(10) + '</body>');
  } });
  const result = await inspectLocalEpub(bytes, book);
  assert.equal(result.level, 'uncertain');
  assert.equal(result.reason, 'chapters');
});

test('a mismatched author invalidates even a complete-looking EPUB', async () => {
  const result = await inspectLocalEpub(chapterBook(), { ...book, author: 'Sam Reed' });
  assert.equal(result.level, 'invalid');
});
