import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findUnglue } from '../src/lib/kindle/unglue.js';
import { makeEpub } from './epub-fixture.js';

const book = { title: 'Blue Morning', author: 'Robin May', isbn: '9781458146359' };
const widget = '<a href="/work/123/download/" class="hijax">Read it Now</a>';
const list = '<a href="/download_ebook/456/">epub  at Unglue.it</a>';
const file = 'https://files.unglue.it/ebf/0123456789abcdef0123456789abcdef.epub';
const html = body => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

function provider(t, content = makeEpub()) {
  return t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/api/widget/' + book.isbn + '/')) return html(widget);
    if (url.endsWith('/work/123/download/')) return html(list);
    if (url.endsWith('/download_ebook/456/')) return Response.redirect(file);
    if (url === file) return new Response(content);
    return new Response(null, { status: 404 });
  });
}

test('returns the validated, matching first-party EPUB with a shared request deadline', async t => {
  const bytes = makeEpub();
  const server = provider(t, bytes);
  assert.deepEqual(await findUnglue(book), { bytes, source: 'Unglue.it' });
  const calls = server.mock.calls.map(call => call.arguments);
  assert.deepEqual(calls.map(([url]) => url), [
    'https://unglue.it/api/widget/9781458146359/',
    'https://unglue.it/work/123/download/',
    'https://unglue.it/download_ebook/456/',
    file
  ]);
  assert.deepEqual(calls.map(([, options]) => options.redirect), ['error', 'error', 'manual', 'error']);
  for (const [, options] of calls) {
    assert.equal(options.signal, calls[0][1].signal);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'omit');
  }
});

test('missing, malformed and invalid ISBNs and missing names do not trigger a lookup', async t => {
  const server = provider(t);
  for (const isbn of [null, undefined, '', 9781458146359, '../123', '9781458146351', '1234567890128']) {
    assert.equal(await findUnglue({ ...book, isbn }), null);
  }
  assert.equal(await findUnglue({ ...book, title: ' ' }), null);
  assert.equal(await findUnglue({ ...book, author: undefined }), null);
  assert.equal(server.mock.callCount(), 0);
});

test('rejects missing downloads, malformed IDs, oversized pages and third-party redirects', async t => {
  const server = provider(t);
  for (const [first, second, location, count] of [
    ['No campaign yet', list, file, 1],
    [widget.replace('123', '../456'), list, file, 1],
    ['x'.repeat(128001) + widget, list, file, 1],
    [widget, list.replace('456', '12/34'), file, 2],
    [widget, list.replace('Unglue.it', 'Other'), file, 2],
    [widget, list.replace('epub', 'pdf'), file, 2],
    [widget, list, file.replace('https:', 'http:'), 3],
    [widget, list, file.replace('.it/', '.it.example.org/'), 3],
    [widget, list, file + '?redirect=elsewhere', 3]
  ]) {
    server.mock.resetCalls();
    server.mock.mockImplementation(async url => {
      if (url.includes('/api/widget/')) return html(first);
      if (url.includes('/work/')) return html(second);
      return Response.redirect(location);
    });
    assert.equal(await findUnglue(book), null);
    assert.equal(server.mock.callCount(), count);
  }
});

test('rejects nonmatching title or creator and falls through on service failures', async t => {
  const server = provider(t);
  assert.equal(await findUnglue({ ...book, title: 'Another Book' }), null);
  assert.equal(await findUnglue({ ...book, author: 'Another Author' }), null);
  server.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  assert.equal(await findUnglue(book), null);
  server.mock.mockImplementation(async () => { throw new DOMException('Timed out', 'TimeoutError'); });
  assert.equal(await findUnglue(book), null);
});

const results = '<p><a href="/work/321/">Blue Morning</a></p><p>Robin May</p><a href="/work/321/download/">Read it Now</a>';
const archive = 'https://archive.org/download/BlueMorning/Blue%20Morning.epub';
const listing = '<a href="/download_ebook/678/"> <img src="/license.png" alt="CC BY-NC-SA" /></a>' +
  '<a href="/download_ebook/678/">epub  at Internet Archive</a>';

function publicEdition(t, search = results, files = listing, link = archive) {
  return t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/api/widget/')) return html('No match for that ISBN.');
    if (url.endsWith('/search/?q=Blue%20Morning')) return html(search);
    if (url.endsWith('/work/321/download/')) return html(files);
    if (url.endsWith('/download_ebook/678/')) return Response.redirect(link);
    if (url === archive) return new Response(makeEpub());
    return new Response(null, { status: 404 });
  });
}

test('matches independently released editions with a missing ISBN or a different print ISBN', async t => {
  const server = publicEdition(t);
  for (const isbn of [undefined, book.isbn]) {
    server.mock.resetCalls();
    const result = await findUnglue({ ...book, isbn }, { byTitle: true });
    assert.equal(result.source, 'Internet Archive');
    assert.ok(result.bytes.length);
    assert.equal(server.mock.callCount(), isbn ? 5 : 4);
    const calls = server.mock.calls.map(c => c.arguments);
    assert.ok(calls.every(([, o]) => o.signal === calls[0][1].signal && o.cache === 'no-store'));
    assert.equal(calls.at(-1)[0], archive);
  }
});

test('a stalled ISBN check cannot starve the title search or outlive a successful result', async t => {
  let cancel;
  const widget = new Promise((_, reject) => { cancel = reject; });
  let aborted = false;
  const provider = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/api/widget/')) {
      options.signal.addEventListener('abort', () => {
        aborted = true;
        cancel(options.signal.reason);
      });
      return widget;
    }
    if (url.includes('/search/')) return html(results);
    if (url.endsWith('/work/321/download/')) return html(list);
    if (url.includes('/download_ebook/')) return Response.redirect(file);
    assert.equal(url, file);
    return new Response(makeEpub());
  });
  const pending = findUnglue(book, { byTitle: true, onUnavailable: () => assert.fail('Found a copy') });
  assert.equal(provider.mock.callCount(), 2);
  assert.equal((await pending).source, 'Unglue.it');
  assert.equal(aborted, true);
});

test('matching ISBN and title results share a single file request', async t => {
  const server = t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/api/widget/')) return html(widget);
    if (url.includes('/search/')) return html(results.replaceAll('321', '123'));
    if (url.endsWith('/work/123/download/')) return html(list);
    if (url.includes('/download_ebook/')) return Response.redirect(file);
    if (url === file) return new Response(makeEpub());
    throw new Error('Unexpected request');
  });
  assert.equal((await findUnglue(book, { byTitle: true })).source, 'Unglue.it');
  const calls = server.mock.calls.map(c => c.arguments[0]);
  assert.equal(calls.filter(url => url.includes('/work/123/download/')).length, 1);
  assert.equal(calls.filter(url => url === file).length, 1);
});

test('an empty title search cannot hide an ISBN outage', async t => {
  const onUnavailable = t.mock.fn();
  t.mock.method(globalThis, 'fetch', async url => url.includes('/api/widget/')
    ? new Response(null, { status: 503 }) : html('No matches'));
  assert.equal(await findUnglue(book, { byTitle: true, onUnavailable }), null);
  assert.equal(onUnavailable.mock.callCount(), 1);
});

test('search requires the exact title, author and download ID', async t => {
  for (const page of [
    results.replace('Blue Morning', 'Blue Morning Sample'), results.replace('Robin May', 'Robin Moore'),
    results.replace('321/download', '789/download')
  ]) {
    const mock = publicEdition(t, page);
    assert.equal(await findUnglue({ ...book, isbn: null }, { byTitle: true }), null);
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.restore();
  }
});

test('a different file’s license and unofficial or substitute URLs are rejected', async t => {
  for (const [files, link, count] of [
    [listing.replace('678', '111'), archive, 2],
    [listing.replace('CC BY-NC-SA', 'Library loan'), archive, 2],
    [listing, archive.replace('archive.org/', 'archive.org.example.net/'), 3],
    [listing, archive.replace('https:', 'http:'), 3],
    [listing, archive.replace('BlueMorning/', '../'), 3],
    [listing, archive + '?extra=yes', 3]
  ]) {
    const mock = publicEdition(t, results, files, link);
    assert.equal(await findUnglue({ ...book, isbn: null }, { byTitle: true }), null);
    assert.equal(mock.mock.callCount(), count);
    mock.mock.restore();
  }
});
