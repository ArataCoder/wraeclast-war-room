// Cloudflare Pages Function: /api/castles
// Imports pure Web-Standard proxy core (zero node:* imports).

import {
  createCastleProxy,
  parseLeagueParam,
  LEAGUE_SLUGS,
} from '../../lib/proxy-core.mjs';

const defaultProxy = createCastleProxy();

export function createPagesHandler(options = {}) {
  const proxy = options.proxy || createCastleProxy(options.proxyOptions);

  return async function handlePagesGet(context) {
    const request = context.request;
    const method = (request.method || 'GET').toUpperCase();

    if (method !== 'GET' && method !== 'HEAD') {
      return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
        status: 405,
        headers: {
          Allow: 'GET, HEAD',
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const url = new URL(request.url);
    const slug = parseLeagueParam(url.searchParams);
    if (!slug) {
      return new Response(
        JSON.stringify({
          error: 'Invalid league parameter',
          allowed: LEAGUE_SLUGS,
        }),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    }

    const refresh = url.searchParams.get('refresh') === '1';
    const edgeCache = options.cacheApi ?? context.caches?.default ?? globalThis.caches?.default ?? null;
    const canonicalUrl = new URL(url.origin + url.pathname);
    canonicalUrl.searchParams.set('league', slug);
    const cacheKey = new Request(canonicalUrl.toString(), { method: 'GET' });

    if (edgeCache && !refresh) {
      try {
        const cached = await edgeCache.match(cacheKey);
        if (cached) {
          const headers = new Headers(cached.headers);
          headers.set('Content-Type', 'application/json; charset=utf-8');
          headers.set('X-Cache', 'HIT');
          headers.set('X-Content-Type-Options', 'nosniff');
          return new Response(method === 'HEAD' ? null : cached.body, {
            status: cached.status,
            headers,
          });
        }
      } catch {
        // Fall through to isolate proxy if edge cache lookup fails.
      }
    }

    const result = await proxy.getCastles(slug, { refresh });
    const responseHeaders = new Headers(result.headers);
    responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
    responseHeaders.set('X-Content-Type-Options', 'nosniff');

    if (edgeCache && result.status === 200 && responseHeaders.get('X-Cache') === 'MISS') {
      const cacheableHeaders = new Headers(responseHeaders);
      cacheableHeaders.set('Cache-Control', 'public, max-age=300');
      const toCache = new Response(result.body, {
        status: 200,
        headers: cacheableHeaders,
      });
      const putPromise = Promise.resolve(edgeCache.put(cacheKey, toCache)).catch(() => {});
      if (typeof context.waitUntil === 'function') {
        context.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }

    return new Response(method === 'HEAD' ? null : result.body, {
      status: result.status,
      headers: responseHeaders,
    });
  };
}

const defaultHandler = createPagesHandler({ proxy: defaultProxy });

export async function onRequestGet(context) {
  return defaultHandler(context);
}

export async function onRequestHead(context) {
  return defaultHandler(context);
}
