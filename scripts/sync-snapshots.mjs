import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  LEAGUES,
  LEAGUE_SLUGS,
  UPSTREAM_BASE,
  UPSTREAM_TIMEOUT_MS,
  MAX_PAYLOAD_BYTES,
  buildUpstreamUrl,
  readBoundedUtf8,
  validateCastlePayload,
} from '../lib/proxy-core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DATA_DIR = path.resolve(__dirname, '..', 'public', 'data');
const RETENTION_DAYS = 7;
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
const STRENGTH_SHIFT_EPSILON = 0.05;

export async function writeJsonAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const content = `${JSON.stringify(data, null, 2)}\n`;
  const tempPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  try {
    await fs.writeFile(tempPath, content, 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function summarizeSnapshot(slug, payload) {
  const factionCounts = {};
  let totalCommanders = 0;
  let vulnerableCount = 0;
  for (const castle of payload.data) {
    factionCounts[castle.faction] = (factionCounts[castle.faction] || 0) + 1;
    totalCommanders += castle.commanders;
    if (castle.relative_strength < 0.15) {
      vulnerableCount += 1;
    }
  }
  return {
    slug,
    name: LEAGUES[slug],
    last_update: payload.meta.last_update,
    castle_count: payload.data.length,
    vulnerable_count: vulnerableCount,
    total_commanders: totalCommanders,
    factions: factionCounts,
  };
}

function diffLeagueSnapshots(slug, prevPayload, nextPayload) {
  if (!prevPayload || !Array.isArray(prevPayload.data)) {
    return [];
  }

  const prevMap = new Map(prevPayload.data.map((c) => [c.index, c]));
  const events = [];
  const observedAt = nextPayload.meta.last_update;

  for (const next of nextPayload.data) {
    const prev = prevMap.get(next.index);
    if (!prev) {
      events.push({
        id: `${slug}:${next.index}:discovered:${next.captured}:${next.faction}`,
        league: slug,
        observed_at: observedAt,
        captured: next.captured,
        index: next.index,
        block_x: next.block_x,
        block_y: next.block_y,
        type: 'discovered',
        prev_faction: null,
        faction: next.faction,
        prev_account: null,
        account: next.account,
        prev_strength: null,
        relative_strength: next.relative_strength,
        commanders: next.commanders,
      });
      continue;
    }

    if (prev.faction !== next.faction) {
      events.push({
        id: `${slug}:${next.index}:capture:${next.captured}:${prev.faction}->${next.faction}`,
        league: slug,
        observed_at: observedAt,
        captured: next.captured,
        index: next.index,
        block_x: next.block_x,
        block_y: next.block_y,
        type: 'capture',
        prev_faction: prev.faction,
        faction: next.faction,
        prev_account: prev.account,
        account: next.account,
        prev_strength: prev.relative_strength,
        relative_strength: next.relative_strength,
        commanders: next.commanders,
      });
      continue;
    }

    if (prev.account !== next.account || prev.captured !== next.captured) {
      events.push({
        id: `${slug}:${next.index}:owner:${next.captured}:${prev.account}->${next.account}`,
        league: slug,
        observed_at: observedAt,
        captured: next.captured,
        index: next.index,
        block_x: next.block_x,
        block_y: next.block_y,
        type: 'owner_change',
        prev_faction: prev.faction,
        faction: next.faction,
        prev_account: prev.account,
        account: next.account,
        prev_strength: prev.relative_strength,
        relative_strength: next.relative_strength,
        commanders: next.commanders,
      });
      continue;
    }

    if (
      prevPayload.meta?.last_update !== observedAt &&
      Math.abs(next.relative_strength - prev.relative_strength) >= STRENGTH_SHIFT_EPSILON
    ) {
      const fromStr = prev.relative_strength.toFixed(3);
      const toStr = next.relative_strength.toFixed(3);
      events.push({
        id: `${slug}:${next.index}:strength:${observedAt}:${fromStr}->${toStr}`,
        league: slug,
        observed_at: observedAt,
        captured: next.captured,
        index: next.index,
        block_x: next.block_x,
        block_y: next.block_y,
        type: 'strength_shift',
        prev_faction: prev.faction,
        faction: next.faction,
        prev_account: prev.account,
        account: next.account,
        prev_strength: prev.relative_strength,
        relative_strength: next.relative_strength,
        commanders: next.commanders,
      });
    }
  }

  return events;
}

function defaultHistory() {
  return {
    schema_version: 1,
    retention_days: RETENTION_DAYS,
    snapshots_recorded: { sc: 0, hc: 0, ssf: 0, hcssf: 0 },
    last_seen_update: {},
    events: [],
  };
}

export async function syncSnapshots(options = {}) {
  const {
    dataDir = DEFAULT_DATA_DIR,
    fetchImpl = (...args) => globalThis.fetch(...args),
    upstreamBase = UPSTREAM_BASE,
    timeoutMs = UPSTREAM_TIMEOUT_MS,
    maxBytes = MAX_PAYLOAD_BYTES,
    now = () => Date.now(),
    logger = console,
  } = options;

  await fs.mkdir(dataDir, { recursive: true });

  const historyPath = path.join(dataDir, 'history.json');
  const summaryPath = path.join(dataDir, 'leagues-summary.json');

  const rawHistory = await readJsonSafe(historyPath);
  const history =
    rawHistory && typeof rawHistory === 'object' && Array.isArray(rawHistory.events)
      ? {
          schema_version: 1,
          retention_days: RETENTION_DAYS,
          snapshots_recorded: {
            sc: 0,
            hc: 0,
            ssf: 0,
            hcssf: 0,
            ...(rawHistory.snapshots_recorded || {}),
          },
          last_seen_update: { ...(rawHistory.last_seen_update || {}) },
          events: [...rawHistory.events],
        }
      : defaultHistory();

  const existingEventIds = new Set(history.events.map((e) => e.id));
  const report = {
    updated: [],
    unchanged: [],
    failed: [],
    preserved: [],
    historyAdded: 0,
    historyPruned: 0,
  };

  const activeSnapshots = {};

  for (const slug of LEAGUE_SLUGS) {
    const filePath = path.join(dataDir, `${slug}.json`);
    const prevRaw = await readJsonSafe(filePath);
    const prevValid = prevRaw && validateCastlePayload(prevRaw).ok ? prevRaw : null;

    try {
      const url = buildUpstreamUrl(slug, upstreamBase);
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await readBoundedUtf8(res, maxBytes);
      const parsed = JSON.parse(text);
      const validation = validateCastlePayload(parsed);
      if (!validation.ok) {
        throw new Error(`Invalid payload: ${validation.reason}`);
      }

      const prevJson = prevValid ? JSON.stringify(prevValid) : null;
      const nextJson = JSON.stringify(parsed);

      if (prevJson !== nextJson) {
        await writeJsonAtomic(filePath, parsed);
        report.updated.push(slug);
      } else {
        report.unchanged.push(slug);
      }

      if (history.last_seen_update[slug] !== parsed.meta.last_update) {
        history.snapshots_recorded[slug] = (history.snapshots_recorded[slug] || 0) + 1;
        history.last_seen_update[slug] = parsed.meta.last_update;
      }

      const diffEvents = diffLeagueSnapshots(slug, prevValid, parsed);
      for (const evt of diffEvents) {
        if (!existingEventIds.has(evt.id)) {
          existingEventIds.add(evt.id);
          history.events.push(evt);
          report.historyAdded += 1;
        }
      }

      activeSnapshots[slug] = parsed;
    } catch (err) {
      report.failed.push({ slug, error: err?.message || String(err) });
      if (prevValid) {
        report.preserved.push(slug);
        activeSnapshots[slug] = prevValid;
        logger.warn?.(`[sync] ${slug} failed (${err?.message || err}); preserved previous snapshot`);
      } else {
        logger.error?.(`[sync] ${slug} failed (${err?.message || err}) with no prior snapshot`);
      }
    }
  }

  // Rolling 7-day history pruning.
  const cutoffMs = now() - RETENTION_MS;
  const beforePrune = history.events.length;
  history.events = history.events.filter((evt) => {
    const ts = Date.parse(evt.observed_at || evt.captured);
    return Number.isFinite(ts) && ts >= cutoffMs;
  });
  report.historyPruned = beforePrune - history.events.length;

  // Persist history only when created or changed to keep git diff clean on no-op runs.
  const prevHistoryComparable = rawHistory ? JSON.stringify(rawHistory) : null;
  const nextHistoryComparable = JSON.stringify(history);
  if (prevHistoryComparable !== nextHistoryComparable) {
    await writeJsonAtomic(historyPath, history);
  }

  // Build deterministic summary (no wall-clock churn when snapshots are identical).
  const leaguesSummary = {
    schema_version: 1,
    leagues: {},
  };
  for (const slug of LEAGUE_SLUGS) {
    if (activeSnapshots[slug]) {
      leaguesSummary.leagues[slug] = summarizeSnapshot(slug, activeSnapshots[slug]);
    }
  }
  const prevSummary = await readJsonSafe(summaryPath);
  if (JSON.stringify(prevSummary) !== JSON.stringify(leaguesSummary)) {
    await writeJsonAtomic(summaryPath, leaguesSummary);
  }

  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const report = await syncSnapshots();
  console.log(JSON.stringify(report, null, 2));
  if (report.failed.length === LEAGUE_SLUGS.length) {
    process.exitCode = 1;
  }
}
