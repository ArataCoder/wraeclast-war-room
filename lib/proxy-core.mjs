// Pure Web-Standard proxy core for Wraeclast War Room.
// Zero node:* imports so this runs identically in Node.js 22 and Cloudflare Pages workerd.

export const LEAGUES = Object.freeze({
  sc: 'Conquerors of Wraeclast',
  hc: 'HC Conquerors of Wraeclast',
  ssf: 'SSF Conquerors of Wraeclast',
  hcssf: 'HC SSF Conquerors of Wraeclast',
});

export const LEAGUE_SLUGS = Object.freeze(Object.keys(LEAGUES));

export const UPSTREAM_BASE = 'https://web.poecdn.com/api/endgame-castles/';
export const CACHE_TTL_MS = 5 * 60 * 1000;
export const REFRESH_COOLDOWN_MS = 20 * 1000;
export const UPSTREAM_TIMEOUT_MS = 8000;
export const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

export class UpstreamError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'UpstreamError';
    this.statusCode = statusCode;
  }
}

export function isValidLeague(slug) {
  return typeof slug === 'string' && Object.hasOwn(LEAGUES, slug);
}

export function parseLeagueParam(searchParams) {
  if (!searchParams.has('league')) {
    return 'sc';
  }
  const raw = searchParams.get('league');
  if (!isValidLeague(raw)) {
    return null;
  }
  return raw;
}

export function buildUpstreamUrl(slug, upstreamBase = UPSTREAM_BASE) {
  if (!isValidLeague(slug)) {
    throw new RangeError(`Unsupported league slug: ${String(slug)}`);
  }
  const base = upstreamBase.endsWith('/') ? upstreamBase : `${upstreamBase}/`;
  return `${base}${encodeURIComponent(LEAGUES[slug])}`;
}

export async function readBoundedUtf8(response, maxBytes = MAX_PAYLOAD_BYTES) {
  const clHeader = response.headers?.get?.('content-length');
  if (clHeader !== null && clHeader !== undefined && clHeader !== '') {
    const declared = Number(clHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new UpstreamError(502, `Upstream payload exceeds ${maxBytes} byte limit`);
    }
  }

  let bytes;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        total += chunk.byteLength;
        if (total > maxBytes) {
          await reader.cancel('Payload byte limit exceeded').catch(() => {});
          throw new UpstreamError(502, `Upstream payload exceeds ${maxBytes} byte limit`);
        }
        chunks.push(chunk);
      }
    } finally {
      reader.releaseLock?.();
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new UpstreamError(502, `Upstream payload exceeds ${maxBytes} byte limit`);
    }
    bytes = new Uint8Array(buffer);
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new UpstreamError(502, 'Upstream payload is not valid UTF-8');
  }
}

export function validateCastlePayload(payload) {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { ok: false, reason: 'Payload must be a JSON object' };
  }
  if (typeof payload.meta !== 'object' || payload.meta === null || Array.isArray(payload.meta)) {
    return { ok: false, reason: 'Missing meta object' };
  }
  if (
    typeof payload.meta.last_update !== 'string' ||
    payload.meta.last_update.trim().length === 0 ||
    !Number.isFinite(Date.parse(payload.meta.last_update))
  ) {
    return { ok: false, reason: 'Invalid meta.last_update timestamp' };
  }
  if (!Array.isArray(payload.data)) {
    return { ok: false, reason: 'Missing data array' };
  }

  for (let i = 0; i < payload.data.length; i += 1) {
    const item = payload.data[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return { ok: false, reason: `Castle at position ${i} is not an object` };
    }
    if (typeof item.index !== 'number' || !Number.isFinite(item.index)) {
      return { ok: false, reason: `Castle at position ${i} has non-numeric index` };
    }
    if (typeof item.block_x !== 'number' || !Number.isFinite(item.block_x)) {
      return { ok: false, reason: `Castle #${item.index} has non-numeric block_x` };
    }
    if (typeof item.block_y !== 'number' || !Number.isFinite(item.block_y)) {
      return { ok: false, reason: `Castle #${item.index} has non-numeric block_y` };
    }
    if (typeof item.captured !== 'string' || typeof item.faction !== 'string' || typeof item.account !== 'string') {
      return { ok: false, reason: `Castle #${item.index} has invalid string metadata` };
    }
    if (typeof item.relative_strength !== 'number' || !Number.isFinite(item.relative_strength)) {
      return { ok: false, reason: `Castle #${item.index} has invalid relative_strength` };
    }
    if (typeof item.commanders !== 'number' || !Number.isFinite(item.commanders)) {
      return { ok: false, reason: `Castle #${item.index} has invalid commanders` };
    }
    if (
      !Array.isArray(item.adjacent_castle_indices) ||
      !item.adjacent_castle_indices.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      return { ok: false, reason: `Castle #${item.index} has invalid adjacent_castle_indices` };
    }
    if (
      item.flags !== undefined &&
      (typeof item.flags !== 'object' || item.flags === null || Array.isArray(item.flags))
    ) {
      return { ok: false, reason: `Castle #${item.index} has invalid flags object` };
    }
  }

  return { ok: true };
}

function classifyErrorStatus(err) {
  if (err instanceof UpstreamError) {
    return err.statusCode;
  }
  if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return 503;
  }
  return 503;
}

export function createCastleProxy(options = {}) {
  const {
    fetchImpl = (...args) => globalThis.fetch(...args),
    upstreamBase = UPSTREAM_BASE,
    ttlMs = CACHE_TTL_MS,
    refreshCooldownMs = REFRESH_COOLDOWN_MS,
    timeoutMs = UPSTREAM_TIMEOUT_MS,
    maxBytes = MAX_PAYLOAD_BYTES,
    now = () => Date.now(),
  } = options;

  const cache = new Map();
  const inFlight = new Map();

  async function fetchFresh(slug) {
    const url = buildUpstreamUrl(slug, upstreamBase);
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new UpstreamError(503, 'Upstream request timed out');
      }
      throw new UpstreamError(503, `Upstream network failure: ${err?.message || 'unknown'}`);
    }

    if (!response.ok) {
      throw new UpstreamError(502, `Upstream returned HTTP ${response.status}`);
    }

    const bodyText = await readBoundedUtf8(response, maxBytes);
    let parsed;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      throw new UpstreamError(502, 'Upstream returned malformed JSON');
    }

    const validation = validateCastlePayload(parsed);
    if (!validation.ok) {
      throw new UpstreamError(502, `Upstream payload failed schema validation: ${validation.reason}`);
    }

    const entry = {
      bodyText,
      parsed,
      fetchedAt: now(),
      lastUpdate: parsed.meta.last_update,
    };
    cache.set(slug, entry);
    return entry;
  }

  async function getCastles(slug, { refresh = false } = {}) {
    if (!isValidLeague(slug)) {
      return {
        status: 400,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
        body: JSON.stringify({
          error: 'Invalid league parameter',
          allowed: LEAGUE_SLUGS,
        }),
      };
    }

    const current = now();
    const existing = cache.get(slug);
    const ageMs = existing ? current - existing.fetchedAt : Infinity;
    const isFresh = Boolean(existing) && ageMs < ttlMs;
    const inCooldown = refresh && Boolean(existing) && ageMs < refreshCooldownMs;

    if (existing && ((isFresh && !refresh) || inCooldown)) {
      const remainingSec = Math.max(0, Math.ceil((ttlMs - ageMs) / 1000));
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${remainingSec}, stale-while-revalidate=60`,
        'X-Cache': 'HIT',
        'X-Content-Type-Options': 'nosniff',
      };
      if (inCooldown) {
        headers['X-Refresh-Cooldown'] = String(Math.max(1, Math.ceil((refreshCooldownMs - ageMs) / 1000)));
      }
      return {
        status: 200,
        headers,
        body: existing.bodyText,
      };
    }

    let pending = inFlight.get(slug);
    if (!pending) {
      pending = (async () => {
        try {
          return await fetchFresh(slug);
        } finally {
          inFlight.delete(slug);
        }
      })();
      inFlight.set(slug, pending);
    }

    try {
      const entry = await pending;
      const ttlSec = Math.max(1, Math.floor(ttlMs / 1000));
      return {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${ttlSec}, stale-while-revalidate=60`,
          'X-Cache': 'MISS',
          'X-Content-Type-Options': 'nosniff',
        },
        body: entry.bodyText,
      };
    } catch (err) {
      const fallback = cache.get(slug);
      if (fallback) {
        return {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-Cache': 'STALE',
            'X-Content-Type-Options': 'nosniff',
          },
          body: fallback.bodyText,
        };
      }

      const status = classifyErrorStatus(err);
      return {
        status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Cache': 'MISS',
          'X-Content-Type-Options': 'nosniff',
        },
        body: JSON.stringify({
          error: err?.message || 'Upstream unavailable',
          league: slug,
        }),
      };
    }
  }

  return {
    getCastles,
    _inspect: () => ({
      cacheKeys: [...cache.keys()],
      inFlightKeys: [...inFlight.keys()],
    }),
  };
}

export async function handleWebCastlesRequest(request, proxy) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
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
  const result = await proxy.getCastles(slug, { refresh });
  const body = request.method === 'HEAD' ? null : result.body;
  return new Response(body, {
    status: result.status,
    headers: result.headers,
  });
}
