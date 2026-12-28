import type { IncomingMessage, ServerResponse } from 'node:http';

const UPSTREAM_BASE = 'https://v3.sg.media-imdb.com/suggestion/x';

export interface ApiRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  setCorsHeaders(res);
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(body));
}

export default async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' }, { 'Cache-Control': 'no-store' });
    return;
  }

  const rawQ =
    typeof req.query?.q === 'string'
      ? req.query.q
      : new URL(req.url || '/', 'http://localhost').searchParams.get('q');

  const q = String(rawQ || '').trim().replace(/\s+/g, ' ');
  if (!q || q.length > 120) {
    sendJson(
      res,
      400,
      { d: [], error: 'Missing or invalid query parameter "q"' },
      { 'Cache-Control': 'no-store' }
    );
    return;
  }

  const upstreamUrl = `${UPSTREAM_BASE}/${encodeURIComponent(q.toLowerCase())}.json`;

  try {
    const upstream = await fetch(upstreamUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; BoxOfficeItalia/1.0)'
      },
      signal: AbortSignal.timeout(6000)
    });

    if (!upstream.ok) {
      sendJson(
        res,
        502,
        { d: [], error: `Upstream error (${upstream.status})` },
        { 'Cache-Control': 'no-store' }
      );
      return;
    }

    const data: unknown = await upstream.json();
    if (!data || typeof data !== 'object') {
      sendJson(res, 502, { d: [], error: 'Upstream fetch failed' }, { 'Cache-Control': 'no-store' });
      return;
    }

    sendJson(res, 200, data, {
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
    });
  } catch {
    sendJson(res, 502, { d: [], error: 'Upstream fetch failed' }, { 'Cache-Control': 'no-store' });
  }
}
