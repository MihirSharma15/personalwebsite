import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverageCheck } from '../src/lib/kindle/coverage.js';
import { validateEpub } from '../src/lib/kindle/epub.js';
import { validateLocalEpub } from '../src/lib/kindle/local-epub.js';
import { atomicFixture, makeEpub } from './epub-fixture.js';

const book = { title: 'Atomic Habits', author: 'James Clear' };
const fullTitle = 'Atomic Habits: An Easy & Proven Way to Build Good Habits & Break Bad Ones';
const first = 'How Your Habits Shape Your Identity';
const middle = 'How to Find and Fix the Causes of Your Bad Habits';
const last = 'The Secret to Results That Last';
const paragraph = '<p>Generated data for checking order.</p>';
const filler = paragraph.repeat(4100);
const html = body => '<html><body>' + body + '</body></html>';

async function checkBoth(bytes, expected) {
  assert.equal(await validateEpub(bytes, book), expected);
  assert.equal(await validateLocalEpub(bytes, book), expected);
}

test('Atomic Habits screening recognizes a full subtitle and checks the credited author', async () => {
  await checkBoth(atomicFixture({ title: fullTitle }), true);
  await checkBoth(atomicFixture({ author: 'Different Writer' }), false);
  assert.equal(coverageCheck('The Atomic Habits Workbook'), null);
});

test('spine entries contribute to Atomic Habits coverage in reading order', () => {
  const check = coverageCheck('Atomic Habits: Tiny Changes, Remarkable Results');
  for (const heading of [first, middle, last]) {
    check.add(html('<h1>' + heading + '</h1>' + filler));
  }
  assert.equal(check.passes(), true);
});

test('Atomic Habits excerpts, contents pages and missing or out-of-order sections fail on device and server', async () => {
  await checkBoth(makeEpub(book), false);
  for (const body of [
    [first, middle, last].join(' ') + filler + filler,
    '<nav>' + first + filler + middle + filler + last + filler + '</nav>' + filler + filler,
    first + filler + middle + filler,
    first + filler + last + filler + middle + filler,
    first + filler + middle + filler + last,
    [first, middle, last].map(label => label + paragraph.repeat(1200)).join('')
  ]) {
    await checkBoth(atomicFixture({ title: fullTitle, extra: { 'one.xhtml': html(body) } }), false);
  }
});
