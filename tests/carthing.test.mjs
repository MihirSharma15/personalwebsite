import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { submit, administer, snapshot, route } from '../src/lib/carthing/service.js';
import { blank, storage } from '../src/lib/carthing/storage.js';
import { prepare } from '../src/lib/carthing/image.js';
import { errorFor, MAX_BODY, MAX_FILE, count } from '../src/lib/carthing/schema.js';

const device = randomBytes(32).toString('hex'),
  owner = randomBytes(32).toString('hex');
const sha = (value) => createHash('sha256').update(value).digest('hex');
process.env.CARTHING_DEVICE_SHA256 = sha(device);
process.env.CARTHING_OWNER_SHA256 = sha(owner);
const url = 'https://example.invalid';
const photo = await sharp({ create: { width: 1600, height: 800, channels: 3, background: '#ef9231' } })
  .jpeg()
  .withMetadata({ orientation: 6 })
  .toBuffer();
function memory() {
  const state = blank(),
    files = new Map();
  return {
    state,
    files,
    async load() {
      return { value: state };
    },
    async update(f) {
      return f(state);
    },
    async fetch(id) {
      return files.get(id);
    },
    async stage(id, x) {
      files.set(id, x);
    },
    async clear(id) {
      files.delete(id);
    },
    async signal() {},
    async hint() {
      return null;
    },
  };
}
function send(key = randomUUID(), edits = {}, image = photo) {
  const body = new FormData();
  for (const [k, v] of Object.entries({
    name: '  Maya ',
    message: '<img onerror="test">',
    permission: 'true',
    ...edits,
  }))
    body.set(k, v);
  body.append('photo', new Blob([image]), 'input.jpg');
  return new Request(url, { method: 'POST', headers: { 'Idempotency-Key': key }, body });
}
const read = (token = device, headers = {}) =>
  new Request(url, { headers: { Authorization: 'Bearer ' + token, ...headers } });
const manage = (action, id, token = owner) =>
  new Request(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: JSON.stringify({ action, id }),
  });
test('Unicode graphemes and non-printing names', () => {
  assert.equal(count('👨‍👩‍👧‍👦'), 1);
  assert.ok(!errorFor('name', 'M'.repeat(32)));
  for (const bad of ['', '  ', '\u200b', '\x01name', 'A'.repeat(33)]) assert.ok(errorFor('name', bad));
  assert.ok(errorFor('message', '🤳'.repeat(121)));
});
test('retry a Blob precondition conflict with fresh metadata and state without losing newer writes', async (t) => {
  const oldToken = process.env.BLOB_READ_WRITE_TOKEN;
  process.env.BLOB_READ_WRITE_TOKEN = 'test_only_store_fixture';
  t.after(() => {
    if (oldToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = oldToken;
  });
  const events = [];
  let saved;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const headers = new Headers(init.headers);
    if (init.method === 'PUT') {
      const tag = headers.get('x-if-match');
      events.push('put ' + tag);
      if (tag !== '"current"')
        return Response.json({ error: { code: 'precondition_failed' } }, { status: 412 });
      saved = JSON.parse(init.body);
      return Response.json({ etag: '"next"' });
    }
    if (new URL(url).searchParams.has('url')) {
      events.push('metadata');
      return Response.json({ etag: '"current"' });
    }
    assert.equal(headers.get('accept-encoding'), 'identity');
    const newer = events.length > 0;
    events.push('body');
    return Response.json({ ...blank(), paused: newer }, { headers: { etag: 'W/"compressed"' } });
  });
  await storage.update((s) => {
    s.revoked = true;
    return { state: s };
  });
  assert.deepEqual(events, ['body', 'put W/"compressed"', 'metadata', 'body', 'put "current"']);
  assert.ok(saved.revoked && saved.paused);
});
test('EXIF rotation, metadata stripping, dimensions, invalid and oversized inputs', async () => {
  const output = await prepare(photo);
  const meta = await sharp(output).metadata();
  assert.deepEqual(
    [meta.width, meta.height, meta.format, meta.exif, meta.icc],
    [240, 480, 'jpeg', undefined, undefined],
  );
  assert.ok(output.length <= 163840);
  for (const bytes of [
    Buffer.from('<svg/>'),
    photo.subarray(0, 100),
    Buffer.from('GIF89a'),
    Buffer.alloc(MAX_FILE + 1),
  ])
    await assert.rejects(prepare(bytes));
  const huge = await sharp({ create: { width: 4001, height: 4000, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  await assert.rejects(prepare(huge), { status: 415 });
  const raw = Buffer.alloc(48);
  raw[0] = 255;
  const animated = await sharp(raw, { raw: { width: 2, height: 8, channels: 3, pageHeight: 4 } })
    .webp({ delay: [200, 200] })
    .toBuffer();
  await assert.rejects(prepare(animated), { status: 415 });
});
test('validation, body limits, rate limit, status and pause', async () => {
  const db = memory();
  await assert.rejects(submit(send(undefined, { permission: 'false' }), db), { status: 422 });
  await assert.rejects(submit(send(undefined, {}, Buffer.alloc(MAX_BODY)), db), { status: 413 });
  await assert.rejects(submit(send(undefined, { photo: 'duplicate' }), db), { status: 422 });
  await administer(manage('pause'), db);
  await assert.rejects(submit(send(), db), { code: 'paused' });
  await administer(manage('resume'), db);
  for (let n = 0; n < 5; n++) await submit(send(), db);
  await assert.rejects(submit(send(), db), { status: 429 });
});
test('a temporary failure on the fifth upload permits one identical retry without a sixth quota slot', async () => {
  const db = memory(), key = randomUUID();
  for (let n = 0; n < 4; n++) await submit(send(), db);
  const stage = db.stage;
  db.stage = async () => { throw new Error('temporary failure'); };
  await assert.rejects(submit(send(key), db), /temporary failure/);
  assert.equal(db.state.rates.length, 5);
  await assert.rejects(submit(send(key, { message: 'Changed' }), db), { status: 429 });
  db.stage = stage;
  const accepted = await submit(send(key), db);
  assert.equal(accepted.status, 201);
  assert.equal(db.state.rates.length, 5);
  assert.deepEqual((await submit(send(key), db)).receipt, accepted.receipt);
  assert.equal(db.state.requests.length, 5);
  await assert.rejects(submit(send(), db), { status: 429 });
});
test('a failed retry does not permit unlimited attempts with one key', async () => {
  const db = memory(), key = randomUUID();
  for (let n = 0; n < 4; n++) await submit(send(), db);
  db.stage = async () => { throw new Error('temporary failure'); };
  for (let n = 0; n < 2; n++) await assert.rejects(submit(send(key), db), /temporary failure/);
  await assert.rejects(submit(send(key), db), { status: 429 });
});
test('transient upload errors have a safe matching reference and stage without user data', async (t) => {
  const old = process.env.BLOB_READ_WRITE_TOKEN;
  process.env.BLOB_READ_WRITE_TOKEN = 'local-test-only';
  t.after(() => {
    if (old === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = old;
  });
  const log = t.mock.method(console, 'warn', () => {});
  t.mock.method(storage, 'update', async () => { throw new Error('private provider details'); });
  const res = await route(submit)(send());
  const info = await res.json();
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('retry-after'), '5');
  assert.match(info.reference, /^[0-9a-f]{8}$/);
  assert.deepEqual(info, { error: 'retry', reference: info.reference });
  assert.deepEqual(log.mock.calls[0].arguments, [
    'Photo upload failed', { reference: info.reference, step: 'reserve', status: 503, code: 'retry' },
  ]);
});
test('racing retries converge, newest only, no album, literal text, withdrawal and expiry', async () => {
  const db = memory(),
    key = randomUUID();
  const pair = await Promise.all([submit(send(key), db), submit(send(key), db)]);
  assert.deepEqual(pair.map((p) => p.status).sort(), [200, 201]);
  assert.deepEqual(pair[0].receipt, pair[1].receipt);
  assert.equal(db.files.size, 1);
  await assert.rejects(submit(send(key, { name: 'Other' }), db), { status: 409 });
  const first = await snapshot(read(), db);
  assert.equal(first.latestDrop.name, 'Maya');
  assert.equal(first.latestDrop.message, '<img onerror="test">');
  assert.ok(!('items' in first));
  assert.equal(first.latestDrop.sha256, sha(Buffer.from(first.latestDrop.photo, 'base64')));
  const next = await submit(send(), db);
  assert.equal(db.files.size, 1);
  assert.equal((await snapshot(read(), db)).latestDrop.id, next.receipt.id);
  assert.equal((await submit(send(key), db)).status, 200);
  await administer(manage('withdraw', next.receipt.id), db);
  assert.equal((await snapshot(read(), db)).latestDrop, null);
  await submit(send(), db);
  db.state.latest.expires = Date.now() - 5;
  assert.equal((await snapshot(read(), db)).latestDrop, null);
  assert.equal(db.files.size, 0);
});
test('roles and revocation', async () => {
  const db = memory();
  for (const wrong of [new Request(url), read(owner)])
    await assert.rejects(snapshot(wrong, db), { status: 401 });
  await assert.rejects(administer(manage('pause', null, device), db), { status: 401 });
  await administer(manage('revoke'), db);
  await assert.rejects(snapshot(read(), db), { status: 403 });
  await administer(manage('enable'), db);
  assert.equal((await snapshot(read(), db)).latestDrop, null);
});

test('high-entropy guest files get a smaller Bluetooth copy', async () => {
  const data = await sharp(randomBytes(800 * 480 * 3), { raw: {width: 800, height: 480, channels: 3} })
    .jpeg({quality:95}).toBuffer();
  const small = await prepare(data);
  assert.ok(small.length <= 160 * 1024);
  assert.ok(small.length < (await prepare(data, true)).length);
});

test('a day of playback for every new photo, with or without a note', async () => {
  const db = memory();
  const legacy = await submit(send(), db);
  const get = (query) => snapshot(new Request(url + query, { headers: read().headers }), db);
  const post = (key, message) => {
    const req = send(key, { message });
    req.headers.set('X-Frame-Playback', '24h');
    return submit(req, db);
  };
  const key = randomUUID();
  const [a, b] = await Promise.all([post(key, ''), post(randomUUID(), 'Hi!')]);
  assert.deepEqual((await post(key, '')).receipt, a.receipt);
  const list = await get('?queue=1');
  assert.equal(list.latestDrop.id, legacy.receipt.id);
  assert.deepEqual(
    list.queue.map((r) => r.seq),
    ['3', '4'],
  );
  assert.equal(list.queue[0].photo, undefined);
  for (const { receipt } of [a, b]) {
    const { latestDrop } = await get('?seq=' + receipt.seq);
    assert.equal(latestDrop.id, receipt.id);
    assert.equal(latestDrop.message, receipt === a.receipt ? '' : 'Hi!');
    assert.equal(sha(Buffer.from(latestDrop.photo, 'base64')), latestDrop.sha256);
  }
  await administer(manage('withdraw', b.receipt.id), db);
  await assert.rejects(get('?seq=' + b.receipt.seq), { status: 404 });
  assert.ok(!db.files.has(b.receipt.id));
  db.state.queue[0].expires = Date.now() - 1;
  await assert.rejects(get('?seq=' + a.receipt.seq), { status: 404 });
  assert.equal((await get('?queue=1')).queue.length, 1);
  await administer(manage('withdraw', a.receipt.id), db);
  assert.equal((await get('?queue=1')).queue.length, 0);
});
