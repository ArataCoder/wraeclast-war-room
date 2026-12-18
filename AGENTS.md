# AGENTS.md — Wraeclast War Room

## Role & Communication
- Act as **Tech Lead & Art Director** for `wraeclast-war-room`, a standalone Path of Exile 2 (*Conquerors of Wraeclast*) endgame castle war map.
- Communicate with the owner in concise **Russian**; write all code, comments, external agent prompts, and `README.md` in **English**.
- Maintain strict workspace isolation: never read, write, modify, or run `git` inside `C:\Users\Сашко\Desktop\AuroraCraft2`. Never run `git push` unless explicitly instructed.

## Technical Invariants
- **Zero-npm, Zero-Build Node.js 22 Native:** Zero `npm install`, zero build step, zero third-party runtime packages.
- **Pure Web-Standard Core:** Keep `lib/proxy-core.mjs` completely free of `node:*` imports so it runs identically in Node.js 22 (`server.mjs`) and Cloudflare Pages Functions (`functions/api/castles.js`) without `nodejs_compat`.
- **Dual-Mode Live + Static Fallback:** Prefer `/api/castles` and fall back to `public/data/<league>.json` only on real HTTP/network failures (never on `AbortError`), showing honest `Live` / `Snapshot` / `STALE` status badges.
- **XSS & Styling Discipline:** Render all untrusted GGG API strings (`account`, `flags`) strictly via `textContent` or Canvas `fillText` (never unsanitized `innerHTML`). Source all Canvas colors from CSS custom properties via `getComputedStyle`.

## Visual & UX Bar (Art Direction)
- **Authentic PoE 2 Gothic Cartography:** Present an atmospheric Atlas parchment & landmass backdrop with wrought-iron/aged-brass framing and locally cached Path of Exile 2 castle/faction iconography (**Ezomyte**, **Maraketh**, **Karui**) under `public/assets/`. Never ship generic circles on a flat black screen.
- **First-5-Second Player Clarity:** Always surface the game subtitle (`Path of Exile 2 · Conquerors of Wraeclast` / `Война за замки Атласа`), a compact collapsible map legend, zoom-adaptive collision-avoided labels (top Grand Citadels and weakest frontline targets), and authentic faction crests across HUD, Rail, and Dossier.
- **Responsive Default & Polish:** Open the Tactical Rail (`Radar` tab) by default at `>= 1360px` and collapse below `1360px` so `1280×800` stays roomy. Keep EN/RU copy crisp (natural Russian gaming terms like `Онлайн`, `Фронт`, `Сводка фронта`, 3-form plurals), zero `font-weight` hover shifts, and `outline-offset: 2px` focus rings on light fills.

## Mandatory Verification Gate
1. Run `node --check` on all modified `.js`/`.mjs` files and pass `node --test tests/verify.test.mjs` with zero skipped or weakened assertions.
2. Start `server.mjs` and confirm HTTP 200 on `/api/castles?league=sc` and every referenced file under `public/assets/` (zero 404s or broken images).
3. Run live browser visual QA (`deviceScaleFactor: 1`) at `1440×900` EN (default + interactive Dossier) and `1280×800` RU: verify zero console/page errors, `scrollWidth <= clientWidth`, non-overlapping panels and map labels, intact CJK/Hangul/Cyrillic accounts, and crisp PoE 2 art integration.
4. Stop `server.mjs` cleanly, confirm the port is released, and report raw test output, exit codes, and concrete per-frame observations before claiming done.
