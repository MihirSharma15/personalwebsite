import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Failure, MAX_BODY, MAX_FILE, errorFor, normalize, uuid } from './schema.js';
import { prepare } from './image.js';
import { storage } from './storage.js';
const DAY = 86400000;
const hash = (data) => createHash('sha256').update(data).digest('hex');
export function auth(request, role) {
  const expected = role === 'owner' ? process.env.CARTHING_OWNER_SHA256 : process.env.CARTHING_DEVICE_SHA256;
  const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization'))?.[1];
  if (
    !token ||
    !expected ||
    !/^[a-f0-9]{64}$/.test(expected) ||
    !timingSafeEqual(Buffer.from(hash(token)), Buffer.from(expected))
  )
    throw new Failure(401, 'unauthorized');
}
async function limited(req, max) {
  if (Number(req.headers.get('content-length')) > max) throw new Failure(413, 'too_large');
  if (!req.body) throw new Failure(422, 'empty_body');
  const parts = [];
  let size = 0;
  for await (const part of req.body) {
    size += part.length;
    if (size > max) throw new Failure(413, 'too_large');
    parts.push(part);
  }
  return Buffer.concat(parts);
}
function bump(s) {
  s.revision = String(BigInt(s.revision) + 1n);
  return s.revision;
}
function clean(s, now) {
  s.rates = s.rates.filter((entry) => entry.at > now - DAY);
  s.requests = s.requests.filter((entry) => entry.at > now - DAY);
  // After the download window, keep just the receipt reference for one
  // more day. A late delivery must still be removable from an offline frame.
  s.queue = (s.queue || []).filter((entry) => entry.expires + DAY > now);
}
function replay(s, key, fingerprint) {
  const old = s.requests.find((r) => r.key === key);
  if (!old) return;
  if (old.fingerprint !== fingerprint) throw new Failure(409, 'changed_submission');
  return { noWrite: true, receipt: old.receipt, status: 200 };
}

export async function submit(req, db = storage, trace = {}) {
  // Tabs opened before the new notice still promised a single appearance.
  const queued = req.headers.get('x-frame-playback') === '24h';
  const key = req.headers.get('idempotency-key')?.toLowerCase();
  if (!uuid.test(key)) throw new Failure(422, 'invalid_key');
  const type = req.headers.get('content-type') || '';
  if (!/^multipart\/form-data;/i.test(type)) throw new Failure(415, 'multipart_required');
  const body = await limited(req, MAX_BODY);
  let form;
  try {
    form = await new Response(body, { headers: { 'content-type': type } }).formData();
  } catch {
    throw new Failure(422, 'malformed_form');
  }
  for (const name of form.keys()) {
    if (!['photo', 'name', 'message', 'permission'].includes(name) || form.getAll(name).length !== 1)
      throw new Failure(422, 'unexpected_field');
  }
  const file = form.get('photo');
  if (!file?.size || typeof file === 'string') throw new Failure(422, 'photo_required', 'photo');
  if (file.size > MAX_FILE) throw new Failure(413, 'photo_too_large', 'photo');
  if (form.get('permission') !== 'true') throw new Failure(422, 'permission_required', 'permission');
  const name = form.get('name'),
    message = form.get('message') ?? '';
  for (const [field, raw] of Object.entries({ name, message })) {
    if (errorFor(field, raw)) throw new Failure(422, 'invalid_text', field);
  }
  const fields = { name: normalize(name), message: normalize(message) };
  const input = Buffer.from(await file.arrayBuffer());
  const fingerprint = hash(JSON.stringify([fields, hash(input)]));
  const source = createHmac('sha256', process.env.BLOB_READ_WRITE_TOKEN || 'local')
    .update(req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'local')
    .digest('hex')
    .slice(0, 32);
  const now = Date.now();
  const attemptId = hash(key + fingerprint).slice(0, 32);
  trace.step = 'reserve';
  const reserved = await db.update((s) => {
    clean(s, now);
    const duplicate = replay(s, key, fingerprint);
    if (duplicate) return duplicate;
    if (s.paused) throw new Failure(503, 'paused');
    const recent = s.rates.filter((r) => r.at > now - 600000 && r.source === source);
    // Allow one immediate retry of the exact same upload even on the last
    // available slot. A new key or different photo still costs a new slot.
    const previous = recent.find((r) => r.at > now - 90000 && r.attemptId === attemptId && !r.retried);
    if (previous) {
      previous.retried = true;
      return {};
    }
    if (recent.length >= 5 || s.rates.length >= 100) {
      const retry = recent.length >= 5 ? recent[0].at + 600000 : s.rates[0].at + DAY;
      throw new Failure(429, 'limited', undefined, Math.max(1, Math.ceil((retry - now) / 1000)));
    }
    s.rates.push({ at: now, source, attemptId });
    return {};
  });
  if (reserved.receipt) return reserved;
  trace.step = 'prepare';
  const jpeg = await prepare(input);
  const id = randomUUID();
  trace.step = 'store';
  await db.stage(id, { ...fields, sha256: hash(jpeg), photo: jpeg.toString('base64') });
  // If a write times out it may already have committed. The temporary blob's
  // own TTL is the safe cleanup for an ambiguous outcome.
  trace.step = 'publish';
  const result = await db.update((s) => {
    const duplicate = replay(s, key, fingerprint);
    if (duplicate) return duplicate;
    if (s.paused) throw new Failure(503, 'paused');
    const prior = queued ? undefined : s.latest?.id,
      seq = bump(s),
      at = Date.now();
    const receipt = { id, seq, status: 'accepted' };
    const ref = { id, seq, expires: at + DAY };
    if (queued) s.queue.push(ref);
    else s.latest = ref;
    s.requests.push({ at, key, fingerprint, receipt });
    return { receipt, status: 201, prior, state: s };
  });
  if (result.state) {
    await Promise.all([db.signal(result.state), db.clear(result.prior)]);
  } else await db.clear(id);
  return { receipt: result.receipt, status: result.status };
}

export async function snapshot(req, db = storage) {
  auth(req, 'device');
  const params = new URL(req.url).searchParams;
  const seq = params.get('seq');
  const revision = seq === null && req.headers.get('if-none-match');
  if (revision) {
    const hint = await db.hint();
    if (hint?.revoked) throw new Failure(403, 'revoked');
    if (
      hint &&
      revision === '"' + hint.revision + '"' &&
      (!hint.expires || hint.expires > Date.now()) &&
      Date.now() - hint.at < 600000
    )
      return null;
  }
  let { value: s } = await db.load();
  if (s.revoked) throw new Failure(403, 'revoked');
  if (seq !== null) {
    const ref = s.queue?.find((entry) => entry.seq === seq && entry.expires > Date.now());
    if (!ref) throw new Failure(404, 'not_pending');
    return { schema: 1, revision: s.revision, latestDrop: await readDrop(db, ref) };
  }
  if (s.latest && s.latest.expires <= Date.now()) {
    const result = await db.update((value) => {
      clean(value, Date.now());
      if (!value.latest || value.latest.expires > Date.now()) return { state: value, noWrite: true };
      const old = value.latest.id;
      value.latest = null;
      bump(value);
      return { state: value, old };
    });
    s = result.state;
    await db.clear(result.old);
  }
  if (s.revoked) throw new Failure(403, 'revoked');
  await db.signal(s);
  if (revision === '"' + s.revision + '"') return null;
  const latestDrop = s.latest ? await readDrop(db, s.latest) : null;
  const result = { schema: 1, revision: s.revision, latestDrop };
  if (params.get('queue') === '1') {
    // Fetch each missing JPEG separately so a busy day stays within the
    // response limit and a reconnect doesn't retransmit the whole queue.
    result.queue = (s.queue || []).filter((entry) => entry.expires + DAY > Date.now());
  }
  return result;
}

async function readDrop(db, { id, seq, expires }) {
  const record = await db.fetch(id);
  if (!record) throw new Failure(503, 'retry', undefined, 2);
  return {
    ...record,
    schema: 1,
    kind: 'submission',
    id,
    seq,
    key: 'drop-' + seq + '.jpg',
    expiresAt: new Date(expires).toISOString(),
  };
}

export async function administer(req, db = storage) {
  auth(req, 'owner');
  const raw = await limited(req, 512);
  let action, id;
  try {
    ({ action, id } = JSON.parse(raw));
  } catch {
    throw new Failure(422, 'bad_command');
  }
  const { state, prior } = await db.update((s) => {
    if (action === 'status') return { state: s, noWrite: true };
    let prior;
    if (action === 'withdraw' && uuid.test(id)) {
      if (s.latest?.id === id) s.latest = null;
      else if (s.queue?.some((entry) => entry.id === id))
        s.queue = s.queue.filter((entry) => entry.id !== id);
      else throw new Failure(404, 'not_pending');
      prior = id;
    } else if (['pause', 'resume'].includes(action)) s.paused = action === 'pause';
    else if (['revoke', 'enable'].includes(action)) s.revoked = action === 'revoke';
    else throw new Failure(422, 'bad_command');
    clean(s, Date.now());
    bump(s);
    s.audit = [...(s.audit || []), { action, at: Date.now() }].slice(-30);
    return { state: s, prior };
  });
  await Promise.all([db.signal(state), db.clear(prior)]);
  return {
    revision: state.revision,
    paused: state.paused,
    revoked: state.revoked,
    pending: state.latest?.id || null,
    queue: (state.queue || []).filter((entry) => entry.expires + DAY > Date.now()),
  };
}

const headers = { 'Cache-Control': 'private, no-store, max-age=0' };
export function route(handler) {
  return async (req) => {
    const trace = { step: 'receive' };
    try {
      if (
        !process.env.CARTHING_DEVICE_SHA256 ||
        !process.env.CARTHING_OWNER_SHA256 ||
        !process.env.BLOB_READ_WRITE_TOKEN
      )
        throw new Failure(503, 'paused');
      const result = handler === submit ? await submit(req, storage, trace) : await handler(req);
      if (!result) return new Response(null, { status: 304, headers });
      return Response.json(result.receipt || result, {
        status: result.status || 200,
        headers: {
          ...headers,
          ...(handler === snapshot ? { ETag: '"' + result.revision + '"' } : {}),
        },
      });
    } catch (err) {
      const e = err instanceof Failure ? err : new Failure(503, 'retry', undefined, 5);
      let reference;
      if (handler === submit && e.status >= 500 && e.code !== 'paused') {
        reference = randomUUID().slice(0, 8);
        // Never log request data, provider messages, access tokens or receipt IDs.
        console.warn('Photo upload failed', { reference, step: trace.step, status: e.status, code: e.code });
      }
      return Response.json(
        { error: e.code, field: e.field, reference },
        {
          status: e.status,
          headers: {
            ...headers,
            ...(e.retry ? { 'Retry-After': String(e.retry) } : {}),
          },
        },
      );
    }
  };
}
