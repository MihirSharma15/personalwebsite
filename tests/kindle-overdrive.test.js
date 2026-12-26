import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookupKindleUrl } from '../src/lib/kindle/overdrive.js';

const ali = { title: 'The Love Hypothesis', author: 'Ali Hazelwood' };
const john = { title: 'The Fault in Our Stars', author: 'John Green' };
const row = {
  type: { id: 'ebook' }, title: ali.title, firstCreatorName: ali.author, id: '6022301',
  languages: [{ id: 'en' }],
  formats: [
    { id: 'ebook-kindle', identifiers: [{ type: 'ASIN', value: 'B08T6XN4FP' }] },
    { id: 'ebook-epub-adobe', identifiers: [{ type: 'ISBN', value: '9780593336830' }] }
  ]
};

function mockCatalog(t, rows) {
  return t.mock.method(global, 'fetch', async () => new Response(
    '<script>window.OverDrive.titleCollection = ' + JSON.stringify(rows) + ';\n</script>'
  ));
}

test('without an ISBN, choose a matching English edition and return only the Amazon URL', async t => {
  const fetch = mockCatalog(t, [
    { ...row, id: '10', languages: [{ id: 'fr' }] },
    { ...row, id: '11', formats: [{ id: 'ebook-overdrive' }] },
    row
  ]);
  const result = await lookupKindleUrl(ali);
  assert.equal(result, 'https://www.amazon.com/dp/B08T6XN4FP');
  assert.equal(fetch.mock.calls[0].arguments[0].searchParams.get('query'), 'The Love Hypothesis Ali Hazelwood');
});

test('matching ISBN cannot override the wrong author, a different title or an audiobook', async t => {
  mockCatalog(t, [
    { ...row, firstCreatorName: 'Laura Steven' },
    { ...row, title: 'The Love Hypothesis Companion' },
    { ...row, type: { id: 'audiobook' } }
  ]);
  assert.equal(await lookupKindleUrl({ ...ali, isbn: '9780593336830' }), null);
});

test('when known, the exact ISBN takes precedence among matching editions', async t => {
  mockCatalog(t, [row, {
    ...row, id: '12', formats: [{ id: 'ebook-epub-open', identifiers: [{ type: 'ISBN', value: '9780000000002' }] }]
  }]);
  assert.equal(await lookupKindleUrl({ ...ali, isbn: '9780000000002' }), null);
});

test('keep Kindle availability separate from the existence of a usable ASIN', async t => {
  mockCatalog(t, [{
    ...row, title: john.title, firstCreatorName: john.author, id: '663101',
    formats: [{ id: 'ebook-kindle', identifiers: [{ type: 'ASIN', value: 'not/an/asin' }] }]
  }]);
  assert.equal(await lookupKindleUrl({ author: john.author, title: 'The Fault In Our Stars' }), null);
});

test('unexpected markup, slow requests and invalid input do not break book details', async t => {
  const fetch = t.mock.method(global, 'fetch', async () => new Response('<script>other()</script>'));
  assert.equal(await lookupKindleUrl({ title: '   ', author: 'A Writer' }), null);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(await lookupKindleUrl(john), null);
  fetch.mock.mockImplementation(async () => { throw new Error('timeout'); });
  assert.equal(await lookupKindleUrl(john), null);
});
