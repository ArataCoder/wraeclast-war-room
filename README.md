# Wraeclast War Room

Zero-dependency, interactive dark obsidian political war map and live dataset tracker for **Path of Exile 2 (*Conquerors of Wraeclast*)** endgame castles. Built purely on **Node.js 22** native Web Standards — zero `npm install`, zero build step, deployable to both **GitHub Pages** (with automated 15-minute snapshot sync) and **Cloudflare Pages** (live edge proxy).

![Wraeclast War Room — Live PoE 2 Dark Obsidian Political War Map](./docs/preview.png)

## Features

- **Dark Obsidian Political Territory Map** — Deep obsidian sea (`#080A0D`) and carved-slate Wraeclast landmass (`#101318`) extracted via vector Marching Squares with jagged hand-inked coastlines, shore hachures, and inland mountain chevrons. Real half-plane clipped Voronoi fiefdom provinces tint each realm in muted heraldic pigments (**Ezomyte** antique gold, **Maraketh** cold slate-teal, **Karui** deep oxblood crimson), tracing sharp ember frontline borders directly along opposing province seams. Hover brightens a province; clicking any Warlord illuminates all provinces in their empire.
- **Spatial Orientation Without Clutter** — Unmistakable gilded **`(0, 0) Atlas Start`** origin star at bottom-center, quiet `N / E / S / W` (`С / В / Ю / З`) edge compass ticks, and human-readable Atlas bearings (`NE · 14 from Start` / `СВ · 14 от старта`) across Frontline Weak Radar rows, Castle Dossier headers, and hover tooltips.
- **Tiered Gothic Fortresses & Frameless Labels** — Pre-rasterized Watchtower (`<10`), Keep (`10–99`), and Grand Citadel (`100+`) sprites scaled by garrison commanders, thin radial `relative_strength` arcs, breached crimson rings + crossed-swords badges on `<15%` siege targets, and frameless dark-halo collision-avoided nameplates for top citadels (`9.6k`, `2.2k`) and weakest frontline targets.
- **All 4 PoE 2 1.0 Leagues with Balance Micro-Bars** — Strict server-side allowlist covering `SC`, `HC`, `SSF`, and `HC SSF` (`Conquerors of Wraeclast`), each league button showing live castle totals and a `2px` 3-faction balance micro-bar.
- **Floating War Ledger & Quiet Castle Dossier** — Collapsible left floating `War Ledger` (`Radar` / `Sieges` / `Warlords`, open by default at `>= 1360px`, collapsed `< 1360px`), right floating `Castle Dossier` with **1-click `Copy link`** (`✓ Copied`), Warlord empire highlighting, and clickable adjacent castles, plus a responsive bottom-left Map Key (expanded `>= 1360px`, collapsed 1-line pill `<= 1280px`).
- **Chronology Scrubber & Dual-Mode Resilience** — Scrub or play back real `captured` UTC timestamps with rolling 7-day `history.json` flips; prefers `/api/castles`, falls back to static `public/data/<league>.json` snapshots only on real network/HTTP failures (with `AbortController` race guards), honest `Live` / `Snapshot` / `STALE` badges, and full English & Russian UI (`Онлайн`, `Фронт`, `Сводка фронта`, 3-form Russian plurals via `Intl.PluralRules('ru')`).

## Quick Start (Local)

Requires **Node.js 22+**. No packages to install:

```bash
node server.mjs
```

Then open `http://127.0.0.1:4180` in your browser. Override the port with `PORT=8080 node server.mjs`.

## Sync Live Snapshots & Run Tests

```bash
# Refresh public/data/*.json + leagues-summary.json + 7-day history.json
node scripts/sync-snapshots.mjs

# Run automated verification suite
node --test tests/verify.test.mjs
```

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `/` | Focus search (opens War Ledger) |
| `F` | Toggle War Ledger |
| `R` | Reset camera to fit map |
| `L` | Switch language (`EN` / `RU`) |
| `Space` | Play / pause chronology |
| `Esc` | Close dossier, clear active filter, or close ledger |

## Deployment

### GitHub Pages (Static + Automated 15-Min Sync)
1. Enable **GitHub Pages** with source **GitHub Actions** in repository settings.
2. `.github/workflows/sync-castles.yml` runs every 15 minutes (`sync` job with `contents: write` updates `public/data/` only when changed; separate `deploy` job with `pages: write` and `id-token: write` publishes `public/`).
3. On GitHub Pages where `/api/castles` is absent, the frontend cleanly falls back to `public/data/<league>.json` with the `Snapshot` badge.

### Cloudflare Pages (Live Edge Proxy + Static Fallback)
1. Connect the repository to **Cloudflare Pages** with build output directory `public` and no build command.
2. `functions/api/castles.js` imports the pure Web-Standard `lib/proxy-core.mjs` (zero `node:*` imports, no `nodejs_compat` required) with 5-minute TTL caching, 20-second `?refresh=1` cooldown, single-flight coalescing, strict schema validation, and `X-Cache: HIT | MISS | STALE` fallback.

## Project Layout

- `AGENTS.md` — Project Tech-Lead & Art-Direction rulebook and verification gate.
- `lib/proxy-core.mjs` — Pure Web-Standard GGG upstream proxy, validator, cache, and single-flight coalescer.
- `server.mjs` — Hardened local Node.js 22 HTTP server (`127.0.0.1:4180`).
- `functions/api/castles.js` — Cloudflare Pages Function (`onRequestGet`) using `lib/proxy-core.mjs` and `caches.default`.
- `scripts/sync-snapshots.mjs` — Atomic, idempotent 4-league collector with 7-day rolling `history.json`.
- `public/war-room-core.mjs` — Shared pure domain logic (indexing, symmetric adjacency, Frontline Radar, Chronology, search, RU pluralization).
- `public/assets/poe2/` — Locally cached official Path of Exile 2 (*Conquerors of Wraeclast*) UI artwork (`poe2-crest.webp`, `conquerors-divider.webp`).
- `public/assets/icons/` & `public/assets/emblems.mjs` — Heraldic faction crests, siege breach badges, and CSS-token-driven pre-rasterized obsidian gothic fortress sprites.
- `public/map-canvas.js` — HiDPI 60 fps Canvas renderer with vector Marching-Squares coastlines and exact clipped Voronoi political provinces.
- `public/app.js`, `public/index.html`, `public/styles.css` — Interactive dark obsidian war table UI shell.
- `tests/verify.test.mjs` — Native `node --test` verification suite.

## Assets & Attribution

This is an unofficial, **non-commercial fan-made community tool** and is not affiliated with or endorsed by Grinding Gear Games.

- Official Path of Exile 2 assets cached locally under `public/assets/poe2/` (`poe2-crest.webp`, `conquerors-divider.webp`) were retrieved from the public [Path of Exile 2 Full Release — Conquerors of Wraeclast](https://pathofexile2.com/fullrelease#conquerors) web page and remain the intellectual property and trademarks of **Grinding Gear Games**.
- Live castle telemetry is sourced from Grinding Gear Games' public Endgame Castles API (`https://web.poecdn.com/api/endgame-castles/`).

## License

[MIT](./LICENSE) — Fan-made community tool; Path of Exile 2 is a trademark of Grinding Gear Games.
