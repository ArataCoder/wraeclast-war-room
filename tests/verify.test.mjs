import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  LEAGUES,
  createCastleProxy,
  validateCastlePayload,
} from '../lib/proxy-core.mjs';
import { createWarRoomServer } from '../server.mjs';
import { createPagesHandler, onRequestGet } from '../functions/api/castles.js';
import { syncSnapshots } from '../scripts/sync-snapshots.mjs';
import {
  buildCastleIndex,
  normalizeAdjacency,
  computeFactionStats,
  computeFrontlineWeakRadar,
  computeRecentSieges,
  computeTopWarlords,
  buildChronology,
  filterCastlesAtTime,
  searchCastles,
  pluralizeRu,
  parseHashState,
  serializeHashState,
  fetchLeagueWithFallback,
} from '../public/war-room-core.mjs';

function makePayload(overrides = {}) {
  return {
    meta: {
      last_update: overrides.last_update || '2026-12-18T12:00:00Z',
    },
    data: overrides.data || [
      {
        index: 2,
        block_x: -4,
        block_y: 6,
        captured: '2026-12-18T11:30:00Z',
        faction: 'Ezomyte',
        account: '劍影無雙#4812',
        relative_strength: 0.72,
        commanders: 48,
        adjacent_castle_indices: [17, 999],
        flags: {},
      },
      {
        index: 17,
        block_x: -2,
        block_y: 7,
        captured: '2026-12-18T10:15:00Z',
        faction: 'Maraketh',
        account: '전설의기사#9021',
        relative_strength: 0.09,
        commanders: 3,
        adjacent_castle_indices: [], // Asymmetric: 2 -> 17 only
        flags: { besieged: true },
      },
      {
        index: 41,
        block_x: 3,
        block_y: 9,
        captured: '2026-12-16T08:00:00Z',
        faction: 'Karui',
        account: 'Воевода#1042',
        relative_strength: 0.0,
        commanders: 1200,
        adjacent_castle_indices: [2],
        flags: {},
      },
    ],
  };
}

async function startStubServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// =========================================================================
// 1. server.mjs security, HTTP contract, MIME, HEAD, league validation
// =========================================================================

test('server.mjs enforces path security, malformed URI, 405, HEAD, .mjs MIME, and league allowlist', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wwr-srv-'));
  const publicDir = path.join(tempRoot, 'public');
  const siblingSecretDir = path.join(tempRoot, 'public-secret');
  await fs.mkdir(publicDir, { recursive: true });
  await fs.mkdir(siblingSecretDir, { recursive: true });

  await fs.writeFile(path.join(publicDir, 'index.html'), '<!doctype html><title>ok</title>', 'utf8');
  await fs.writeFile(path.join(publicDir, 'mod.mjs'), 'export const ok = true;\n', 'utf8');
  await fs.writeFile(path.join(siblingSecretDir, 'leak.txt'), 'TOP_SECRET', 'utf8');

  const samplePayload = makePayload();
  const stubUpstream = await startStubServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(samplePayload));
  });

  const server = createWarRoomServer({
    publicDir,
    proxyOptions: { upstreamBase: `${stubUpstream.url}/` },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Raw socket helper so URL normalization in fetch() doesn't hide traversal payloads
    const rawRequest = (method, targetPath) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: server.address().port,
            method,
            path: targetPath,
          },
          (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () =>
              resolve({
                status: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8'),
              }),
            );
          },
        );
        req.on('error', reject);
        req.end();
      });

    // Traversal attempts -> 403
    for (const badPath of [
      '/../public-secret/leak.txt',
      '/%2e%2e/public-secret/leak.txt',
      '/..%5cpublic-secret%5cleak.txt',
      '/\\public-secret\\leak.txt',
      '/index.html%00.txt',
    ]) {
      const r = await rawRequest('GET', badPath);
      assert.equal(r.status, 403, `Expected 403 for ${badPath}, got ${r.status}`);
    }

    // Malformed percent-encoding -> 400
    const badUri = await rawRequest('GET', '/%E0%A4%A');
    assert.equal(badUri.status, 400);

    // Non-GET/HEAD -> 405 with Allow header
    const postRes = await rawRequest('POST', '/api/castles?league=sc');
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.allow, 'GET, HEAD');

    const delRes = await rawRequest('DELETE', '/index.html');
    assert.equal(delRes.status, 405);

    // .mjs MIME header
    const mjsRes = await rawRequest('GET', '/mod.mjs');
    assert.equal(mjsRes.status, 200);
    assert.equal(mjsRes.headers['content-type'], 'text/javascript; charset=utf-8');

    // HEAD omits body while preserving Content-Length & Content-Type
    const headStatic = await rawRequest('HEAD', '/mod.mjs');
    assert.equal(headStatic.status, 200);
    assert.equal(headStatic.body, '');
    assert.ok(Number(headStatic.headers['content-length']) > 0);
    assert.equal(headStatic.headers['content-type'], 'text/javascript; charset=utf-8');

    // Unknown league -> 400
    for (const badLeague of ['standard', '', '__proto__', 'SC']) {
      const r = await rawRequest('GET', `/api/castles?league=${encodeURIComponent(badLeague)}`);
      assert.equal(r.status, 400, `Expected 400 for league=${badLeague}`);
    }

    // Valid API GET & HEAD with UTF-8 CJK/Hangul intact
    const apiGet = await rawRequest('GET', '/api/castles?league=sc');
    assert.equal(apiGet.status, 200);
    assert.equal(apiGet.headers['content-type'], 'application/json; charset=utf-8');
    assert.equal(apiGet.headers['x-cache'], 'MISS');
    const parsedApi = JSON.parse(apiGet.body);
    assert.equal(parsedApi.data[0].account, '劍影無雙#4812');
    assert.equal(parsedApi.data[1].account, '전설의기사#9021');

    const apiHead = await rawRequest('HEAD', '/api/castles?league=sc');
    assert.equal(apiHead.status, 200);
    assert.equal(apiHead.headers['x-cache'], 'HIT');
    assert.equal(apiHead.body, '');
    assert.ok(Number(apiHead.headers['content-length']) > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await stubUpstream.close();
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

// =========================================================================
// 2. lib/proxy-core.mjs: MISS->HIT->STALE, cooldown, cache poisoning,
//    single-flight coalescing, timeout cleanup, UTF-8 round-trip
// =========================================================================

test('proxy-core handles MISS -> HIT -> refresh cooldown -> STALE fallback and rejects cache poisoning', async () => {
  let mode = 'valid';
  let hits = 0;
  const validPayload = makePayload({ last_update: '2026-12-18T12:00:00Z' });
  const refreshedPayload = makePayload({ last_update: '2026-12-18T12:05:00Z' });

  const stub = await startStubServer((req, res) => {
    hits += 1;
    if (mode === 'valid') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(validPayload));
    } else if (mode === 'refreshed') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(refreshedPayload));
    } else if (mode === 'http500') {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Server Error');
    } else if (mode === 'badjson') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"meta": broken');
    } else if (mode === 'badschema') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ meta: { last_update: '2026-12-18T12:06:00Z' }, data: [{ index: 'oops' }] }));
    }
  });

  let clock = 1_700_000_000_000;
  const proxy = createCastleProxy({
    upstreamBase: `${stub.url}/`,
    ttlMs: 300_000,
    refreshCooldownMs: 20_000,
    now: () => clock,
  });

  try {
    // 1. Cold MISS
    const r1 = await proxy.getCastles('sc');
    assert.equal(r1.status, 200);
    assert.equal(r1.headers['X-Cache'], 'MISS');
    assert.equal(hits, 1);

    // 2. Warm HIT
    clock += 5_000;
    const r2 = await proxy.getCastles('sc');
    assert.equal(r2.status, 200);
    assert.equal(r2.headers['X-Cache'], 'HIT');
    assert.equal(hits, 1);

    // 3. ?refresh=1 within 20s cooldown -> HIT without hitting upstream
    clock += 5_000; // 10s elapsed (< 20s)
    const r3 = await proxy.getCastles('sc', { refresh: true });
    assert.equal(r3.status, 200);
    assert.equal(r3.headers['X-Cache'], 'HIT');
    assert.ok(Number(r3.headers['X-Refresh-Cooldown']) >= 1);
    assert.equal(hits, 1);

    // 4. ?refresh=1 after 20s cooldown -> fetches upstream (MISS)
    clock += 15_000; // 25s elapsed (> 20s)
    mode = 'refreshed';
    const r4 = await proxy.getCastles('sc', { refresh: true });
    assert.equal(r4.status, 200);
    assert.equal(r4.headers['X-Cache'], 'MISS');
    assert.equal(hits, 2);
    assert.equal(JSON.parse(r4.body).meta.last_update, '2026-12-18T12:05:00Z');

    // 5. Cache-poisoning protection: upstream returns HTTP 500 after TTL -> STALE with prior valid data
    clock += 305_000;
    mode = 'http500';
    const r5 = await proxy.getCastles('sc');
    assert.equal(r5.status, 200);
    assert.equal(r5.headers['X-Cache'], 'STALE');
    assert.equal(JSON.parse(r5.body).meta.last_update, '2026-12-18T12:05:00Z');

    // 6. Cache-poisoning protection: upstream returns malformed JSON -> STALE, cache still intact
    mode = 'badjson';
    const r6 = await proxy.getCastles('sc');
    assert.equal(r6.status, 200);
    assert.equal(r6.headers['X-Cache'], 'STALE');
    assert.equal(JSON.parse(r6.body).meta.last_update, '2026-12-18T12:05:00Z');

    // 7. Cache-poisoning protection: invalid item schema -> STALE, cache still intact
    mode = 'badschema';
    const r7 = await proxy.getCastles('sc');
    assert.equal(r7.status, 200);
    assert.equal(r7.headers['X-Cache'], 'STALE');
    assert.equal(JSON.parse(r7.body).meta.last_update, '2026-12-18T12:05:00Z');

    // 8. Cold league receiving badschema -> 502 JSON error (never cached as 200)
    const rColdBad = await proxy.getCastles('hc');
    assert.equal(rColdBad.status, 502);
    assert.equal(rColdBad.headers['Content-Type'], 'application/json; charset=utf-8');
    assert.equal(proxy._inspect().cacheKeys.includes('hc'), false);
  } finally {
    await stub.close();
  }
});

test('proxy-core coalesces concurrent single-flight requests and cleans up inFlight on timeout', async () => {
  let upstreamCalls = 0;
  let stall = false;
  const payload = makePayload();

  const stub = await startStubServer((req, res) => {
    upstreamCalls += 1;
    if (stall) {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(payload));
        }
      }, 400);
      return;
    }
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    }, 30);
  });

  const proxy = createCastleProxy({
    upstreamBase: `${stub.url}/`,
    timeoutMs: 80,
  });

  try {
    // 5 concurrent cold requests -> exactly 1 upstream fetch
    const results = await Promise.all([
      proxy.getCastles('sc'),
      proxy.getCastles('sc'),
      proxy.getCastles('sc'),
      proxy.getCastles('sc'),
      proxy.getCastles('sc'),
    ]);
    assert.equal(upstreamCalls, 1);
    for (const r of results) {
      assert.equal(r.status, 200);
      assert.equal(r.headers['X-Cache'], 'MISS');
    }
    assert.deepEqual(proxy._inspect().inFlightKeys, []);

    // Timeout on cold league -> 503 AND try/finally removes inFlight entry
    stall = true;
    const timedOut = await proxy.getCastles('ssf');
    assert.equal(timedOut.status, 503);
    assert.deepEqual(proxy._inspect().inFlightKeys, []);

    // Next attempt after upstream recovers succeeds cleanly
    stall = false;
    const recovered = await proxy.getCastles('ssf');
    assert.equal(recovered.status, 200);
    assert.equal(recovered.headers['X-Cache'], 'MISS');
  } finally {
    await stub.close();
  }
});

// =========================================================================
// 3. functions/api/castles.js Cloudflare Pages Function
// =========================================================================

test('Cloudflare Pages Function honors allowlist, caches.default HIT/MISS, UTF-8, and STALE', async () => {
  const payload = makePayload();
  let failUpstream = false;
  let upstreamHits = 0;

  const stub = await startStubServer((req, res) => {
    upstreamHits += 1;
    if (failUpstream) {
      res.writeHead(502);
      res.end('bad gateway');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  });

  // In-memory mock of Cloudflare caches.default
  const edgeStore = new Map();
  const mockCacheApi = {
    async match(req) {
      const stored = edgeStore.get(req.url);
      return stored ? stored.clone() : undefined;
    },
    async put(req, res) {
      edgeStore.set(req.url, res.clone());
    },
  };

  let clock = 1_700_000_000_000;
  const handler = createPagesHandler({
    cacheApi: mockCacheApi,
    proxyOptions: {
      upstreamBase: `${stub.url}/`,
      ttlMs: 300_000,
      refreshCooldownMs: 20_000,
      now: () => clock,
    },
  });

  try {
    assert.equal(typeof onRequestGet, 'function');

    // Invalid league -> 400
    const badRes = await handler({
      request: new Request('https://example.pages.dev/api/castles?league=invalid'),
    });
    assert.equal(badRes.status, 400);

    // Cold MISS populates edge cache
    const res1 = await handler({
      request: new Request('https://example.pages.dev/api/castles?league=sc'),
    });
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('X-Cache'), 'MISS');
    assert.equal(res1.headers.get('Content-Type'), 'application/json; charset=utf-8');
    const json1 = await res1.json();
    assert.equal(json1.data[0].account, '劍影無雙#4812');
    assert.equal(upstreamHits, 1);
    assert.equal(edgeStore.size, 1);

    // Second request served from edge cache HIT without upstream hit
    const res2 = await handler({
      request: new Request('https://example.pages.dev/api/castles?league=sc'),
    });
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('X-Cache'), 'HIT');
    assert.equal(upstreamHits, 1);

    // Refresh after cooldown when upstream fails -> STALE fallback & does NOT poison edge cache
    clock += 25_000;
    failUpstream = true;
    const res3 = await handler({
      request: new Request('https://example.pages.dev/api/castles?league=sc&refresh=1'),
    });
    assert.equal(res3.status, 200);
    assert.equal(res3.headers.get('X-Cache'), 'STALE');
    assert.equal(upstreamHits, 2);
  } finally {
    await stub.close();
  }
});

// =========================================================================
// 4. scripts/sync-snapshots.mjs: atomic write, partial failure preservation,
//    idempotent rerun, 7-day history pruning
// =========================================================================

test('sync-snapshots writes atomically, preserves prior snapshot on 1-of-4 failure, stays idempotent, and prunes >7d history', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wwr-sync-'));
  const silentLogger = { warn() {}, error() {}, log() {} };

  let failHc = false;
  let scData = makePayload({ last_update: '2026-12-18T12:00:00Z' });
  const payloadsByName = () => ({
    [LEAGUES.sc]: scData,
    [LEAGUES.hc]: makePayload({ last_update: '2026-12-18T12:00:00Z' }),
    [LEAGUES.ssf]: makePayload({ last_update: '2026-12-18T12:00:00Z' }),
    [LEAGUES.hcssf]: makePayload({ last_update: '2026-12-18T12:00:00Z' }),
  });

  const stub = await startStubServer((req, res) => {
    const leagueName = decodeURIComponent(req.url.slice(1));
    if (failHc && leagueName === LEAGUES.hc) {
      res.writeHead(503);
      res.end('unavailable');
      return;
    }
    const body = payloadsByName()[leagueName];
    if (!body) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });

  const nowMs = Date.parse('2026-12-18T13:00:00Z');

  try {
    // Run 1: initial sync of all 4 leagues
    const r1 = await syncSnapshots({
      dataDir: tempDir,
      upstreamBase: `${stub.url}/`,
      now: () => nowMs,
      logger: silentLogger,
    });
    assert.equal(r1.updated.length, 4);
    assert.equal(r1.failed.length, 0);

    // No leftover .tmp files
    const files = await fs.readdir(tempDir);
    assert.equal(files.some((f) => f.includes('.tmp.')), false);
    assert.ok(files.includes('sc.json'));
    assert.ok(files.includes('hc.json'));
    assert.ok(files.includes('leagues-summary.json'));
    assert.ok(files.includes('history.json'));

    // Seed an 8-day-old event into history.json to verify 7-day pruning
    const histPath = path.join(tempDir, 'history.json');
    const histObj = JSON.parse(await fs.readFile(histPath, 'utf8'));
    histObj.events.push({
      id: 'sc:2:capture:2026-12-09T00:00:00Z:Karui->Ezomyte',
      league: 'sc',
      observed_at: '2026-12-09T00:00:00Z',
      captured: '2026-12-09T00:00:00Z',
      index: 2,
      type: 'capture',
      prev_faction: 'Karui',
      faction: 'Ezomyte',
    });
    await fs.writeFile(histPath, JSON.stringify(histObj, null, 2), 'utf8');

    // Run 2: SC castle #17 flips from Maraketh -> Ezomyte, HC fails (1 of 4)
    const prevHcRaw = await fs.readFile(path.join(tempDir, 'hc.json'), 'utf8');
    failHc = true;
    scData = makePayload({
      last_update: '2026-12-18T12:15:00Z',
      data: [
        scData.data[0],
        {
          ...scData.data[1],
          faction: 'Ezomyte',
          account: 'NewConqueror#7777',
          captured: '2026-12-18T12:10:00Z',
        },
        scData.data[2],
      ],
    });

    const r2 = await syncSnapshots({
      dataDir: tempDir,
      upstreamBase: `${stub.url}/`,
      now: () => nowMs,
      logger: silentLogger,
    });
    assert.deepEqual(r2.preserved, ['hc']);
    assert.equal(r2.failed.length, 1);
    assert.equal(r2.historyAdded, 1);
    assert.equal(r2.historyPruned, 1);

    // Prior valid hc.json untouched
    const afterHcRaw = await fs.readFile(path.join(tempDir, 'hc.json'), 'utf8');
    assert.equal(afterHcRaw, prevHcRaw);

    const histAfterR2 = JSON.parse(await fs.readFile(histPath, 'utf8'));
    assert.equal(histAfterR2.events.length, 1);
    assert.equal(histAfterR2.events[0].type, 'capture');
    assert.equal(histAfterR2.events[0].prev_faction, 'Maraketh');
    assert.equal(histAfterR2.events[0].faction, 'Ezomyte');

    // Run 3: idempotent rerun on unchanged data -> zero duplicate events
    failHc = false;
    const r3 = await syncSnapshots({
      dataDir: tempDir,
      upstreamBase: `${stub.url}/`,
      now: () => nowMs,
      logger: silentLogger,
    });
    assert.equal(r3.historyAdded, 0);
    assert.equal(r3.updated.length, 0);
    const histAfterR3 = JSON.parse(await fs.readFile(histPath, 'utf8'));
    assert.equal(histAfterR3.events.length, 1);
  } finally {
    await stub.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

// =========================================================================
// 5. public/war-room-core.mjs: asymmetric edges, sparse maps, unknown factions,
//    Frontline Weak Radar ordering, Chronology, XSS safety, RU plurals, hash
// =========================================================================

test('war-room-core normalizes asymmetric edges, ignores missing neighbors, and orders Frontline Weak Radar', () => {
  const castles = [
    {
      index: 10,
      block_x: 0,
      block_y: 0,
      captured: '2026-12-18T10:00:00Z',
      faction: 'Ezomyte',
      account: 'Alpha#1',
      relative_strength: 0.8,
      commanders: 20,
      adjacent_castle_indices: [25, 30, 40, 9999], // 9999 missing; 25/30/40 do NOT list 10 back!
      flags: {},
    },
    {
      index: 25,
      block_x: 1,
      block_y: 0,
      captured: '2026-12-18T11:00:00Z',
      faction: 'Maraketh',
      account: 'Beta#2',
      relative_strength: 0.12,
      commanders: 50,
      adjacent_castle_indices: [], // asymmetric!
      flags: {},
    },
    {
      index: 30,
      block_x: 2,
      block_y: 0,
      captured: '2026-12-18T12:00:00Z',
      faction: 'Karui',
      account: 'Gamma#3',
      relative_strength: 0.12,
      commanders: 5,
      adjacent_castle_indices: [], // asymmetric!
      flags: {},
    },
    {
      index: 40,
      block_x: 3,
      block_y: 0,
      captured: '2026-12-18T09:00:00Z',
      faction: 'Vaal', // unknown faction fallback
      account: 'Delta#4',
      relative_strength: 0.05,
      commanders: 100,
      adjacent_castle_indices: [10],
      flags: {},
    },
  ];

  const map = buildCastleIndex(castles);
  assert.equal(map.size, 4);
  assert.equal(map.get(25).account, 'Beta#2');
  assert.equal(map.get(0), undefined); // sparse lookup, never array index

  const { adjacency, edges } = normalizeAdjacency(map);

  // Symmetric normalization: 25 & 30 MUST see 10 as adjacent even though only 10 listed them!
  assert.equal(adjacency.get(10).has(9999), false);
  assert.equal(adjacency.get(10).has(25), true);
  assert.equal(adjacency.get(25).has(10), true);
  assert.equal(adjacency.get(30).has(10), true);

  // Deduplicated undirected edges: (10,25), (10,30), (10,40)
  assert.equal(edges.length, 3);

  // Frontline Weak Radar for Ezomyte: sorted by strength ASC, commanders ASC, index ASC -> 40 (0.05), 30 (0.12, cmd 5), 25 (0.12, cmd 50)
  const radar = computeFrontlineWeakRadar(map, adjacency, 'Ezomyte');
  assert.deepEqual(
    radar.map((t) => t.index),
    [40, 30, 25],
  );
  assert.equal(radar[0].vulnerable, true);

  // Unknown faction stats
  const stats = computeFactionStats(map);
  assert.equal(stats.total, 4);
  assert.equal(stats.unknownCount, 1);
  assert.deepEqual(stats.unknownFactions, ['Vaal']);
});

test('war-room-core chronology, XSS passthrough safety, warlords, RU pluralization, and hash parsing', () => {
  const xssAccount = '<img src=x onerror=alert(1)>#1337';
  const map = buildCastleIndex([
    {
      index: 5,
      block_x: 0,
      block_y: 1,
      captured: '2026-12-16T00:00:00Z',
      faction: 'Ezomyte',
      account: xssAccount,
      relative_strength: 0.4,
      commanders: 10,
      adjacent_castle_indices: [8],
      flags: {},
    },
    {
      index: 8,
      block_x: 1,
      block_y: 1,
      captured: '2026-12-18T12:00:00Z',
      faction: 'Ezomyte',
      account: xssAccount,
      relative_strength: 0.9,
      commanders: 25,
      adjacent_castle_indices: [5],
      flags: {},
    },
    {
      index: 12,
      block_x: 2,
      block_y: 1,
      captured: '2026-12-18T15:00:00Z',
      faction: 'Maraketh',
      account: '劍影無雙#4812',
      relative_strength: 0.5,
      commanders: 100,
      adjacent_castle_indices: [],
      flags: {},
    },
  ]);

  // XSS string passthrough (unmodified raw data, never injected into HTML)
  const foundXss = searchCastles(map, 'onerror');
  assert.equal(foundXss.length, 2);
  assert.equal(foundXss[0].account, xssAccount);

  // Unicode CJK & #index search
  assert.equal(searchCastles(map, '劍影')[0].index, 12);
  assert.equal(searchCastles(map, '#8')[0].index, 8);

  // Top warlords aggregation
  const warlords = computeTopWarlords(map);
  assert.equal(warlords[0].account, xssAccount);
  assert.equal(warlords[0].count, 2);
  assert.equal(warlords[0].totalCommanders, 35);

  // Recent sieges ordering
  const sieges = computeRecentSieges(map);
  assert.deepEqual(
    sieges.map((s) => s.index),
    [12, 8, 5],
  );

  // Chronology builder & filtering
  const chrono = buildChronology(map, { snapshots_recorded: { sc: 1 }, events: [] }, 'sc');
  assert.equal(chrono.mode, 'latest-capture');
  assert.equal(chrono.hasHistoryFlips, false);
  const filtered = filterCastlesAtTime(map, Date.parse('2026-12-18T12:00:00Z'));
  assert.equal(filtered.visibleIndices.has(5), true);
  assert.equal(filtered.visibleIndices.has(8), true);
  assert.equal(filtered.visibleIndices.has(12), false);

  // 3-form Russian pluralization via Intl.PluralRules('ru')
  const castleForms = (n) => pluralizeRu(n, 'замок', 'замка', 'замков');
  assert.equal(castleForms(1), 'замок');
  assert.equal(castleForms(2), 'замка');
  assert.equal(castleForms(5), 'замков');
  assert.equal(castleForms(11), 'замков');
  assert.equal(castleForms(21), 'замок');
  assert.equal(castleForms(22), 'замка');
  assert.equal(castleForms(25), 'замков');

  // Hash round-trip and malformed URI safety
  const encoded = serializeHashState({ league: 'hc', castle: 12, owner: '전설#9', faction: 'Karui' });
  const parsed = parseHashState(encoded);
  assert.deepEqual(parsed, { league: 'hc', castle: 12, owner: '전설#9', faction: 'Karui' });

  const malformed = parseHashState('#owner=%E0%A4%A&league=ssf&castle=8');
  assert.equal(malformed.league, 'ssf');
  assert.equal(malformed.castle, 8);
  assert.equal(malformed.owner, null);

  // Direct schema validator sanity check
  assert.equal(validateCastlePayload(makePayload()).ok, true);
  assert.equal(validateCastlePayload({ meta: {}, data: [] }).ok, false);
});

test('fetchLeagueWithFallback ignores AbortError and falls back to Snapshot only on real HTTP/network errors', async () => {
  const sample = makePayload();
  const seenUrls = [];

  // 1. AbortError must rethrow WITHOUT calling static snapshot fallback
  const abortErr = Object.assign(new Error('Aborted'), { name: 'AbortError' });
  await assert.rejects(
    () =>
      fetchLeagueWithFallback('hc', {
        fetchImpl: async (url) => {
          seenUrls.push(url);
          throw abortErr;
        },
      }),
    (err) => err && err.name === 'AbortError',
  );
  assert.deepEqual(seenUrls, ['./api/castles?league=hc']);

  // 2. HTTP 503 on /api/castles triggers static snapshot fallback
  seenUrls.length = 0;
  const fallbackResult = await fetchLeagueWithFallback('hc', {
    fetchImpl: async (url) => {
      seenUrls.push(url);
      if (url.startsWith('./api/castles')) {
        return new Response('unavailable', { status: 503 });
      }
      return new Response(JSON.stringify(sample), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    },
  });
  assert.equal(fallbackResult.source, 'snapshot');
  assert.equal(fallbackResult.isStale, false);
  assert.equal(fallbackResult.payload.data.length, 3);
  assert.deepEqual(seenUrls, ['./api/castles?league=hc', './data/hc.json']);
});
