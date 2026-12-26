import { searchBooks } from '../../../../lib/kindle/catalog.js';

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const query = params.get('q')?.trim() || '';
  if (query.length > 180) {
    return Response.json({ error: 'Try a shorter title or author name.' }, { status: 400 });
  }
  const offset = params.get('offset');
  if (offset !== null && !/^\d{1,9}$/.test(offset)) {
    return Response.json({ error: 'Invalid starting position.' }, { status: 400 });
  }
  try {
    const result = await searchBooks(query, request.signal, offset === null ? null : Number(offset));
    return Response.json(result, {
      headers: { 'Cache-Control': result.degraded ? 'no-store' : 'private, max-age=300' }
    });
  } catch {
    return Response.json({ error: 'Couldn’t load more books.' }, {
      status: 503, headers: { 'Cache-Control': 'no-store' }
    });
  }
}
