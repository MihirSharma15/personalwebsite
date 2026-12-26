import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { validateEpub } from '../src/lib/kindle/epub.js';
import { validateLocalEpub } from '../src/lib/kindle/local-epub.js';
import { matchesEditionTitle } from '../src/lib/kindle/metadata.js';
import { makeEpub } from './epub-fixture.js';

const main = 'The Lantern Orchard';
const subtitle = 'Notes from a Winter Garden';
const full = main + ': ' + subtitle;
const author = 'Robin May';
const other = main + ': Tales of the Southern Coast';

test('title boundaries preserve hyphens, times, series numbers and conflicting subtitles', () => {
  for (const name of [main + ' – ' + subtitle, main + ' - ' + subtitle, main + ' (' + subtitle + ')',
    main + '：' + subtitle, main + '—' + subtitle]) {
    assert.equal(matchesEditionTitle(name, main), true);
    assert.equal(matchesEditionTitle(main, name), true);
  }
  assert.equal(matchesEditionTitle('Day-Break', 'Day'), false);
  assert.equal(matchesEditionTitle('Midnight 12:30', 'Midnight 12'), false);
  assert.equal(matchesEditionTitle('Midnight 12:30: A Cold Night', 'Midnight 12:30'), true);
  assert.equal(matchesEditionTitle(main + ': A Novel', other), false);
  assert.equal(matchesEditionTitle(main + ': Series #2', main), false);
  assert.equal(matchesEditionTitle('Atomic Habits: Tiny Changes, Remarkable Results',
    'Atomic Habits: A Different Book'), false);
});

// EPUB 3 identifies each title by refines, independently of element order.
function typedTitles({ reverse = false, second = subtitle } = {}) {
  const original = strFromU8(unzipSync(makeEpub())['book.opf']);
  const parts = [
    '<dc:title id="part-a">' + main + '</dc:title>',
    '<dc:title id="part-b">' + second + '</dc:title>'
  ];
  if (reverse) parts.reverse();
  const titles = parts.join('') +
    '<meta refines="#part-b" property="title-type">subtitle</meta>' +
    '<meta refines="#part-a" property="title-type">main</meta>';
  const opf = original.replace(/<dc:title>.*?<\/dc:title>/, titles);
  return makeEpub({ extra: { 'book.opf': opf } });
}

for (const [platform, validate] of [['browser', validateLocalEpub], ['server', validateEpub]]) {
  const check = (bytes, title, creator = author) => validate(bytes, { title, author: creator });

  for (const separator of [': ', ' — ']) {
    const long = main + separator + subtitle;
    test(platform + ' accepts short and full titles in both directions for ' + long, async () => {
      assert.equal(await check(makeEpub({ title: long }), main), true);
      assert.equal(await check(makeEpub({ title: main }), long), true);
    });
  }

  for (const reverse of [false, true]) {
    test(platform + ' resolves EPUB 3 titles with ' + (reverse ? 'subtitle' : 'main title') + ' first', async () => {
      const bytes = typedTitles({ reverse });
      assert.equal(await check(bytes, main), true);
      assert.equal(await check(bytes, full), true);
      assert.equal(await check(bytes, other), false);
      assert.equal(await check(bytes, subtitle), false);
    });
  }

  test(platform + ' rejects competing subtitles, a different work, and a different author', async () => {
    const bytes = makeEpub({ title: full });
    assert.equal(await check(bytes, other), false);
    assert.equal(await check(bytes, 'The Amber Orchard: ' + subtitle), false);
    assert.equal(await check(bytes, main, 'Robert May'), false);
    assert.equal(await check(typedTitles(), main, 'Robert May'), false);
  });

  test(platform + ' keeps numbered volumes and companion works distinct from the original', async () => {
    const original = makeEpub({ title: main });
    for (const label of ['Volume 2', 'Book III', 'A Workbook', 'A Summary']) {
      const related = main + ': ' + label;
      assert.equal(await check(makeEpub({ title: related }), main), false, related);
      assert.equal(await check(original, related), false, related);
      assert.equal(await check(typedTitles({ second: label }), main), false, label);
    }
    assert.equal(await check(makeEpub({ title: main + ': Volume 1' }), main + ': Volume 2'), false);
  });
}
