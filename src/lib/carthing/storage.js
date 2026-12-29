import { get, head, put, del, BlobPreconditionFailedError } from '@vercel/blob';
import { getCache } from '@vercel/functions';
import { Failure } from './schema.js';

// A single private compare-and-swap record orders publication, rate limits and
// receipts. Neither original files nor names nor captions enter this record.
const path = 'carthing/v1/state.json';
const media = (id) => 'carthing/v1/guest/' + id + '.json';
const opts = { access: 'private', addRandomSuffix: false, contentType: 'application/json' };
export const blank = () => ({
  schema: 1,
  revision: '1',
  latest: null,
  queue: [],
  paused: false,
  revoked: false,
  rates: [],
  requests: [],
});
async function read(key) {
  const result = await get(key, {
    access: 'private',
    useCache: false,
    // Request the stored representation so compression doesn't change the state ETag.
    headers: key === path ? { 'Accept-Encoding': 'identity' } : undefined,
  });
  if (!result) return null;
  return { value: await new Response(result.stream).json(), etag: result.blob.etag };
}
export const storage = {
  async load() {
    const record = await read(path);
    if (record && record.value.schema !== 1) throw Error('Unexpected storage version');
    return record || { value: blank() };
  },
  async update(fn) {
    for (let attempt = 0; attempt < 6; attempt++) {
      // After a conflict, use the storage API's ETag. Get it BEFORE re-reading
      // the body so any intervening write will still fail the precondition.
      const metadata = attempt ? await head(path) : null;
      const { value, etag: responseTag } = await this.load();
      const etag = metadata?.etag || responseTag;
      const result = fn(value);
      if (result.noWrite) return result;
      try {
        await put(path, JSON.stringify(value), { ...opts, allowOverwrite: !!etag, ifMatch: etag });
        return result;
      } catch (error) {
        if (
          !(error instanceof BlobPreconditionFailedError) &&
          (etag || !/already exists/i.test(error.message))
        )
          throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60));
    }
    throw new Failure(503, 'busy', undefined, 2);
  },
  async stage(id, record) {
    await put(media(id), JSON.stringify(record), { ...opts, ttlDays: 1 });
  },
  async fetch(id) {
    return (await read(media(id)))?.value;
  },
  async clear(id) {
    if (id) await del(media(id)).catch(() => {});
  }, // TTL also covers abandoned uploads.
  async signal(state) {
    try {
      await getCache().set(
        'carthing-v1-change',
        {
          revision: state.revision,
          revoked: state.revoked,
          expires: state.latest?.expires || 0,
          at: Date.now(),
        },
        { ttl: 600 },
      );
    } catch {} // The Pi also refreshes from durable state.
  },
  async hint() {
    try {
      return await getCache().get('carthing-v1-change');
    } catch {
      return null;
    }
  },
};
