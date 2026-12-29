import { isVisit, readVisits, recordVisit, visitorLocation } from '@/lib/map/visits';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
const enabled = () => process.env.VERCEL_ENV === 'production' && !!process.env.BLOB_READ_WRITE_TOKEN;

export async function POST(request) {
  if (!isVisit(request)) return new Response(null, { status: 403, headers });
  const location = visitorLocation(request.headers);
  if (enabled() && location) {
    try {
      await recordVisit(location);
    } catch {
      return new Response(null, { status: 503, headers });
    }
  }
  return new Response(null, { status: 204, headers });
}

export async function GET(request) {
  const here = visitorLocation(request.headers);
  try {
    const { counts } = enabled() ? await readVisits() : { counts: {} };
    const visits = Object.entries(counts).map(([cell, count]) => [...cell.split(',').map(Number), count]);
    return Response.json({ here, visits }, { headers });
  } catch {
    return Response.json({ here, visits: null }, { headers, status: 503 });
  }
}
