// Pure shared domain logic for Wraeclast War Room (browser ESM + node --test).
// Zero DOM and zero node:* dependencies.

export const FACTIONS = Object.freeze(['Ezomyte', 'Maraketh', 'Karui']);
export const VULNERABLE_THRESHOLD = 0.15;
export const RECENT_CAPTURE_WINDOW_MS = 6 * 60 * 60 * 1000;

const ruPluralRules = new Intl.PluralRules('ru');

export function buildCastleIndex(castles) {
  const map = new Map();
  if (!Array.isArray(castles)) return map;
  for (const castle of castles) {
    if (castle && typeof castle.index === 'number' && Number.isFinite(castle.index)) {
      map.set(castle.index, castle);
    }
  }
  return map;
}

export function normalizeAdjacency(castleMap) {
  const adjacency = new Map();
  for (const index of castleMap.keys()) {
    adjacency.set(index, new Set());
  }

  for (const [index, castle] of castleMap.entries()) {
    const neighbors = Array.isArray(castle.adjacent_castle_indices)
      ? castle.adjacent_castle_indices
      : [];
    for (const neighborId of neighbors) {
      if (neighborId === index) continue;
      if (!castleMap.has(neighborId)) continue;
      adjacency.get(index).add(neighborId);
      adjacency.get(neighborId).add(index);
    }
  }

  const edgeMap = new Map();
  for (const [a, neighbors] of adjacency.entries()) {
    for (const b of neighbors) {
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const key = `${lo}:${hi}`;
      if (!edgeMap.has(key)) {
        const ca = castleMap.get(lo);
        const cb = castleMap.get(hi);
        edgeMap.set(key, {
          a: lo,
          b: hi,
          key,
          frontline: ca.faction !== cb.faction,
          factions: [ca.faction, cb.faction],
        });
      }
    }
  }

  const edges = [...edgeMap.values()].sort((e1, e2) => (e1.a - e2.a) || (e1.b - e2.b));
  return { adjacency, edges };
}

export function computeFactionStats(castleMap) {
  const counts = {};
  const commanders = {};
  const strengthSums = {};
  const unknownFactions = new Set();

  for (const faction of FACTIONS) {
    counts[faction] = 0;
    commanders[faction] = 0;
    strengthSums[faction] = 0;
  }

  let total = 0;
  let unknownCount = 0;

  for (const castle of castleMap.values()) {
    total += 1;
    const f = typeof castle.faction === 'string' && castle.faction ? castle.faction : 'Unknown';
    if (!Object.hasOwn(counts, f)) {
      counts[f] = 0;
      commanders[f] = 0;
      strengthSums[f] = 0;
    }
    if (!FACTIONS.includes(f)) {
      unknownCount += 1;
      unknownFactions.add(f);
    }
    counts[f] += 1;
    commanders[f] += Number.isFinite(castle.commanders) ? castle.commanders : 0;
    strengthSums[f] += Number.isFinite(castle.relative_strength) ? castle.relative_strength : 0;
  }

  const shares = {};
  const avgStrength = {};
  for (const f of Object.keys(counts)) {
    shares[f] = total > 0 ? counts[f] / total : 0;
    avgStrength[f] = counts[f] > 0 ? strengthSums[f] / counts[f] : 0;
  }

  return {
    total,
    counts,
    shares,
    commanders,
    avgStrength,
    unknownCount,
    unknownFactions: [...unknownFactions],
  };
}

export function computeFrontlineWeakRadar(castleMap, adjacency, myFaction) {
  const targets = [];
  if (!myFaction) return targets;

  for (const [index, castle] of castleMap.entries()) {
    if (castle.faction === myFaction) continue;
    const neighbors = adjacency.get(index);
    if (!neighbors || neighbors.size === 0) continue;

    const adjacentAllyIndices = [];
    for (const neighborId of neighbors) {
      const neighbor = castleMap.get(neighborId);
      if (neighbor && neighbor.faction === myFaction) {
        adjacentAllyIndices.push(neighborId);
      }
    }

    if (adjacentAllyIndices.length > 0) {
      adjacentAllyIndices.sort((x, y) => x - y);
      targets.push({
        castle,
        index,
        faction: castle.faction,
        relative_strength: castle.relative_strength,
        commanders: castle.commanders,
        vulnerable: castle.relative_strength < VULNERABLE_THRESHOLD,
        adjacentAllyIndices,
      });
    }
  }

  targets.sort(
    (a, b) =>
      (a.relative_strength - b.relative_strength) ||
      (a.commanders - b.commanders) ||
      (a.index - b.index),
  );

  return targets;
}

export function computeRecentSieges(castleMap, limit = 15) {
  const items = [];
  for (const castle of castleMap.values()) {
    const capturedMs = Date.parse(castle.captured);
    items.push({
      castle,
      index: castle.index,
      capturedMs: Number.isFinite(capturedMs) ? capturedMs : 0,
    });
  }

  items.sort((a, b) => (b.capturedMs - a.capturedMs) || (a.index - b.index));
  return items.slice(0, limit);
}

export function computeTopWarlords(castleMap, limit = 20) {
  const byAccount = new Map();

  for (const castle of castleMap.values()) {
    const account = typeof castle.account === 'string' ? castle.account.trim() : '';
    if (!account) continue;

    let entry = byAccount.get(account);
    if (!entry) {
      entry = {
        account,
        castles: [],
        count: 0,
        totalCommanders: 0,
        strengthSum: 0,
        factions: {},
      };
      byAccount.set(account, entry);
    }

    entry.castles.push(castle.index);
    entry.count += 1;
    entry.totalCommanders += Number.isFinite(castle.commanders) ? castle.commanders : 0;
    entry.strengthSum += Number.isFinite(castle.relative_strength) ? castle.relative_strength : 0;
    entry.factions[castle.faction] = (entry.factions[castle.faction] || 0) + 1;
  }

  const list = [...byAccount.values()].map((entry) => {
    entry.castles.sort((a, b) => a - b);
    let primaryFaction = 'Unknown';
    let bestCount = -1;
    for (const [f, cnt] of Object.entries(entry.factions)) {
      if (cnt > bestCount) {
        bestCount = cnt;
        primaryFaction = f;
      }
    }
    return {
      account: entry.account,
      castles: entry.castles,
      count: entry.count,
      totalCommanders: entry.totalCommanders,
      avgStrength: entry.count > 0 ? entry.strengthSum / entry.count : 0,
      primaryFaction,
      factions: entry.factions,
    };
  });

  list.sort(
    (a, b) =>
      (b.count - a.count) ||
      (b.totalCommanders - a.totalCommanders) ||
      a.account.localeCompare(b.account, 'en'),
  );

  return list.slice(0, limit);
}

export function buildChronology(castleMap, historyData, league) {
  const captureTimes = [];
  for (const castle of castleMap.values()) {
    const ms = Date.parse(castle.captured);
    if (Number.isFinite(ms)) {
      captureTimes.push(ms);
    }
  }
  captureTimes.sort((a, b) => a - b);

  const leagueEvents = Array.isArray(historyData?.events)
    ? historyData.events.filter((e) => e && e.league === league)
    : [];
  const flipEvents = leagueEvents.filter((e) => e.type === 'capture' || e.type === 'owner_change');
  const snapshotCount = Number(historyData?.snapshots_recorded?.[league]) || (castleMap.size > 0 ? 1 : 0);

  const uniqueTimestamps = [...new Set(captureTimes)];
  const minMs = uniqueTimestamps.length > 0 ? uniqueTimestamps[0] : 0;
  const maxMs = uniqueTimestamps.length > 0 ? uniqueTimestamps[uniqueTimestamps.length - 1] : 0;

  return {
    mode: 'latest-capture',
    timestamps: uniqueTimestamps,
    minMs,
    maxMs,
    snapshotCount,
    flipCount: flipEvents.length,
    hasHistoryFlips: snapshotCount > 1 && flipEvents.length > 0,
    events: leagueEvents,
  };
}

export function filterCastlesAtTime(castleMap, cutoffMs, recentWindowMs = RECENT_CAPTURE_WINDOW_MS) {
  const visibleIndices = new Set();
  const recentIndices = new Set();

  for (const [index, castle] of castleMap.entries()) {
    const ms = Date.parse(castle.captured);
    if (!Number.isFinite(ms) || ms <= cutoffMs) {
      visibleIndices.add(index);
      if (Number.isFinite(ms) && cutoffMs - ms <= recentWindowMs && cutoffMs - ms >= 0) {
        recentIndices.add(index);
      }
    }
  }

  return { visibleIndices, recentIndices };
}

export function searchCastles(castleMap, rawQuery) {
  const trimmed = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!trimmed) return [];

  const normalizedQuery = trimmed.normalize('NFKC').toLocaleLowerCase();
  const hashMatch = /^#(\d+)$/.exec(trimmed);
  const exactIndex = hashMatch ? Number(hashMatch[1]) : /^\d+$/.test(trimmed) ? Number(trimmed) : null;

  const matches = [];
  for (const castle of castleMap.values()) {
    if (exactIndex !== null && castle.index === exactIndex) {
      matches.push({ castle, rank: 0 });
      continue;
    }

    const accountNorm = String(castle.account || '').normalize('NFKC').toLocaleLowerCase();
    const factionNorm = String(castle.faction || '').normalize('NFKC').toLocaleLowerCase();
    const indexStr = `#${castle.index}`;

    if (accountNorm.includes(normalizedQuery)) {
      matches.push({ castle, rank: accountNorm.startsWith(normalizedQuery) ? 1 : 2 });
    } else if (indexStr.includes(normalizedQuery) || factionNorm.includes(normalizedQuery)) {
      matches.push({ castle, rank: 3 });
    }
  }

  matches.sort((a, b) => (a.rank - b.rank) || (a.castle.index - b.castle.index));
  return matches.map((m) => m.castle);
}

export function pluralizeRu(count, one, few, many) {
  const n = Math.abs(Math.trunc(Number(count) || 0));
  const category = ruPluralRules.select(n);
  if (category === 'one') return one;
  if (category === 'few') return few;
  return many;
}

export function formatRelativeAge(isoString, nowMs = Date.now(), locale = 'en') {
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) {
    return locale === 'ru' ? 'неизвестно' : 'unknown';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) {
    return locale === 'ru' ? 'только что' : 'just now';
  }
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    return locale === 'ru'
      ? `${mins} ${pluralizeRu(mins, 'минуту', 'минуты', 'минут')} назад`
      : `${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 48) {
    return locale === 'ru'
      ? `${hours} ${pluralizeRu(hours, 'час', 'часа', 'часов')} назад`
      : `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return locale === 'ru'
    ? `${days} ${pluralizeRu(days, 'день', 'дня', 'дней')} назад`
    : `${days}d ago`;
}

export function parseHashState(hashStr) {
  const state = {
    league: null,
    castle: null,
    owner: null,
    faction: null,
  };
  if (typeof hashStr !== 'string' || !hashStr) return state;
  const cleaned = hashStr.startsWith('#') ? hashStr.slice(1) : hashStr;
  if (!cleaned) return state;

  for (const part of cleaned.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const rawKey = eqIdx === -1 ? part : part.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? '' : part.slice(eqIdx + 1);
    let key;
    let val;
    try {
      key = decodeURIComponent(rawKey);
      val = decodeURIComponent(rawVal);
    } catch {
      continue;
    }
    if (!val) continue;
    if (key === 'league') {
      state.league = val;
    } else if (key === 'castle') {
      const n = Number(val);
      if (Number.isInteger(n) && n >= 0) state.castle = n;
    } else if (key === 'owner') {
      state.owner = val;
    } else if (key === 'faction') {
      state.faction = val;
    }
  }
  return state;
}

export function serializeHashState(state) {
  const parts = [];
  if (state.league) parts.push(`league=${encodeURIComponent(state.league)}`);
  if (state.castle !== null && state.castle !== undefined && Number.isInteger(state.castle)) {
    parts.push(`castle=${encodeURIComponent(String(state.castle))}`);
  }
  if (state.owner) parts.push(`owner=${encodeURIComponent(state.owner)}`);
  if (state.faction) parts.push(`faction=${encodeURIComponent(state.faction)}`);
  return parts.length > 0 ? `#${parts.join('&')}` : '';
}

export async function fetchLeagueWithFallback(
  slug,
  { refresh = false, signal, fetchImpl = (...args) => globalThis.fetch(...args) } = {},
) {
  const apiUrl = `./api/castles?league=${encodeURIComponent(slug)}${refresh ? '&refresh=1' : ''}`;

  try {
    const res = await fetchImpl(apiUrl, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`API HTTP ${res.status}`);
    }
    const xCache = (res.headers?.get?.('X-Cache') || '').toUpperCase();
    const cooldownSec = Number(res.headers?.get?.('X-Refresh-Cooldown') || 0);
    const json = await res.json();
    if (!json || !json.meta || !Array.isArray(json.data)) {
      throw new Error('Malformed API payload');
    }
    return {
      payload: json,
      source: 'live',
      isStale: xCache === 'STALE',
      cooldownSec,
    };
  } catch (err) {
    // Never fall back to static snapshot on intentional request cancellation.
    if (err && err.name === 'AbortError') {
      throw err;
    }

    const snapRes = await fetchImpl(`./data/${encodeURIComponent(slug)}.json`, {
      signal,
      cache: 'no-cache',
    });
    if (!snapRes.ok) {
      throw new Error(`Snapshot HTTP ${snapRes.status}`);
    }
    const snapJson = await snapRes.json();
    if (!snapJson || !snapJson.meta || !Array.isArray(snapJson.data)) {
      throw new Error('Malformed snapshot payload');
    }
    return {
      payload: snapJson,
      source: 'snapshot',
      isStale: false,
      cooldownSec: 0,
    };
  }
}
