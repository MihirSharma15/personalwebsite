import { BlobPreconditionFailedError, get, head, put } from '@vercel/blob';

const path = 'map/v1/visits.json';

// Use the hosting edge's estimate. Never accept coordinates in a body or query.
export function visitorLocation(headers) {
  const lat = headers.get('x-vercel-ip-latitude')?.trim();
  const lon = headers.get('x-vercel-ip-longitude')?.trim();
  if (!lat || !lon || !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180)) return null;
  // The private marker is only returned to the requesting browser.
  return [Math.round(Number(lat) * 10) / 10, Math.round(Number(lon) * 10) / 10];
}

export function isVisit(request) {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  // Next can normalize the internal URL to localhost. Compare with the
  // browser-facing Host, including its port, rather than the server address.
  const url = new URL(request.url);
  const host = request.headers.get('host') || url.host;
  if (!origin || origin !== url.protocol + '//' + host || (site && site !== 'same-origin')) return false;
  return !/bot\b|crawler|spider|HeadlessChrome|preview|lighthouse|slurp/i.test(request.headers.get('user-agent') || '');
}

export async function readVisits() {
  const blob = await get(path, {
    access: 'private',
    useCache: false,
    headers: { 'Accept-Encoding': 'identity' }
  });
  if (!blob) return { counts: {} };
  const counts = await new Response(blob.stream).json();
  if (!counts || Array.isArray(counts) || typeof counts !== 'object') throw Error('Invalid map data');
  return { counts, etag: blob.blob.etag };
}

const store = {
  read: readVisits,
  async tag() { return (await head(path)).etag; },
  write(counts, etag) {
    return put(path, JSON.stringify(counts), {
      access: 'private', addRandomSuffix: false, contentType: 'application/json',
      allowOverwrite: !!etag, ifMatch: etag
    });
  }
};

export async function recordVisit(location, db = store) {
  // One integer per one-degree area. No individual events, times or identifiers.
  const key = location.map(Math.round).join(',');
  for (let i = 0; i < 6; i++) {
    // Strong tag first on conflict, in case a compressed read supplied a weak ETag.
    const tag = i ? await db.tag() : undefined;
    const { counts, etag } = await db.read();
    counts[key] = (counts[key] || 0) + 1;
    try {
      await db.write(counts, tag || etag);
      return;
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError || (!etag && /already exists/i.test(error.message)))) throw error;
      await new Promise(resolve => setTimeout(resolve, 30 + Math.random() * 80));
    }
  }
  throw Error('Map write conflict');
}
