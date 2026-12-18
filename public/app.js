// Interactive HUD Shell, Dual-Mode Fetcher & EN/RU Localization for Wraeclast War Room.
// Strictly renders all untrusted API strings via textContent or Canvas fillText (never innerHTML).

import {
  FACTIONS,
  VULNERABLE_THRESHOLD,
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
  formatRelativeAge,
  parseHashState,
  serializeHashState,
  fetchLeagueWithFallback,
} from './war-room-core.mjs';
import { WarMapCanvas } from './map-canvas.js';

const LEAGUE_SLUGS = ['sc', 'hc', 'ssf', 'hcssf'];
const WIDE_RAIL_BREAKPOINT = 1360;
const COLLAPSED_LEGEND_MAX_WIDTH = 1280;

const FACTION_ICON_SRC = Object.freeze({
  Ezomyte: './assets/icons/faction-ezomyte.svg',
  Maraketh: './assets/icons/faction-maraketh.svg',
  Karui: './assets/icons/faction-karui.svg',
  Unknown: './assets/icons/faction-unknown.svg',
});

const COMPASS_SECTORS = Object.freeze({
  en: ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'],
  ru: ['В', 'СВ', 'С', 'СЗ', 'З', 'ЮЗ', 'Ю', 'ЮВ'],
});

function getFactionIconSrc(faction) {
  return Object.hasOwn(FACTION_ICON_SRC, faction) ? FACTION_ICON_SRC[faction] : FACTION_ICON_SRC.Unknown;
}

function createFactionCrestEl(faction, extraClass = 'faction-crest-sm') {
  const img = document.createElement('img');
  img.className = `faction-crest ${extraClass}`.trim();
  img.src = getFactionIconSrc(faction);
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  img.width = 14;
  img.height = 14;
  return img;
}

function formatAtlasBearing(blockX, blockY, locale = 'en', compact = false) {
  const bx = Number(blockX) || 0;
  const by = Number(blockY) || 0;
  const dist = Math.round(Math.hypot(bx, by));
  if (dist === 0) {
    return locale === 'ru' ? 'Старт (0, 0)' : 'Atlas Start (0, 0)';
  }
  const rad = Math.atan2(by, bx); // +X = East, +Y = North
  const sectorIdx = ((Math.round(rad / (Math.PI / 4)) % 8) + 8) % 8;
  const dir = (COMPASS_SECTORS[locale] || COMPASS_SECTORS.en)[sectorIdx];
  if (compact) {
    return `${dir} · ${dist}`;
  }
  return locale === 'ru' ? `${dir} · ${dist} от старта` : `${dir} · ${dist} from Start`;
}

const I18N = {
  en: {
    brand: 'Wraeclast War Room',
    brandSubtitle: 'Path of Exile 2 · Conquerors of Wraeclast',
    canvasAria: 'Interactive Wraeclast Castle War Map',
    sourceLive: 'Live',
    sourceSnapshot: 'Snapshot',
    sourceError: 'Offline',
    stale: 'STALE',
    refresh: 'Refresh',
    refreshing: 'Syncing…',
    tactical: 'Ledger',
    reset: 'Reset',
    railHeading: 'War Ledger',
    searchPlaceholder: 'Search account or #index (/)',
    tabRadar: 'Radar',
    tabSieges: 'Sieges',
    tabWarlords: 'Warlords',
    myFaction: 'My Faction',
    legendHeading: 'Map Key',
    legendSizeK: 'Fortress',
    legendSizeV: '— <10 / 10–99 / 100+ cmd',
    legendVulnK: 'Breached',
    legendVulnV: '— Vulnerable (<15% target)',
    legendFrontK: 'Frontline',
    legendFrontV: '— Opposing realm border',
    legendClickK: '(0,0) Start',
    legendClickV: '— Atlas origin · click castle',
    dossierCastle: (idx) => `Castle #${idx}`,
    copyLink: 'Copy link',
    copiedLink: '✓ Copied',
    warlord: 'Warlord',
    garrisonStrength: 'Garrison Strength',
    commanders: 'Commanders',
    captured: 'Captured',
    flags: 'Flags',
    adjacentCastles: 'Adjacent Castles',
    ally: 'Ally',
    enemy: 'Enemy',
    vulnerableTag: 'Vulnerable (<15%)',
    recentTag: 'Recent (<6h)',
    chronoTitle: 'Latest-capture chronology',
    chronoPartial: (snaps) =>
      snaps <= 1 ? '1 snapshot · tracking flips' : `${snaps} snapshots · 0 flips yet`,
    chronoFlips: (flips, snaps) =>
      `${flips} ${flips === 1 ? 'flip' : 'flips'} · ${snaps} ${snaps === 1 ? 'snapshot' : 'snapshots'}`,
    loadingTitle: 'Charting Wraeclast…',
    loadingCopy: 'Retrieving endgame castle positions.',
    errorTitle: 'War Table Unreachable',
    errorCopy: 'Live API and local snapshots could not be loaded.',
    retry: 'Retry',
    emptySearch: 'No castles match this search.',
    emptyRadar: 'No enemy frontline targets bordering this faction.',
    emptySieges: 'No siege records in this league yet.',
    emptyWarlords: 'No active warlords recorded.',
    noNeighbors: 'Isolated bastion (no mapped links).',
    filterOwner: (name) => `Owner: ${name}`,
    filterFaction: (name) => `Faction: ${name}`,
    alliesBorder: (n) => (n === 1 ? '1 ally border' : `${n} ally borders`),
    castlesCount: (n) => (n === 1 ? '1 castle' : `${n} castles`),
    cmdShort: (n) => `${n} cmd`,
    strShort: (pct) => `STR ${pct}`,
    factions: {
      Ezomyte: 'Ezomyte',
      Maraketh: 'Maraketh',
      Karui: 'Karui',
      Unknown: 'Unknown',
    },
    langToggleNext: 'RU',
  },
  ru: {
    brand: 'Штаб Рэкласта',
    brandSubtitle: 'Path of Exile 2 · Война за замки Атласа',
    canvasAria: 'Интерактивная карта войны за замки Атласа Path of Exile 2',
    sourceLive: 'Онлайн',
    sourceSnapshot: 'Снимок',
    sourceError: 'Офлайн',
    stale: 'Устарели',
    refresh: 'Обновить',
    refreshing: 'Загрузка…',
    tactical: 'Фронт',
    reset: 'Обзор',
    railHeading: 'Сводка фронта',
    searchPlaceholder: 'Игрок или #замка (/)',
    tabRadar: 'Радар',
    tabSieges: 'Осады',
    tabWarlords: 'Лидеры',
    myFaction: 'Моя фракция',
    legendHeading: 'Легенда карты',
    legendSizeK: 'Крепость',
    legendSizeV: '— <10 / 10–99 / 100+ ком.',
    legendVulnK: 'Пробой',
    legendVulnV: '— уязвим (<15%)',
    legendFrontK: 'Фронт',
    legendFrontV: '— граница вражеских земель',
    legendClickK: '(0,0) Старт',
    legendClickV: '— центр Атласа · клик по замку',
    dossierCastle: (idx) => `Замок #${idx}`,
    copyLink: 'Ссылка',
    copiedLink: '✓ Скопировано',
    warlord: 'Владелец',
    garrisonStrength: 'Сила гарнизона',
    commanders: 'Командиры',
    captured: 'Захвачен',
    flags: 'Флаги',
    adjacentCastles: 'Соседние замки',
    ally: 'Союзник',
    enemy: 'Враг',
    vulnerableTag: 'Уязвим (<15%)',
    recentTag: 'Недавно (<6ч)',
    chronoTitle: 'Хронология захватов',
    chronoPartial: (snaps) =>
      snaps <= 1
        ? '1 снимок · ждём смены'
        : `${snaps} ${pluralizeRu(snaps, 'снимок', 'снимка', 'снимков')} · смен пока нет`,
    chronoFlips: (flips, snaps) =>
      `${flips} ${pluralizeRu(flips, 'смена', 'смены', 'смен')} · ${snaps} ${pluralizeRu(snaps, 'снимок', 'снимка', 'снимков')}`,
    loadingTitle: 'Загрузка карты Рэкласта…',
    loadingCopy: 'Получаем актуальные позиции замков.',
    errorTitle: 'Нет связи с картой',
    errorCopy: 'Не удалось загрузить ни живой API, ни локальные снимки.',
    retry: 'Повторить',
    emptySearch: 'По запросу замки не найдены.',
    emptyRadar: 'Нет вражеских целей на границе этой фракции.',
    emptySieges: 'В этой лиге пока нет записей осад.',
    emptyWarlords: 'Владельцы пока не найдены.',
    noNeighbors: 'Изолированный замок (нет связей).',
    filterOwner: (name) => `Игрок: ${name}`,
    filterFaction: (name) => `Фракция: ${name}`,
    alliesBorder: (n) => `${n} ${pluralizeRu(n, 'союзный рубеж', 'союзных рубежа', 'союзных рубежей')}`,
    castlesCount: (n) => `${n} ${pluralizeRu(n, 'замок', 'замка', 'замков')}`,
    cmdShort: (n) => `${n} ком.`,
    strShort: (pct) => `СИЛА ${pct}`,
    factions: {
      Ezomyte: 'Эзомиты',
      Maraketh: 'Маракеты',
      Karui: 'Каруи',
      Unknown: 'Прочие',
    },
    langToggleNext: 'EN',
  },
};

function formatUtcCompact(isoOrMs) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

function formatPct(val) {
  const clamped = Math.max(0, Math.min(1, Number(val) || 0));
  return `${(clamped * 100).toFixed(1)}%`;
}

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand when clipboard permission is denied on HTTP loopback
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

class WarRoomApp {
  constructor() {
    this.dom = {
      warTable: document.getElementById('war-table'),
      canvas: document.getElementById('war-canvas'),
      brandTitle: document.getElementById('brand-title'),
      brandSubtitle: document.getElementById('brand-subtitle'),
      leagueBtns: [...document.querySelectorAll('.league-btn')],
      territorySegments: [...document.querySelectorAll('.territory-segment')],
      factionChips: [...document.querySelectorAll('.faction-chip')],
      sourceBadge: document.getElementById('source-badge'),
      sourceBadgeText: document.getElementById('source-badge-text'),
      staleBadge: document.getElementById('stale-badge'),
      updateAge: document.getElementById('update-age'),
      refreshBtn: document.getElementById('refresh-btn'),
      refreshBtnText: document.getElementById('refresh-btn-text'),
      langToggle: document.getElementById('lang-toggle'),

      mapDockLeft: document.getElementById('map-dock-left'),
      railToggleBtn: document.getElementById('rail-toggle-btn'),
      railToggleText: document.getElementById('rail-toggle-text'),
      resetCameraBtn: document.getElementById('reset-camera-btn'),
      resetCameraText: document.getElementById('reset-camera-text'),
      activeFilterPill: document.getElementById('active-filter-pill'),
      activeFilterText: document.getElementById('active-filter-text'),
      activeFilterClear: document.getElementById('active-filter-clear'),
      zoomInBtn: document.getElementById('zoom-in-btn'),
      zoomOutBtn: document.getElementById('zoom-out-btn'),

      rail: document.getElementById('tactical-rail'),
      railHeading: document.getElementById('rail-heading'),
      railCloseBtn: document.getElementById('rail-close-btn'),
      searchInput: document.getElementById('search-input'),
      searchClearBtn: document.getElementById('search-clear-btn'),
      railTabs: [...document.querySelectorAll('.rail-tab')],
      radarControls: document.getElementById('radar-controls'),
      myFactionLabel: document.getElementById('my-faction-label'),
      radarFactionBtns: [...document.querySelectorAll('.faction-pick')],
      railList: document.getElementById('rail-list'),
      railEmpty: document.getElementById('rail-empty'),

      legend: document.getElementById('map-legend'),
      legendToggleBtn: document.getElementById('legend-toggle-btn'),
      legendHeading: document.getElementById('legend-heading'),
      legendSizeK: document.getElementById('legend-size-k'),
      legendSizeV: document.getElementById('legend-size-v'),
      legendVulnK: document.getElementById('legend-vuln-k'),
      legendVulnV: document.getElementById('legend-vuln-v'),
      legendFrontK: document.getElementById('legend-front-k'),
      legendFrontV: document.getElementById('legend-front-v'),
      legendClickK: document.getElementById('legend-click-k'),
      legendClickV: document.getElementById('legend-click-v'),

      dossier: document.getElementById('castle-dossier'),
      dossierFactionCrest: document.getElementById('dossier-faction-crest'),
      dossierTitle: document.getElementById('dossier-title'),
      dossierBearing: document.getElementById('dossier-bearing'),
      dossierCoords: document.getElementById('dossier-coords'),
      dossierCopyBtn: document.getElementById('dossier-copy-btn'),
      dossierCopyText: document.getElementById('dossier-copy-text'),
      dossierCloseBtn: document.getElementById('dossier-close-btn'),
      dossierBadges: document.getElementById('dossier-badges'),
      dossierOwnerLabel: document.getElementById('dossier-owner-label'),
      dossierOwnerBtn: document.getElementById('dossier-owner-btn'),
      dossierOwnerName: document.getElementById('dossier-owner-name'),
      dossierOwnerEmpire: document.getElementById('dossier-owner-empire'),
      dossierStrengthLabel: document.getElementById('dossier-strength-label'),
      dossierStrengthPct: document.getElementById('dossier-strength-pct'),
      dossierStrengthFill: document.getElementById('dossier-strength-fill'),
      dossierCmdLabel: document.getElementById('dossier-cmd-label'),
      dossierCmdVal: document.getElementById('dossier-cmd-val'),
      dossierCapturedLabel: document.getElementById('dossier-captured-label'),
      dossierCapturedRel: document.getElementById('dossier-captured-rel'),
      dossierCapturedUtc: document.getElementById('dossier-captured-utc'),
      dossierFlagsSection: document.getElementById('dossier-flags-section'),
      dossierFlagsLabel: document.getElementById('dossier-flags-label'),
      dossierFlagsList: document.getElementById('dossier-flags-list'),
      dossierNeighborsLabel: document.getElementById('dossier-neighbors-label'),
      dossierNeighborsList: document.getElementById('dossier-neighbors-list'),

      chronoPill: document.getElementById('chronology-pill'),
      chronoPlayBtn: document.getElementById('chrono-play-btn'),
      chronoPlayIcon: document.getElementById('chrono-play-icon'),
      chronoTitle: document.getElementById('chrono-title'),
      chronoSub: document.getElementById('chrono-sub'),
      chronoSlider: document.getElementById('chrono-slider'),
      chronoDate: document.getElementById('chrono-date'),
      chronoCount: document.getElementById('chrono-count'),

      tooltip: document.getElementById('map-tooltip'),
      tooltipId: document.getElementById('tooltip-id'),
      tooltipFaction: document.getElementById('tooltip-faction'),
      tooltipOwner: document.getElementById('tooltip-owner'),
      tooltipBearing: document.getElementById('tooltip-bearing'),
      tooltipStats: document.getElementById('tooltip-stats'),

      overlay: document.getElementById('state-overlay'),
      stateHeading: document.getElementById('state-heading'),
      stateCopy: document.getElementById('state-copy'),
      stateRetryBtn: document.getElementById('state-retry-btn'),
    };

    const initialHash = parseHashState(window.location.hash);
    const defaultRailOpen = window.innerWidth >= WIDE_RAIL_BREAKPOINT;
    const defaultLegendCollapsed = window.innerWidth <= COLLAPSED_LEGEND_MAX_WIDTH;

    this.state = {
      locale: 'en',
      league: LEAGUE_SLUGS.includes(initialHash.league) ? initialHash.league : 'sc',
      source: 'live',
      isStale: false,
      isFetching: false,
      refreshCooldownUntil: 0,
      lastUpdate: '',
      castleMap: new Map(),
      adjacency: new Map(),
      edges: [],
      leagueSummaries: {},
      historyData: null,
      chronology: null,
      chronoCutoffMs: null,
      chronoPlaying: false,
      railOpen: defaultRailOpen,
      legendCollapsed: defaultLegendCollapsed,
      activeTab: 'radar',
      myFaction: 'Ezomyte',
      searchQuery: '',
      selectedCastle: initialHash.castle,
      filterFaction: initialHash.faction,
      filterOwner: initialHash.owner,
      radarHighlightIndex: null,
    };

    this.lastDossierTrigger = null;
    this.latestRequestId = 0;
    this.activeController = null;
    this.chronoTimer = null;
    this.cooldownTimer = null;
    this.copyFeedbackTimer = null;
    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    this.map = new WarMapCanvas(this.dom.canvas, {
      onHover: (index, clientX, clientY) => this.handleCanvasHover(index, clientX, clientY),
      onSelect: (index, triggerEl) => {
        if (index === null) {
          if (this.state.selectedCastle !== null) {
            this.closeDossier();
          }
        } else {
          this.selectCastle(index, { fly: false, triggerEl });
        }
      },
    });

    this.bindUiEvents();
    this.prewarmFactionIcons();
    this.setRailOpen(defaultRailOpen);
    this.setLegendCollapsed(defaultLegendCollapsed);
    this.applyTranslations();
    this.syncLeagueButtons();
    this.loadLeagueSummaries();
    this.loadHistory();
    this.loadLeague(this.state.league, { initialLoad: true });
  }

  prewarmFactionIcons() {
    for (const src of Object.values(FACTION_ICON_SRC)) {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    }
  }

  t() {
    return I18N[this.state.locale] || I18N.en;
  }

  factionName(faction) {
    const dict = this.t().factions;
    return Object.hasOwn(dict, faction) ? dict[faction] : faction || dict.Unknown;
  }

  computeHudInsets() {
    return {
      left: this.state.railOpen ? 294 : 16,
      right: this.state.selectedCastle !== null ? 318 : 16,
      top: 52,
      bottom: 64,
      legendOpen: !this.state.legendCollapsed,
    };
  }

  async loadLeagueSummaries() {
    try {
      const res = await fetch('./data/leagues-summary.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const json = await res.json();
      if (json && typeof json.leagues === 'object' && json.leagues !== null) {
        for (const slug of LEAGUE_SLUGS) {
          const entry = json.leagues[slug];
          if (entry && !this.state.leagueSummaries[slug]) {
            this.state.leagueSummaries[slug] = {
              total: Number(entry.castle_count) || 0,
              factions: entry.factions || {},
            };
          }
        }
        this.renderLeagueMicrobars();
      }
    } catch {
      // Optional static league summary; active league always updates live micro-bar.
    }
  }

  renderLeagueMicrobars() {
    for (const slug of LEAGUE_SLUGS) {
      const summary = this.state.leagueSummaries[slug];
      if (!summary) continue;

      const countEl = document.querySelector(`[data-league-count="${slug}"]`);
      if (countEl) {
        countEl.textContent = String(summary.total);
      }

      const barEl = document.querySelector(`[data-league-bar="${slug}"]`);
      if (barEl && summary.total > 0) {
        for (const faction of FACTIONS) {
          const seg = barEl.querySelector(`[data-faction="${faction}"]`);
          if (seg) {
            const cnt = Number(summary.factions[faction]) || 0;
            seg.style.width = `${((cnt / summary.total) * 100).toFixed(1)}%`;
          }
        }
      }
    }
  }

  async loadHistory() {
    try {
      const res = await fetch('./data/history.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const json = await res.json();
      if (json && typeof json === 'object' && Array.isArray(json.events)) {
        this.state.historyData = json;
        if (this.state.castleMap.size > 0) {
          this.rebuildChronology(false);
        }
      }
    } catch {
      // Optional history file.
    }
  }

  async loadLeague(slug, { refresh = false, initialLoad = false } = {}) {
    if (!LEAGUE_SLUGS.includes(slug)) return;

    this.latestRequestId += 1;
    const reqId = this.latestRequestId;

    if (this.activeController) {
      this.activeController.abort();
    }
    const controller = new AbortController();
    this.activeController = controller;

    this.state.league = slug;
    this.state.isFetching = true;
    this.syncLeagueButtons();
    this.updateRefreshButton();

    if (this.state.castleMap.size === 0 || initialLoad) {
      this.showOverlay('loading');
    }

    let fetched;
    try {
      fetched = await fetchLeagueWithFallback(slug, {
        refresh,
        signal: controller.signal,
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return;
      }
      if (reqId !== this.latestRequestId) return;
      this.state.isFetching = false;
      this.state.source = 'error';
      this.state.isStale = false;
      this.updateSourceBadges();
      this.updateRefreshButton();
      this.showOverlay('error');
      return;
    }

    if (reqId !== this.latestRequestId) return;

    const { payload, source, isStale, cooldownSec } = fetched;
    if (cooldownSec > 0) {
      this.startCooldownTimer(cooldownSec * 1000);
    } else if (refresh && source === 'live') {
      this.startCooldownTimer(20_000);
    }

    this.state.isFetching = false;
    this.state.source = source;
    this.state.isStale = isStale;
    this.state.lastUpdate = payload.meta.last_update || '';

    const castleMap = buildCastleIndex(payload.data);
    const { adjacency, edges } = normalizeAdjacency(castleMap);

    this.state.castleMap = castleMap;
    this.state.adjacency = adjacency;
    this.state.edges = edges;
    this.state.radarHighlightIndex = null;

    // Live-update this league's Top Bar micro-bar & count
    const stats = computeFactionStats(castleMap);
    this.state.leagueSummaries[slug] = {
      total: stats.total,
      factions: stats.counts,
    };
    this.renderLeagueMicrobars();

    if (this.state.selectedCastle !== null && !castleMap.has(this.state.selectedCastle)) {
      this.state.selectedCastle = null;
    }

    this.hideOverlay();
    this.stopChronologyPlayback();
    this.rebuildChronology(true);

    this.syncMapState();
    this.map.setData({ castleMap, edges, adjacency });
    this.map.fitBounds(!initialLoad);

    this.updateSourceBadges();
    this.updateRefreshButton();
    this.renderTerritoryBar();
    this.renderActiveFilterPill();
    this.renderRail();

    if (this.state.selectedCastle !== null && castleMap.has(this.state.selectedCastle)) {
      this.renderDossier(this.state.selectedCastle);
      this.dom.dossier.dataset.open = 'true';
    } else {
      this.dom.dossier.dataset.open = 'false';
    }

    this.syncMapState();
    this.syncHash();
  }

  startCooldownTimer(durationMs) {
    this.state.refreshCooldownUntil = Date.now() + durationMs;
    if (this.cooldownTimer) clearInterval(this.cooldownTimer);
    this.updateRefreshButton();
    this.cooldownTimer = setInterval(() => {
      if (Date.now() >= this.state.refreshCooldownUntil) {
        clearInterval(this.cooldownTimer);
        this.cooldownTimer = null;
        this.state.refreshCooldownUntil = 0;
      }
      this.updateRefreshButton();
    }, 1000);
  }

  updateRefreshButton() {
    const tr = this.t();
    const remainSec = Math.max(0, Math.ceil((this.state.refreshCooldownUntil - Date.now()) / 1000));
    const disabled = this.state.isFetching || remainSec > 0;
    this.dom.refreshBtn.disabled = disabled;
    if (this.state.isFetching) {
      this.dom.refreshBtnText.textContent = tr.refreshing;
    } else if (remainSec > 0) {
      this.dom.refreshBtnText.textContent = `${tr.refresh} (${remainSec}s)`;
    } else {
      this.dom.refreshBtnText.textContent = tr.refresh;
    }
  }

  updateSourceBadges() {
    const tr = this.t();
    this.dom.sourceBadge.dataset.source = this.state.source;
    this.dom.sourceBadgeText.textContent =
      this.state.source === 'live'
        ? tr.sourceLive
        : this.state.source === 'snapshot'
          ? tr.sourceSnapshot
          : tr.sourceError;

    this.dom.staleBadge.hidden = !this.state.isStale;
    this.dom.staleBadge.textContent = tr.stale;

    if (this.state.lastUpdate) {
      this.dom.updateAge.textContent = formatRelativeAge(
        this.state.lastUpdate,
        Date.now(),
        this.state.locale,
      );
      this.dom.updateAge.title = formatUtcCompact(this.state.lastUpdate);
    } else {
      this.dom.updateAge.textContent = '—';
      this.dom.updateAge.title = '';
    }
  }

  showOverlay(kind) {
    const tr = this.t();
    this.dom.overlay.hidden = false;
    if (kind === 'loading') {
      this.dom.stateHeading.textContent = tr.loadingTitle;
      this.dom.stateCopy.textContent = tr.loadingCopy;
      this.dom.stateRetryBtn.hidden = true;
    } else {
      this.dom.stateHeading.textContent = tr.errorTitle;
      this.dom.stateCopy.textContent = tr.errorCopy;
      this.dom.stateRetryBtn.hidden = false;
      this.dom.stateRetryBtn.textContent = tr.retry;
    }
  }

  hideOverlay() {
    this.dom.overlay.hidden = true;
  }

  syncLeagueButtons() {
    for (const btn of this.dom.leagueBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.league === this.state.league));
    }
  }

  renderTerritoryBar() {
    const stats = computeFactionStats(this.state.castleMap);
    const active = this.state.filterFaction;

    for (const seg of this.dom.territorySegments) {
      const f = seg.dataset.faction;
      const share = stats.shares[f] || 0;
      seg.style.width = `${(share * 100).toFixed(2)}%`;
      seg.classList.toggle('is-dimmed', Boolean(active && active !== f));
      seg.title = `${this.factionName(f)}: ${stats.counts[f] || 0} (${(share * 100).toFixed(1)}%)`;
    }

    for (const chip of this.dom.factionChips) {
      const f = chip.dataset.faction;
      chip.setAttribute('aria-pressed', String(active === f));
      chip.classList.toggle('is-dimmed', Boolean(active && active !== f));
      const countEl = chip.querySelector(`[data-faction-count="${f}"]`);
      if (countEl) {
        countEl.textContent = String(stats.counts[f] || 0);
      }
    }
  }

  renderActiveFilterPill() {
    const tr = this.t();
    if (this.state.filterOwner) {
      this.dom.activeFilterPill.hidden = false;
      this.dom.activeFilterText.textContent = tr.filterOwner(this.state.filterOwner);
      this.dom.activeFilterText.title = this.state.filterOwner;
    } else if (this.state.filterFaction) {
      this.dom.activeFilterPill.hidden = false;
      this.dom.activeFilterText.textContent = tr.filterFaction(
        this.factionName(this.state.filterFaction),
      );
      this.dom.activeFilterText.title = this.factionName(this.state.filterFaction);
    } else {
      this.dom.activeFilterPill.hidden = true;
      this.dom.activeFilterText.textContent = '';
    }
  }

  rebuildChronology(resetToLatest) {
    const chrono = buildChronology(this.state.castleMap, this.state.historyData, this.state.league);
    this.state.chronology = chrono;

    if (resetToLatest || this.state.chronoCutoffMs === null) {
      this.state.chronoCutoffMs = chrono.maxMs;
    }

    const totalSteps = Math.max(0, chrono.timestamps.length - 1);
    this.dom.chronoSlider.min = '0';
    this.dom.chronoSlider.max = String(totalSteps);
    this.dom.chronoSlider.disabled = totalSteps === 0;
    this.dom.chronoPlayBtn.disabled = totalSteps === 0;

    if (resetToLatest) {
      this.dom.chronoSlider.value = String(totalSteps);
    }

    this.updateChronologyUI();
  }

  updateChronologyUI() {
    const tr = this.t();
    const chrono = this.state.chronology;
    if (!chrono) return;

    this.dom.chronoTitle.textContent = tr.chronoTitle;
    this.dom.chronoSub.textContent = chrono.hasHistoryFlips
      ? tr.chronoFlips(chrono.flipCount, chrono.snapshotCount)
      : tr.chronoPartial(chrono.snapshotCount);

    const cutoff = this.state.chronoCutoffMs ?? chrono.maxMs;
    const { visibleIndices, recentIndices } = filterCastlesAtTime(this.state.castleMap, cutoff);

    this.dom.chronoDate.textContent = cutoff ? formatUtcCompact(cutoff) : '—';
    this.dom.chronoCount.textContent = `${visibleIndices.size}/${this.state.castleMap.size}`;

    this.dom.chronoPlayIcon.replaceChildren();
    if (this.state.chronoPlaying) {
      const r1 = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r1.setAttribute('x', '2');
      r1.setAttribute('y', '1.5');
      r1.setAttribute('width', '2.8');
      r1.setAttribute('height', '9');
      const r2 = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r2.setAttribute('x', '7.2');
      r2.setAttribute('y', '1.5');
      r2.setAttribute('width', '2.8');
      r2.setAttribute('height', '9');
      this.dom.chronoPlayIcon.append(r1, r2);
    } else {
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      poly.setAttribute('points', '2.5,1.5 10.5,6 2.5,10.5');
      this.dom.chronoPlayIcon.append(poly);
    }

    const isAtLatest = cutoff >= chrono.maxMs;
    this.map.setVisualState({
      visibleIndices: isAtLatest ? null : visibleIndices,
      recentIndices,
    });
  }

  toggleChronologyPlayback() {
    const chrono = this.state.chronology;
    if (!chrono || chrono.timestamps.length <= 1) return;

    if (this.state.chronoPlaying) {
      this.stopChronologyPlayback();
      return;
    }

    const maxStep = chrono.timestamps.length - 1;
    if (Number(this.dom.chronoSlider.value) >= maxStep) {
      this.dom.chronoSlider.value = '0';
      this.state.chronoCutoffMs = chrono.timestamps[0];
    }

    this.state.chronoPlaying = true;
    this.updateChronologyUI();

    const stepIntervalMs = this.reducedMotionQuery.matches ? 420 : 180;
    this.chronoTimer = setInterval(() => {
      const nextStep = Number(this.dom.chronoSlider.value) + 1;
      if (nextStep >= chrono.timestamps.length) {
        this.stopChronologyPlayback();
        return;
      }
      this.dom.chronoSlider.value = String(nextStep);
      this.state.chronoCutoffMs = chrono.timestamps[nextStep];
      this.updateChronologyUI();
    }, stepIntervalMs);
  }

  stopChronologyPlayback() {
    if (this.chronoTimer) {
      clearInterval(this.chronoTimer);
      this.chronoTimer = null;
    }
    if (this.state.chronoPlaying) {
      this.state.chronoPlaying = false;
      this.updateChronologyUI();
    }
  }

  setRailOpen(open) {
    this.state.railOpen = open;
    this.dom.rail.dataset.open = String(open);
    this.dom.mapDockLeft.classList.toggle('is-rail-open', open);
    this.dom.railToggleBtn.setAttribute('aria-expanded', String(open));
    this.syncMapState();
  }

  setLegendCollapsed(collapsed) {
    this.state.legendCollapsed = collapsed;
    this.dom.legend.dataset.collapsed = String(collapsed);
    this.dom.warTable.dataset.legendCollapsed = String(collapsed);
    this.dom.legendToggleBtn.setAttribute('aria-expanded', String(!collapsed));
    this.syncMapState();
  }

  renderRail() {
    const tr = this.t();
    const list = this.dom.railList;
    list.replaceChildren();

    const query = this.state.searchQuery.trim();
    this.dom.searchClearBtn.hidden = query.length === 0;

    this.dom.radarControls.hidden = Boolean(query) || this.state.activeTab !== 'radar';

    for (const tab of this.dom.railTabs) {
      tab.setAttribute('aria-selected', String(tab.dataset.tab === this.state.activeTab));
    }
    for (const btn of this.dom.radarFactionBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.myFaction === this.state.myFaction));
    }

    if (query) {
      const results = searchCastles(this.state.castleMap, query);
      if (results.length === 0) {
        this.dom.railEmpty.hidden = false;
        this.dom.railEmpty.textContent = tr.emptySearch;
        return;
      }
      this.dom.railEmpty.hidden = true;
      for (const castle of results.slice(0, 40)) {
        const bearing = formatAtlasBearing(castle.block_x, castle.block_y, this.state.locale, true);
        list.append(
          this.buildCastleListRow(castle, {
            subText: `${this.factionName(castle.faction)} · ${bearing}`,
          }),
        );
      }
      return;
    }

    if (this.state.activeTab === 'radar') {
      const targets = computeFrontlineWeakRadar(
        this.state.castleMap,
        this.state.adjacency,
        this.state.myFaction,
      );
      if (targets.length === 0) {
        this.dom.railEmpty.hidden = false;
        this.dom.railEmpty.textContent = tr.emptyRadar;
        return;
      }
      this.dom.railEmpty.hidden = true;
      for (const target of targets) {
        const bearing = formatAtlasBearing(
          target.castle.block_x,
          target.castle.block_y,
          this.state.locale,
          true,
        );
        list.append(
          this.buildCastleListRow(target.castle, {
            subText: `${this.factionName(target.faction)} · ${bearing}`,
            onClick: (btn) => {
              this.state.radarHighlightIndex = target.index;
              this.selectCastle(target.index, { fly: true, triggerEl: btn });
            },
          }),
        );
      }
      return;
    }

    if (this.state.activeTab === 'sieges') {
      const sieges = computeRecentSieges(this.state.castleMap, 30);
      if (sieges.length === 0) {
        this.dom.railEmpty.hidden = false;
        this.dom.railEmpty.textContent = tr.emptySieges;
        return;
      }
      this.dom.railEmpty.hidden = true;
      for (const item of sieges) {
        const age = formatRelativeAge(item.castle.captured, Date.now(), this.state.locale);
        const bearing = formatAtlasBearing(item.castle.block_x, item.castle.block_y, this.state.locale, true);
        list.append(
          this.buildCastleListRow(item.castle, {
            subText: `${bearing} · ${age}`,
          }),
        );
      }
      return;
    }

    // Warlords tab — clicking highlights ALL Voronoi provinces in their empire
    const warlords = computeTopWarlords(this.state.castleMap, 30);
    if (warlords.length === 0) {
      this.dom.railEmpty.hidden = false;
      this.dom.railEmpty.textContent = tr.emptyWarlords;
      return;
    }
    this.dom.railEmpty.hidden = true;
    for (const lord of warlords) {
      const li = document.createElement('li');
      li.className = 'tactical-row';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tactical-row-btn';
      if (this.state.filterOwner === lord.account) {
        btn.classList.add('is-selected');
      }

      const top = document.createElement('div');
      top.className = 'row-top';

      const ident = document.createElement('div');
      ident.className = 'row-ident';
      const crest = createFactionCrestEl(lord.primaryFaction);
      const name = document.createElement('span');
      name.className = 'row-owner truncate min-w-0';
      name.textContent = lord.account;
      name.title = lord.account;
      ident.append(crest, name);

      const countSpan = document.createElement('span');
      countSpan.className = 'row-strength mono';
      countSpan.textContent = tr.castlesCount(lord.count);
      top.append(ident, countSpan);

      const bottom = document.createElement('div');
      bottom.className = 'row-bottom';
      const sub = document.createElement('span');
      sub.className = 'row-sub';
      sub.textContent = this.factionName(lord.primaryFaction);
      const cmd = document.createElement('span');
      cmd.className = 'row-metric mono';
      cmd.textContent = tr.cmdShort(lord.totalCommanders);
      bottom.append(sub, cmd);

      btn.append(top, bottom);
      btn.addEventListener('click', () => {
        this.toggleOwnerFilter(lord.account);
        if (this.state.filterOwner && lord.castles.length > 0) {
          this.map.flyToCastle(lord.castles[0]);
        }
      });
      li.append(btn);
      list.append(li);
    }
  }

  buildCastleListRow(castle, { subText, onClick } = {}) {
    const tr = this.t();
    const li = document.createElement('li');
    li.className = 'tactical-row';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tactical-row-btn';
    if (this.state.selectedCastle === castle.index) {
      btn.classList.add('is-selected');
    }

    const top = document.createElement('div');
    top.className = 'row-top';

    const ident = document.createElement('div');
    ident.className = 'row-ident';

    const crest = createFactionCrestEl(castle.faction);

    const idSpan = document.createElement('span');
    idSpan.className = 'row-castle-id';
    idSpan.textContent = `#${castle.index}`;

    const ownerSpan = document.createElement('span');
    ownerSpan.className = 'row-owner truncate min-w-0';
    ownerSpan.textContent = castle.account || '—';
    ownerSpan.title = castle.account || '';

    ident.append(crest, idSpan, ownerSpan);

    const strSpan = document.createElement('span');
    strSpan.className = 'row-strength mono';
    if (castle.relative_strength < VULNERABLE_THRESHOLD) {
      strSpan.classList.add('is-vulnerable');
    }
    strSpan.textContent = formatPct(castle.relative_strength);

    top.append(ident, strSpan);

    const bottom = document.createElement('div');
    bottom.className = 'row-bottom';

    const sub = document.createElement('span');
    sub.className = 'row-sub mono truncate min-w-0';
    sub.textContent = subText || '';

    const cmd = document.createElement('span');
    cmd.className = 'row-metric mono';
    cmd.textContent = tr.cmdShort(castle.commanders);

    bottom.append(sub, cmd);
    btn.append(top, bottom);

    btn.addEventListener('click', () => {
      if (onClick) {
        onClick(btn);
      } else {
        this.state.radarHighlightIndex = null;
        this.selectCastle(castle.index, { fly: true, triggerEl: btn });
      }
    });

    li.append(btn);
    return li;
  }

  selectCastle(index, { fly = true, triggerEl = null } = {}) {
    if (!this.state.castleMap.has(index)) return;
    if (triggerEl) {
      this.lastDossierTrigger = triggerEl;
    }
    this.state.selectedCastle = index;
    this.resetCopyButtonState();
    this.renderDossier(index);
    this.dom.dossier.dataset.open = 'true';
    this.renderRail();
    this.syncMapState();
    this.syncHash();
    if (fly) {
      this.map.flyToCastle(index);
    }
  }

  closeDossier() {
    this.state.selectedCastle = null;
    this.state.radarHighlightIndex = null;
    this.resetCopyButtonState();
    this.dom.dossier.dataset.open = 'false';
    this.renderRail();
    this.syncMapState();
    this.syncHash();

    if (
      this.lastDossierTrigger &&
      document.contains(this.lastDossierTrigger) &&
      typeof this.lastDossierTrigger.focus === 'function'
    ) {
      this.lastDossierTrigger.focus();
    } else {
      this.dom.canvas.focus();
    }
    this.lastDossierTrigger = null;
  }

  resetCopyButtonState() {
    if (this.copyFeedbackTimer) {
      clearTimeout(this.copyFeedbackTimer);
      this.copyFeedbackTimer = null;
    }
    this.dom.dossierCopyBtn.dataset.copied = 'false';
    this.dom.dossierCopyText.textContent = this.t().copyLink;
  }

  async handleCopyCastleLink() {
    if (this.state.selectedCastle === null) return;
    this.syncHash();
    const url = window.location.href;
    await copyTextToClipboard(url);
    if (this.copyFeedbackTimer) clearTimeout(this.copyFeedbackTimer);
    this.dom.dossierCopyBtn.dataset.copied = 'true';
    this.dom.dossierCopyText.textContent = this.t().copiedLink;
    this.copyFeedbackTimer = setTimeout(() => {
      this.resetCopyButtonState();
    }, 1200);
  }

  renderDossier(index) {
    const castle = this.state.castleMap.get(index);
    if (!castle) return;
    const tr = this.t();

    this.dom.dossierFactionCrest.src = getFactionIconSrc(castle.faction);
    this.dom.dossierTitle.textContent = tr.dossierCastle(castle.index);
    this.dom.dossierBearing.textContent = formatAtlasBearing(
      castle.block_x,
      castle.block_y,
      this.state.locale,
      false,
    );
    this.dom.dossierCoords.textContent = `Atlas (${castle.block_x}, ${castle.block_y})`;

    if (this.dom.dossierCopyBtn.dataset.copied !== 'true') {
      this.dom.dossierCopyText.textContent = tr.copyLink;
    }

    // Faction & status badges
    this.dom.dossierBadges.replaceChildren();
    const fBadge = document.createElement('span');
    fBadge.className = 'faction-badge';
    const fCrest = createFactionCrestEl(castle.faction);
    const fText = document.createElement('span');
    fText.textContent = this.factionName(castle.faction);
    fBadge.append(fCrest, fText);
    this.dom.dossierBadges.append(fBadge);

    if (castle.relative_strength < VULNERABLE_THRESHOLD) {
      const vuln = document.createElement('span');
      vuln.className = 'tag-alert';
      vuln.textContent = tr.vulnerableTag;
      this.dom.dossierBadges.append(vuln);
    }

    const refNow = Date.parse(this.state.lastUpdate) || Date.now();
    const capMs = Date.parse(castle.captured);
    if (Number.isFinite(capMs) && refNow - capMs <= 6 * 3600 * 1000 && refNow - capMs >= 0) {
      const rec = document.createElement('span');
      rec.className = 'tag-recent';
      rec.textContent = tr.recentTag;
      this.dom.dossierBadges.append(rec);
    }

    // Owner empire highlight button
    const owner = castle.account || '—';
    let empireCount = 0;
    let empireCmd = 0;
    for (const c of this.state.castleMap.values()) {
      if (c.account === castle.account && castle.account) {
        empireCount += 1;
        empireCmd += c.commanders || 0;
      }
    }
    this.dom.dossierOwnerName.textContent = owner;
    this.dom.dossierOwnerName.title = owner;
    this.dom.dossierOwnerEmpire.textContent = castle.account
      ? `${tr.castlesCount(empireCount)} · ${tr.cmdShort(empireCmd)}`
      : '';
    this.dom.dossierOwnerBtn.setAttribute(
      'aria-pressed',
      String(Boolean(castle.account && this.state.filterOwner === castle.account)),
    );
    this.dom.dossierOwnerBtn.disabled = !castle.account;

    // Strength gauge
    const pct = formatPct(castle.relative_strength);
    const isVuln = castle.relative_strength < VULNERABLE_THRESHOLD;
    this.dom.dossierStrengthPct.textContent = pct;
    this.dom.dossierStrengthPct.classList.toggle('is-vulnerable', isVuln);
    this.dom.dossierStrengthFill.style.width = `${Math.max(0, Math.min(100, castle.relative_strength * 100)).toFixed(1)}%`;
    this.dom.dossierStrengthFill.style.background = isVuln
      ? 'var(--status-danger)'
      : `var(--faction-${FACTIONS.includes(castle.faction) ? castle.faction.toLowerCase() : 'unknown'})`;

    // Commanders & capture timestamps
    this.dom.dossierCmdVal.textContent = String(castle.commanders ?? 0);
    this.dom.dossierCapturedRel.textContent = formatRelativeAge(
      castle.captured,
      Date.now(),
      this.state.locale,
    );
    this.dom.dossierCapturedUtc.textContent = formatUtcCompact(castle.captured);

    // Optional non-empty flags (strictly textContent)
    const flagEntries =
      castle.flags && typeof castle.flags === 'object' ? Object.entries(castle.flags) : [];
    if (flagEntries.length > 0) {
      this.dom.dossierFlagsSection.hidden = false;
      this.dom.dossierFlagsList.replaceChildren();
      for (const [k, v] of flagEntries) {
        const chip = document.createElement('span');
        chip.className = 'flag-chip mono';
        chip.textContent = v === true ? String(k) : `${k}: ${String(v)}`;
        this.dom.dossierFlagsList.append(chip);
      }
    } else {
      this.dom.dossierFlagsSection.hidden = true;
    }

    // Normalized adjacent neighbors (clean Stitch list rows)
    this.dom.dossierNeighborsList.replaceChildren();
    const neighbors = [...(this.state.adjacency.get(index) || [])].sort((a, b) => a - b);
    if (neighbors.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'meta-sub';
      empty.textContent = tr.noNeighbors;
      this.dom.dossierNeighborsList.append(empty);
    } else {
      for (const nId of neighbors) {
        const nc = this.state.castleMap.get(nId);
        if (!nc) continue;
        const isEnemy = nc.faction !== castle.faction;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `neighbor-chip${isEnemy ? ' is-enemy' : ''}`;

        const left = document.createElement('span');
        left.className = 'neighbor-left';
        const crest = createFactionCrestEl(nc.faction);
        const idText = document.createElement('span');
        idText.className = 'mono';
        idText.textContent = `#${nc.index}`;
        const ownerSmall = document.createElement('span');
        ownerSmall.className = 'truncate min-w-0';
        ownerSmall.textContent = (nc.account || '—').replace(/#\d{3,6}$/, '');
        left.append(crest, idText, ownerSmall);

        const right = document.createElement('span');
        right.className = 'neighbor-right';
        const rel = document.createElement('span');
        rel.className = 'neighbor-rel';
        rel.textContent = isEnemy ? tr.enemy : tr.ally;
        const str = document.createElement('span');
        str.className = 'mono';
        str.textContent = formatPct(nc.relative_strength);
        right.append(rel, str);

        chip.append(left, right);
        chip.addEventListener('click', () => {
          this.selectCastle(nc.index, { fly: true, triggerEl: chip });
        });
        this.dom.dossierNeighborsList.append(chip);
      }
    }
  }

  toggleFactionFilter(faction) {
    this.state.filterOwner = null;
    this.state.filterFaction = this.state.filterFaction === faction ? null : faction;
    this.renderTerritoryBar();
    this.renderActiveFilterPill();
    this.syncMapState();
    this.syncHash();
  }

  toggleOwnerFilter(account) {
    if (!account) return;
    this.state.filterFaction = null;
    this.state.filterOwner = this.state.filterOwner === account ? null : account;
    this.renderTerritoryBar();
    this.renderActiveFilterPill();
    this.renderRail();
    if (this.state.selectedCastle !== null) {
      this.renderDossier(this.state.selectedCastle);
    }
    this.syncMapState();
    this.syncHash();
  }

  clearFilters() {
    this.state.filterFaction = null;
    this.state.filterOwner = null;
    this.renderTerritoryBar();
    this.renderActiveFilterPill();
    this.renderRail();
    if (this.state.selectedCastle !== null) {
      this.renderDossier(this.state.selectedCastle);
    }
    this.syncMapState();
    this.syncHash();
  }

  syncMapState() {
    this.map.setVisualState({
      selectedIndex: this.state.selectedCastle,
      filterFaction: this.state.filterFaction,
      filterOwner: this.state.filterOwner,
      radarHighlightIndex: this.state.radarHighlightIndex,
      radarFaction: this.state.myFaction,
      locale: this.state.locale,
      hudInsets: this.computeHudInsets(),
    });
  }

  syncHash() {
    const nextHash = serializeHashState({
      league: this.state.league,
      castle: this.state.selectedCastle,
      owner: this.state.filterOwner,
      faction: this.state.filterFaction,
    });
    if (window.location.hash !== nextHash) {
      history.replaceState(null, '', nextHash || '#');
    }
  }

  handleCanvasHover(index, clientX, clientY) {
    if (index === null || !this.state.castleMap.has(index)) {
      this.dom.tooltip.dataset.visible = 'false';
      return;
    }

    const castle = this.state.castleMap.get(index);
    const tr = this.t();

    this.dom.tooltipId.textContent = `#${castle.index}`;
    this.dom.tooltipFaction.replaceChildren();
    const crest = createFactionCrestEl(castle.faction);
    const label = document.createElement('span');
    label.textContent = this.factionName(castle.faction);
    this.dom.tooltipFaction.append(crest, label);

    this.dom.tooltipOwner.textContent = castle.account || '—';
    this.dom.tooltipBearing.textContent = formatAtlasBearing(
      castle.block_x,
      castle.block_y,
      this.state.locale,
      false,
    );
    this.dom.tooltipStats.textContent = `${tr.strShort(formatPct(castle.relative_strength))} · ${tr.cmdShort(castle.commanders)}`;

    this.dom.tooltip.dataset.visible = 'true';

    const tipRect = this.dom.tooltip.getBoundingClientRect();
    const minLeft = this.state.railOpen ? 306 : 12;
    const maxRight = window.innerWidth - (this.state.selectedCastle !== null ? 330 : 12);
    const minTop = 64;
    const maxBottom = window.innerHeight - 70;

    let x = clientX + 16;
    let y = clientY + 16;
    if (x + tipRect.width > maxRight) x = clientX - tipRect.width - 16;
    if (y + tipRect.height > maxBottom) y = clientY - tipRect.height - 16;

    x = Math.max(minLeft, Math.min(x, Math.max(minLeft, maxRight - tipRect.width)));
    y = Math.max(minTop, Math.min(y, Math.max(minTop, maxBottom - tipRect.height)));

    this.dom.tooltip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  applyTranslations() {
    const tr = this.t();
    document.documentElement.lang = this.state.locale;
    this.dom.brandTitle.textContent = tr.brand;
    this.dom.brandSubtitle.textContent = tr.brandSubtitle;
    this.dom.canvas.setAttribute('aria-label', tr.canvasAria);
    this.dom.langToggle.textContent = tr.langToggleNext;
    this.dom.railToggleText.textContent = tr.tactical;
    this.dom.resetCameraText.textContent = tr.reset;
    this.dom.railHeading.textContent = tr.railHeading;
    this.dom.searchInput.placeholder = tr.searchPlaceholder;
    document.getElementById('tab-radar').textContent = tr.tabRadar;
    document.getElementById('tab-sieges').textContent = tr.tabSieges;
    document.getElementById('tab-warlords').textContent = tr.tabWarlords;
    this.dom.myFactionLabel.textContent = tr.myFaction;

    this.dom.legendHeading.textContent = tr.legendHeading;
    this.dom.legendSizeK.textContent = tr.legendSizeK;
    this.dom.legendSizeV.textContent = tr.legendSizeV;
    this.dom.legendVulnK.textContent = tr.legendVulnK;
    this.dom.legendVulnV.textContent = tr.legendVulnV;
    this.dom.legendFrontK.textContent = tr.legendFrontK;
    this.dom.legendFrontV.textContent = tr.legendFrontV;
    this.dom.legendClickK.textContent = tr.legendClickK;
    this.dom.legendClickV.textContent = tr.legendClickV;

    this.dom.dossierOwnerLabel.textContent = tr.warlord;
    this.dom.dossierStrengthLabel.textContent = tr.garrisonStrength;
    this.dom.dossierCmdLabel.textContent = tr.commanders;
    this.dom.dossierCapturedLabel.textContent = tr.captured;
    this.dom.dossierFlagsLabel.textContent = tr.flags;
    this.dom.dossierNeighborsLabel.textContent = tr.adjacentCastles;
    if (this.dom.dossierCopyBtn.dataset.copied !== 'true') {
      this.dom.dossierCopyText.textContent = tr.copyLink;
    }

    for (const f of FACTIONS) {
      const labelEl = document.querySelector(`[data-faction-label="${f}"]`);
      if (labelEl) labelEl.textContent = this.factionName(f);
      const pickEl = document.querySelector(`[data-pick-label="${f}"]`);
      if (pickEl) pickEl.textContent = this.factionName(f);
    }

    this.updateSourceBadges();
    this.updateRefreshButton();
    this.renderTerritoryBar();
    this.renderActiveFilterPill();
    this.renderRail();
    this.updateChronologyUI();
    if (this.state.selectedCastle !== null) {
      this.renderDossier(this.state.selectedCastle);
    }
    this.syncMapState();
  }

  toggleLanguage() {
    this.state.locale = this.state.locale === 'en' ? 'ru' : 'en';
    this.applyTranslations();
  }

  bindUiEvents() {
    for (const btn of this.dom.leagueBtns) {
      btn.addEventListener('click', () => {
        const slug = btn.dataset.league;
        if (slug && slug !== this.state.league) {
          this.loadLeague(slug);
        }
      });
    }

    for (const el of [...this.dom.territorySegments, ...this.dom.factionChips]) {
      el.addEventListener('click', () => this.toggleFactionFilter(el.dataset.faction));
    }

    this.dom.refreshBtn.addEventListener('click', () => {
      if (!this.dom.refreshBtn.disabled) {
        this.loadLeague(this.state.league, { refresh: true });
      }
    });
    this.dom.langToggle.addEventListener('click', () => this.toggleLanguage());

    this.dom.railToggleBtn.addEventListener('click', () => this.setRailOpen(!this.state.railOpen));
    this.dom.railCloseBtn.addEventListener('click', () => {
      this.setRailOpen(false);
      this.dom.railToggleBtn.focus();
    });
    this.dom.resetCameraBtn.addEventListener('click', () => this.map.fitBounds(true));
    this.dom.activeFilterClear.addEventListener('click', () => this.clearFilters());

    this.dom.legendToggleBtn.addEventListener('click', () => {
      this.setLegendCollapsed(!this.state.legendCollapsed);
    });

    this.dom.zoomInBtn.addEventListener('click', () => this.map.zoomBy(1.25));
    this.dom.zoomOutBtn.addEventListener('click', () => this.map.zoomBy(1 / 1.25));

    for (const tab of this.dom.railTabs) {
      tab.addEventListener('click', () => {
        this.state.activeTab = tab.dataset.tab;
        this.renderRail();
      });
    }
    for (const pick of this.dom.radarFactionBtns) {
      pick.addEventListener('click', () => {
        this.state.myFaction = pick.dataset.myFaction;
        this.state.radarHighlightIndex = null;
        this.renderRail();
        this.syncMapState();
      });
    }

    this.dom.searchInput.addEventListener('input', (e) => {
      this.state.searchQuery = e.target.value;
      this.renderRail();
    });
    this.dom.searchClearBtn.addEventListener('click', () => {
      this.state.searchQuery = '';
      this.dom.searchInput.value = '';
      this.renderRail();
      this.dom.searchInput.focus();
    });

    this.dom.dossierCopyBtn.addEventListener('click', () => this.handleCopyCastleLink());
    this.dom.dossierCloseBtn.addEventListener('click', () => this.closeDossier());
    this.dom.dossierOwnerBtn.addEventListener('click', () => {
      const castle = this.state.castleMap.get(this.state.selectedCastle);
      if (castle && castle.account) {
        this.toggleOwnerFilter(castle.account);
      }
    });

    this.dom.chronoPlayBtn.addEventListener('click', () => this.toggleChronologyPlayback());
    this.dom.chronoSlider.addEventListener('input', (e) => {
      this.stopChronologyPlayback();
      const idx = Number(e.target.value);
      const timestamps = this.state.chronology?.timestamps || [];
      if (timestamps[idx] !== undefined) {
        this.state.chronoCutoffMs = timestamps[idx];
        this.updateChronologyUI();
      }
    });

    this.dom.stateRetryBtn.addEventListener('click', () => {
      this.loadLeague(this.state.league, { refresh: true, initialLoad: true });
    });

    window.addEventListener('hashchange', () => {
      const parsed = parseHashState(window.location.hash);
      if (parsed.league && LEAGUE_SLUGS.includes(parsed.league) && parsed.league !== this.state.league) {
        this.state.selectedCastle = parsed.castle;
        this.state.filterOwner = parsed.owner;
        this.state.filterFaction = parsed.faction;
        this.loadLeague(parsed.league);
        return;
      }
      this.state.filterOwner = parsed.owner;
      this.state.filterFaction = parsed.faction;
      if (parsed.castle !== null && this.state.castleMap.has(parsed.castle)) {
        this.selectCastle(parsed.castle, { fly: true });
      } else {
        this.renderTerritoryBar();
        this.renderActiveFilterPill();
        this.syncMapState();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'Escape') {
        if (isEditableElement(document.activeElement)) {
          document.activeElement.blur();
          return;
        }
        if (this.state.selectedCastle !== null) {
          this.closeDossier();
        } else if (this.state.filterOwner || this.state.filterFaction) {
          this.clearFilters();
        } else if (this.state.railOpen) {
          this.setRailOpen(false);
        }
        return;
      }

      if (isEditableElement(document.activeElement)) return;

      if (e.key === '/') {
        e.preventDefault();
        this.setRailOpen(true);
        this.dom.searchInput.focus();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        this.map.fitBounds(true);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        this.setRailOpen(!this.state.railOpen);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        this.toggleLanguage();
      } else if (e.code === 'Space' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        this.toggleChronologyPlayback();
      }
    });
  }
}

new WarRoomApp();
