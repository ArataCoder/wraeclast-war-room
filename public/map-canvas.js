// HiDPI 60fps Dark Obsidian Political Territory War Map Renderer for Wraeclast War Room.
// Computes exact half-plane clipped Voronoi fiefdom provinces clipped to vector Marching-Squares
// Wraeclast landmasses. All pigments are sourced dynamically from CSS custom properties.

import { VULNERABLE_THRESHOLD } from './war-room-core.mjs';
import { Poe2SpriteAtlas, getFortressTier } from './assets/emblems.mjs';

function hexToRgb(colorStr) {
  const clean = String(colorStr || '').trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(clean);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(clean);
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  return [122, 128, 141];
}

function rgba(rgb, alpha) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

// Deterministic 2D value noise for jagged hand-inked coastlines & inland mountains
function hash2d(ix, iy) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2d(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy);
  const b = hash2d(ix + 1, iy);
  const c = hash2d(ix, iy + 1);
  const d = hash2d(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2(x, y) {
  return (
    valueNoise2d(x, y) * 0.56 +
    valueNoise2d(x * 2.13 + 11.7, y * 2.13 - 7.3) * 0.30 +
    valueNoise2d(x * 4.31 - 19.1, y * 4.31 + 13.4) * 0.14
  );
}

function distToSegmentSq(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-6) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function formatShortAccount(rawAccount, maxChars = 11) {
  const clean = String(rawAccount || '').trim();
  if (!clean) return '—';
  const base = clean.replace(/#\d{3,6}$/, '');
  const chars = [...base];
  if (chars.length <= maxChars) return base;
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

function formatCompactCmd(n) {
  const val = Math.max(0, Number(n) || 0);
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1)}k`;
  }
  return String(Math.round(val));
}

function rectsOverlap(a, b, padX = 6, padY = 4) {
  return !(
    a.x + a.w + padX <= b.x ||
    b.x + b.w + padX <= a.x ||
    a.y + a.h + padY <= b.y ||
    b.y + b.h + padY <= a.y
  );
}

// Marching Squares contour polygon extractor (returns closed world-space polygon loops)
function extractContourPolygons(field, gw, gh, iso, bMinX, bMaxY, dxW, dyW) {
  const segments = [];
  const interp = (v0, v1) => {
    const denom = v1 - v0;
    if (Math.abs(denom) < 1e-7) return 0.5;
    return Math.max(0.02, Math.min(0.98, (iso - v0) / denom));
  };

  for (let gy = 0; gy < gh - 1; gy += 1) {
    const yTop = bMaxY - gy * dyW;
    const yBot = yTop - dyW;
    const row0 = gy * gw;
    const row1 = (gy + 1) * gw;

    for (let gx = 0; gx < gw - 1; gx += 1) {
      const vTL = field[row0 + gx];
      const vTR = field[row0 + gx + 1];
      const vBR = field[row1 + gx + 1];
      const vBL = field[row1 + gx];

      const mask =
        (vTL >= iso ? 8 : 0) |
        (vTR >= iso ? 4 : 0) |
        (vBR >= iso ? 2 : 0) |
        (vBL >= iso ? 1 : 0);

      if (mask === 0 || mask === 15) continue;

      const xL = bMinX + gx * dxW;
      const xR = xL + dxW;

      const pTop = () => ({ x: xL + interp(vTL, vTR) * dxW, y: yTop });
      const pRight = () => ({ x: xR, y: yTop - interp(vTR, vBR) * dyW });
      const pBot = () => ({ x: xL + interp(vBL, vBR) * dxW, y: yBot });
      const pLeft = () => ({ x: xL, y: yTop - interp(vTL, vBL) * dyW });

      switch (mask) {
        case 1:
          segments.push([pLeft(), pBot()]);
          break;
        case 2:
          segments.push([pBot(), pRight()]);
          break;
        case 3:
          segments.push([pLeft(), pRight()]);
          break;
        case 4:
          segments.push([pRight(), pTop()]);
          break;
        case 5: {
          const avg = (vTL + vTR + vBR + vBL) * 0.25;
          if (avg >= iso) {
            segments.push([pLeft(), pTop()], [pRight(), pBot()]);
          } else {
            segments.push([pLeft(), pBot()], [pRight(), pTop()]);
          }
          break;
        }
        case 6:
          segments.push([pBot(), pTop()]);
          break;
        case 7:
          segments.push([pLeft(), pTop()]);
          break;
        case 8:
          segments.push([pTop(), pLeft()]);
          break;
        case 9:
          segments.push([pTop(), pBot()]);
          break;
        case 10: {
          const avg = (vTL + vTR + vBR + vBL) * 0.25;
          if (avg >= iso) {
            segments.push([pTop(), pRight()], [pBot(), pLeft()]);
          } else {
            segments.push([pTop(), pLeft()], [pBot(), pRight()]);
          }
          break;
        }
        case 11:
          segments.push([pTop(), pRight()]);
          break;
        case 12:
          segments.push([pRight(), pLeft()]);
          break;
        case 13:
          segments.push([pRight(), pBot()]);
          break;
        case 14:
          segments.push([pBot(), pLeft()]);
          break;
        default:
          break;
      }
    }
  }

  // Chain segments into closed loops
  const keyOf = (pt) => `${Math.round(pt.x * 500)},${Math.round(pt.y * 500)}`;
  const nextMap = new Map();
  for (let i = 0; i < segments.length; i += 1) {
    const [a, b] = segments[i];
    const ka = keyOf(a);
    let bucket = nextMap.get(ka);
    if (!bucket) {
      bucket = [];
      nextMap.set(ka, bucket);
    }
    bucket.push({ idx: i, a, b });
  }

  const used = new Uint8Array(segments.length);
  const polygons = [];

  for (let i = 0; i < segments.length; i += 1) {
    if (used[i]) continue;
    used[i] = 1;
    const poly = [segments[i][0]];
    let cur = segments[i][1];
    const startKey = keyOf(segments[i][0]);
    let guard = 0;

    while (guard < 8000) {
      guard += 1;
      const ck = keyOf(cur);
      if (ck === startKey) break;
      poly.push(cur);
      const bucket = nextMap.get(ck);
      if (!bucket) break;
      let found = null;
      for (let j = 0; j < bucket.length; j += 1) {
        if (!used[bucket[j].idx]) {
          found = bucket[j];
          break;
        }
      }
      if (!found) break;
      used[found.idx] = 1;
      cur = found.b;
    }

    if (poly.length >= 8) {
      // Gentle 1-pass micro-smoothing (keeps jagged character while removing grid stairsteps)
      const smooth = new Array(poly.length);
      for (let k = 0; k < poly.length; k += 1) {
        const prev = poly[(k - 1 + poly.length) % poly.length];
        const curr = poly[k];
        const next = poly[(k + 1) % poly.length];
        smooth[k] = {
          x: curr.x * 0.68 + (prev.x + next.x) * 0.16,
          y: curr.y * 0.68 + (prev.y + next.y) * 0.16,
        };
      }
      polygons.push(smooth);
    }
  }

  return polygons;
}

// Sutherland-Hodgman half-plane clip for exact Voronoi cell generation.
// Preserves neighbor castle IDs on every edge so opposing-faction borders can be stroked directly.
function clipPolygonHalfPlane(poly, mx, my, nx, ny, neighborId) {
  const len = poly.length;
  if (len === 0) return [];

  const out = [];
  const eps = 1e-9;

  for (let k = 0; k < len; k += 1) {
    const a = poly[k];
    const b = poly[(k + 1) % len];
    const da = (a.x - mx) * nx + (a.y - my) * ny;
    const db = (b.x - mx) * nx + (b.y - my) * ny;
    const aIn = da <= eps;
    const bIn = db <= eps;

    if (aIn && bIn) {
      out.push({ x: a.x, y: a.y, neighbor: a.neighbor });
    } else if (aIn && !bIn) {
      out.push({ x: a.x, y: a.y, neighbor: a.neighbor });
      const t = da / (da - db);
      out.push({
        x: a.x + t * (b.x - a.x),
        y: a.y + t * (b.y - a.y),
        neighbor: neighborId,
      });
    } else if (!aIn && bIn) {
      const t = da / (da - db);
      out.push({
        x: a.x + t * (b.x - a.x),
        y: a.y + t * (b.y - a.y),
        neighbor: a.neighbor,
      });
    }
  }

  // Filter degenerate zero-length vertices
  const cleaned = [];
  for (let k = 0; k < out.length; k += 1) {
    const cur = out[k];
    const nxt = out[(k + 1) % out.length];
    if (Math.hypot(nxt.x - cur.x, nxt.y - cur.y) > 1e-5) {
      cleaned.push(cur);
    }
  }
  return cleaned.length >= 3 ? cleaned : [];
}

const REALM_WATERMARKS = {
  en: { Ezomyte: 'EZOMYTE', Maraketh: 'MARAKETH', Karui: 'KARUI' },
  ru: { Ezomyte: 'ЭЗОМИТЫ', Maraketh: 'МАРАКЕТЫ', Karui: 'КАРУИ' },
};

const START_LABEL = {
  en: '(0, 0) Atlas Start',
  ru: '(0, 0) Старт Атласа',
};

export class WarMapCanvas {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Camera in world coordinates (+Y = North/Up, matching PoE 2 Atlas 0..21 northward expansion)
    this.camera = { x: 0, y: 10, scale: 26 };
    this.targetCamera = null;
    this.minScale = 10;
    this.maxScale = 120;

    // Dataset & UI state
    this.castleMap = new Map();
    this.edges = [];
    this.adjacency = new Map();
    this.visibleIndices = null; // null => all visible
    this.recentIndices = new Set();
    this.selectedIndex = null;
    this.hoveredIndex = null;
    this.filterFaction = null;
    this.filterOwner = null;
    this.radarHighlightIndex = null;
    this.radarFaction = null;
    this.locale = 'en';
    this.hudInsets = { left: 16, right: 16, top: 52, bottom: 68, legendOpen: true };

    // Cached vector cartography & Voronoi territory layers
    this.landPolygons = [];
    this.seaRipplePolygons = [];
    this.shoreHachures = [];
    this.mountainChevrons = [];
    this.provinces = new Map(); // castleIndex -> [{x, y, neighbor}, ...]
    this.voronoiEdges = []; // deduplicated shared province edges
    this.realmClusters = [];
    this.topCitadelIds = new Set();
    this.topWeakFrontlineIds = new Set();
    this.slatePattern = null;

    // Pointer interaction
    this.isDragging = false;
    this.dragMoved = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragCamStartX = 0;
    this.dragCamStartY = 0;
    this.lastPointer = { x: 0, y: 0 };

    // Motion & animation
    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.reducedMotionQuery.matches;
    this.rafId = null;
    this.needsContinuousLoop = false;

    this.atlas = new Poe2SpriteAtlas(() => this.requestRender());
    this.tokens = this.readThemeTokens();
    this.atlas.ensureTheme(this.tokens);
    this.buildSlateTexture();

    this.bindEvents();
    this.observeResize();
  }

  readThemeTokens() {
    const cs = getComputedStyle(document.documentElement);
    const get = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;

    const bgObsidian = get('--bg-obsidian', '#080A0D');
    const bgSlate = get('--bg-slate', '#101318');
    const bgBezel = get('--bg-bezel', '#191C21');
    const borderSlate = get('--border-slate', '#262B35');
    const borderIron = get('--border-iron', '#363D4A');
    const borderBrass = get('--border-brass', '#5A4A28');
    const borderBrassStrong = get('--border-brass-strong', '#765A18');
    const accentBrass = get('--accent-brass', '#C9A66B');
    const accentBrassBright = get('--accent-brass-bright', '#E6C275');
    const inkBone = get('--ink-bone', '#E4E6ED');
    const inkMuted = get('--ink-muted', '#8E95A4');

    const ezomyte = get('--faction-ezomyte', '#C9A66B');
    const maraketh = get('--faction-maraketh', '#5D9B9E');
    const karui = get('--faction-karui', '#B54B44');
    const unknown = get('--faction-unknown', '#7A808D');
    const frontlineEmber = get('--frontline-ember', '#D46B48');
    const statusDanger = get('--status-danger', '#C94C46');

    const mapLandFill = get('--map-land-fill', '#101318');
    const mapLandCoast = get('--map-land-coast', '#040507');
    const mapCoastHighlight = get('--map-coast-highlight', '#2C3442');
    const mapLandRidge = get('--map-land-ridge', '#1D232E');
    const mapSeaRipple = get('--map-sea-ripple', '#1A212C');
    const mapWeakInk = get('--map-weak-ink', '#F2A8A3');

    return {
      bgObsidian,
      bgObsidianRgb: hexToRgb(bgObsidian),
      bgSlate,
      bgSlateRgb: hexToRgb(bgSlate),
      bgBezel,
      bgBezelRgb: hexToRgb(bgBezel),
      borderSlate,
      borderSlateRgb: hexToRgb(borderSlate),
      borderIron,
      borderIronRgb: hexToRgb(borderIron),
      borderBrass,
      borderBrassRgb: hexToRgb(borderBrass),
      borderBrassStrong,
      borderBrassStrongRgb: hexToRgb(borderBrassStrong),
      accentBrass,
      accentBrassRgb: hexToRgb(accentBrass),
      accentBrassBright,
      accentBrassBrightRgb: hexToRgb(accentBrassBright),
      inkBone,
      inkBoneRgb: hexToRgb(inkBone),
      inkMuted,
      inkMutedRgb: hexToRgb(inkMuted),
      frontlineEmber,
      frontlineEmberRgb: hexToRgb(frontlineEmber),
      statusDanger,
      statusDangerRgb: hexToRgb(statusDanger),
      mapLandFill,
      mapLandFillRgb: hexToRgb(mapLandFill),
      mapLandCoast,
      mapLandCoastRgb: hexToRgb(mapLandCoast),
      mapCoastHighlight,
      mapCoastHighlightRgb: hexToRgb(mapCoastHighlight),
      mapLandRidge,
      mapLandRidgeRgb: hexToRgb(mapLandRidge),
      mapSeaRipple,
      mapSeaRippleRgb: hexToRgb(mapSeaRipple),
      mapWeakInk,
      factions: {
        Ezomyte: { hex: ezomyte, rgb: hexToRgb(ezomyte) },
        Maraketh: { hex: maraketh, rgb: hexToRgb(maraketh) },
        Karui: { hex: karui, rgb: hexToRgb(karui) },
        Unknown: { hex: unknown, rgb: hexToRgb(unknown) },
      },
      fontMono: get('--font-mono', 'ui-monospace, monospace'),
      fontDisplay: get('--font-display', 'Georgia, serif'),
      fontSans: get('--font-sans', 'sans-serif'),
    };
  }

  buildSlateTexture() {
    // Cool engraved obsidian stipple pattern (zero muddy brown)
    const size = 96;
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d');
    const t = this.tokens;

    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        const v = hash2d(x, y);
        if (v > 0.78) {
          octx.fillStyle = rgba(t.inkBoneRgb, (v - 0.78) * 0.12);
          octx.fillRect(x, y, 1, 1);
        } else if (v < 0.14) {
          octx.fillStyle = rgba(t.mapLandCoastRgb, 0.25);
          octx.fillRect(x, y, 1, 1);
        }
      }
    }
    this.slatePattern = this.ctx.createPattern(off, 'repeat');
  }

  getFactionColor(faction) {
    return this.tokens.factions[faction] || this.tokens.factions.Unknown;
  }

  worldToScreen(wx, wy) {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5 + 10;
    return {
      x: cx + (wx - this.camera.x) * this.camera.scale,
      y: cy - (wy - this.camera.y) * this.camera.scale,
    };
  }

  screenToWorld(sx, sy) {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5 + 10;
    return {
      wx: this.camera.x + (sx - cx) / this.camera.scale,
      wy: this.camera.y - (sy - cy) / this.camera.scale,
    };
  }

  getNodeVisualRadius(castle) {
    const baseR = Math.max(7.2, Math.min(13.2, this.camera.scale * 0.33));
    const cmd = Math.max(0, castle.commanders || 0);
    const tier = getFortressTier(cmd);
    const cmdLog = Math.log10(1 + cmd);
    if (tier === 'citadel') {
      return baseR * 1.42 + Math.min(4.2, cmdLog) * 0.9;
    }
    if (tier === 'keep') {
      return baseR * 1.14 + cmdLog * 0.6;
    }
    return baseR * 0.90 + cmdLog * 0.4;
  }

  setData({ castleMap, edges, adjacency }) {
    this.castleMap = castleMap;
    this.edges = edges;
    this.adjacency = adjacency;
    this.tokens = this.readThemeTokens();
    this.atlas.ensureTheme(this.tokens);
    this.buildSlateTexture();

    this.computePriorityHighlights();
    this.computeRealmClusters();
    this.buildCartographyAndVoronoi();
    this.updateAnimationNeed();
    this.requestRender();
  }

  setVisualState(patch) {
    Object.assign(this, patch);
    this.updateAnimationNeed();
    this.requestRender();
  }

  computePriorityHighlights() {
    const all = [...this.castleMap.values()];

    // Top 6 largest Grand Citadels
    const byCmd = [...all].sort(
      (a, b) => (b.commanders - a.commanders) || (b.relative_strength - a.relative_strength) || (a.index - b.index),
    );
    this.topCitadelIds = new Set(byCmd.slice(0, 6).map((c) => c.index));

    // Top 3 weakest active frontline targets
    const frontlineCastles = [];
    for (const c of all) {
      const neighbors = this.adjacency.get(c.index);
      if (!neighbors || neighbors.size === 0) continue;
      let touchesEnemy = false;
      for (const nid of neighbors) {
        const nc = this.castleMap.get(nid);
        if (nc && nc.faction !== c.faction) {
          touchesEnemy = true;
          break;
        }
      }
      if (touchesEnemy) frontlineCastles.push(c);
    }
    frontlineCastles.sort(
      (a, b) =>
        (a.relative_strength - b.relative_strength) ||
        (a.commanders - b.commanders) ||
        (a.index - b.index),
    );
    this.topWeakFrontlineIds = new Set(frontlineCastles.slice(0, 3).map((c) => c.index));
  }

  computeRealmClusters() {
    this.realmClusters = [];
    for (const faction of ['Ezomyte', 'Maraketh', 'Karui']) {
      const visited = new Set();
      let bestCluster = null;

      for (const castle of this.castleMap.values()) {
        if (castle.faction !== faction || visited.has(castle.index)) continue;
        const queue = [castle.index];
        visited.add(castle.index);
        const members = [];
        let totalCmd = 0;

        while (queue.length > 0) {
          const curId = queue.shift();
          const cur = this.castleMap.get(curId);
          if (!cur) continue;
          members.push(cur);
          totalCmd += cur.commanders || 0;
          const neighbors = this.adjacency.get(curId);
          if (neighbors) {
            for (const nid of neighbors) {
              if (visited.has(nid)) continue;
              const nc = this.castleMap.get(nid);
              if (nc && nc.faction === faction) {
                visited.add(nid);
                queue.push(nid);
              }
            }
          }
        }

        if (
          !bestCluster ||
          members.length > bestCluster.members.length ||
          (members.length === bestCluster.members.length && totalCmd > bestCluster.totalCmd)
        ) {
          bestCluster = { faction, members, totalCmd };
        }
      }

      if (bestCluster && bestCluster.members.length >= 2) {
        let sumW = 0;
        let wx = 0;
        let wy = 0;
        for (const m of bestCluster.members) {
          const w = 1 + Math.log10(1 + Math.max(0, m.commanders || 0)) * 0.45;
          sumW += w;
          wx += m.block_x * w;
          wy += m.block_y * w;
        }
        this.realmClusters.push({
          faction,
          cx: wx / sumW,
          cy: wy / sumW,
          size: bestCluster.members.length,
        });
      }
    }
  }

  buildCartographyAndVoronoi() {
    this.landPolygons = [];
    this.seaRipplePolygons = [];
    this.shoreHachures = [];
    this.mountainChevrons = [];
    this.provinces = new Map();
    this.voronoiEdges = [];

    if (this.castleMap.size === 0) return;

    const castles = [...this.castleMap.values()];
    let minX = 0;
    let maxX = 0;
    let minY = 0;
    let maxY = 0;
    const nodes = [];

    for (const c of castles) {
      if (c.block_x < minX) minX = c.block_x;
      if (c.block_x > maxX) maxX = c.block_x;
      if (c.block_y < minY) minY = c.block_y;
      if (c.block_y > maxY) maxY = c.block_y;
      const tier = getFortressTier(c.commanders);
      const sigma = tier === 'citadel' ? 2.52 : tier === 'keep' ? 2.26 : 2.02;
      nodes.push({
        x: c.block_x,
        y: c.block_y,
        invTwoSigSq: 1 / (2 * sigma * sigma),
        weight: tier === 'citadel' ? 1.18 : tier === 'keep' ? 1.06 : 0.96,
      });
    }

    // Subtle land anchor near (0, 0) Atlas Start so the Start star sits cleanly on the southern shore
    nodes.push({ x: 0, y: 0.35, invTwoSigSq: 1 / (2 * 1.95 * 1.95), weight: 0.78 });

    const ridges = [];
    for (const edge of this.edges) {
      const ca = this.castleMap.get(edge.a);
      const cb = this.castleMap.get(edge.b);
      if (!ca || !cb) continue;
      const dist = Math.hypot(ca.block_x - cb.block_x, ca.block_y - cb.block_y);
      if (dist > 6.2) continue;
      ridges.push({
        ax: ca.block_x,
        ay: ca.block_y,
        bx: cb.block_x,
        by: cb.block_y,
        minX: Math.min(ca.block_x, cb.block_x) - 2.8,
        maxX: Math.max(ca.block_x, cb.block_x) + 2.8,
        minY: Math.min(ca.block_y, cb.block_y) - 2.8,
        maxY: Math.max(ca.block_y, cb.block_y) + 2.8,
      });
    }

    const padX = 5.0;
    const padY = 4.4;
    const bMinX = minX - padX;
    const bMaxX = maxX + padX;
    const bMinY = minY - padY;
    const bMaxY = maxY + padY;
    const worldW = Math.max(12, bMaxX - bMinX);
    const worldH = Math.max(10, bMaxY - bMinY);

    // 1. Scalar elevation field for Marching-Squares vector coastline extraction
    const gw = 196;
    const gh = Math.max(102, Math.min(144, Math.round((gw * worldH) / worldW)));
    const field = new Float32Array(gw * gh);
    const dxW = worldW / (gw - 1);
    const dyW = worldH / (gh - 1);

    const sampleField = (wx, wy) => {
      let elev = 0;
      for (let i = 0; i < nodes.length; i += 1) {
        const n = nodes[i];
        const dx = wx - n.x;
        const dy = wy - n.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 54) continue;
        elev += Math.exp(-d2 * n.invTwoSigSq) * n.weight;
      }
      for (let i = 0; i < ridges.length; i += 1) {
        const rg = ridges[i];
        if (wx < rg.minX || wx > rg.maxX || wy < rg.minY || wy > rg.maxY) continue;
        const d2 = distToSegmentSq(wx, wy, rg.ax, rg.ay, rg.bx, rg.by);
        if (d2 < 7.2) {
          elev += Math.exp(-d2 / (2 * 1.2 * 1.2)) * 0.22;
        }
      }
      if (elev < 0.04) return 0;
      // Craggy multi-octave noise for authentic jagged bays, peninsulas & islands
      const coarse = fbm2(wx * 0.38 + 3.7, wy * 0.38 - 5.1);
      const jagged = valueNoise2d(wx * 1.15 - 9.2, wy * 1.15 + 4.3);
      return elev * (0.54 + coarse * 0.56 + jagged * 0.32);
    };

    for (let gy = 1; gy < gh - 1; gy += 1) {
      const wy = bMaxY - gy * dyW;
      const row = gy * gw;
      for (let gx = 1; gx < gw - 1; gx += 1) {
        const wx = bMinX + gx * dxW;
        field[row + gx] = sampleField(wx, wy);
      }
    }

    const COAST_ISO = 0.475;
    const RIPPLE_ISO = 0.31;

    this.landPolygons = extractContourPolygons(field, gw, gh, COAST_ISO, bMinX, bMaxY, dxW, dyW);
    this.seaRipplePolygons = extractContourPolygons(field, gw, gh, RIPPLE_ISO, bMinX, bMaxY, dxW, dyW);

    // 2. Delicate outward shore hachure ink ticks along jagged coastlines
    const sampleGrid = (wx, wy) => {
      const fx = (wx - bMinX) / dxW;
      const fy = (bMaxY - wy) / dyW;
      const ix = Math.max(0, Math.min(gw - 1, Math.round(fx)));
      const iy = Math.max(0, Math.min(gh - 1, Math.round(fy)));
      return field[iy * gw + ix];
    };

    for (const poly of this.landPolygons) {
      let accDist = 0;
      for (let k = 0; k < poly.length; k += 1) {
        const a = poly[k];
        const b = poly[(k + 1) % poly.length];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        accDist += segLen;
        if (accDist < 0.58 || segLen < 1e-4) continue;
        accDist = 0;

        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        let nx = -(b.y - a.y) / segLen;
        let ny = (b.x - a.x) / segLen;
        // Orient normal strictly outward into the sea (lower elevation side)
        if (sampleGrid(mx + nx * 0.35, my + ny * 0.35) > sampleGrid(mx - nx * 0.35, my - ny * 0.35)) {
          nx = -nx;
          ny = -ny;
        }
        const tickLen = 0.22 + hash2d(Math.round(mx * 10), Math.round(my * 10)) * 0.24;
        this.shoreHachures.push({
          ax: mx + nx * 0.05,
          ay: my + ny * 0.05,
          bx: mx + nx * (0.05 + tickLen),
          by: my + ny * (0.05 + tickLen),
        });
      }
    }

    // 3. Delicate procedural mountain-ridge chevrons in empty interior landmass pockets
    const stepM = 1.5;
    for (let wy = minY; wy <= maxY; wy += stepM) {
      for (let wx = minX; wx <= maxX; wx += stepM) {
        const jx = wx + (hash2d(Math.round(wx * 7), Math.round(wy * 7)) - 0.5) * 0.85;
        const jy = wy + (hash2d(Math.round(wx * 13 + 5), Math.round(wy * 11 - 3)) - 0.5) * 0.85;
        const h = sampleGrid(jx, jy);
        if (h < 0.54) continue;
        // Keep away from (0, 0) Start
        if (Math.hypot(jx, jy) < 2.1) continue;

        let nearCastle = false;
        for (let i = 0; i < castles.length; i += 1) {
          const dx = jx - castles[i].block_x;
          const dy = jy - castles[i].block_y;
          if (dx * dx + dy * dy < 2.75) {
            nearCastle = true;
            break;
          }
        }
        if (nearCastle) continue;

        let nearRoad = false;
        for (let i = 0; i < ridges.length; i += 1) {
          const rg = ridges[i];
          if (jx < rg.minX || jx > rg.maxX || jy < rg.minY || jy > rg.maxY) continue;
          if (distToSegmentSq(jx, jy, rg.ax, rg.ay, rg.bx, rg.by) < 0.72) {
            nearRoad = true;
            break;
          }
        }
        if (nearRoad) continue;

        const clusterNoise = valueNoise2d(jx * 0.48 + 17.3, jy * 0.48 - 8.9);
        if (clusterNoise > 0.42) {
          this.mountainChevrons.push({
            x: jx,
            y: jy,
            scale: 0.78 + (clusterNoise - 0.42) * 0.95,
            peaks: clusterNoise > 0.60 ? 2 : 1,
          });
        }
      }
    }

    // 4. Exact half-plane clipped Voronoi fiefdom provinces (< 2 ms for 99 castles)
    const vPad = 8;
    const vMinX = bMinX - vPad;
    const vMaxX = bMaxX + vPad;
    const vMinY = bMinY - vPad;
    const vMaxY = bMaxY + vPad;

    const baseRect = [
      { x: vMinX, y: vMinY, neighbor: null },
      { x: vMaxX, y: vMinY, neighbor: null },
      { x: vMaxX, y: vMaxY, neighbor: null },
      { x: vMinX, y: vMaxY, neighbor: null },
    ];

    for (let i = 0; i < castles.length; i += 1) {
      const ci = castles[i];
      const others = [];
      for (let j = 0; j < castles.length; j += 1) {
        if (i === j) continue;
        const cj = castles[j];
        const dx = cj.block_x - ci.block_x;
        const dy = cj.block_y - ci.block_y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) continue;
        others.push({ castle: cj, dx, dy, d2 });
      }
      others.sort((a, b) => a.d2 - b.d2);

      let poly = baseRect.map((p) => ({ x: p.x, y: p.y, neighbor: p.neighbor }));

      for (let k = 0; k < others.length; k += 1) {
        if (poly.length < 3) break;
        const o = others[k];

        // Bounding-radius early exit: once farthest cell vertex is closer than half the site distance, done!
        let maxV2 = 0;
        for (let v = 0; v < poly.length; v += 1) {
          const vx = poly[v].x - ci.block_x;
          const vy = poly[v].y - ci.block_y;
          const vd2 = vx * vx + vy * vy;
          if (vd2 > maxV2) maxV2 = vd2;
        }
        if (o.d2 > 4 * maxV2 + 0.02) break;

        const mx = ci.block_x + o.dx * 0.5;
        const my = ci.block_y + o.dy * 0.5;
        poly = clipPolygonHalfPlane(poly, mx, my, o.dx, o.dy, o.castle.index);
      }

      if (poly.length >= 3) {
        this.provinces.set(ci.index, poly);
      }
    }

    // Deduplicate shared Voronoi edges so friendly & opposing frontline province borders stroke once
    for (const [idA, poly] of this.provinces.entries()) {
      const ca = this.castleMap.get(idA);
      if (!ca) continue;
      for (let k = 0; k < poly.length; k += 1) {
        const p0 = poly[k];
        const idB = p0.neighbor;
        if (idB === null || idB === undefined || idA >= idB) continue;
        const cb = this.castleMap.get(idB);
        if (!cb) continue;
        const p1 = poly[(k + 1) % poly.length];
        this.voronoiEdges.push({
          ax: p0.x,
          ay: p0.y,
          bx: p1.x,
          by: p1.y,
          a: idA,
          b: idB,
          frontline: ca.faction !== cb.faction,
        });
      }
    }
  }

  fitBounds(animate = false) {
    if (this.castleMap.size === 0 || this.width === 0 || this.height === 0) return;

    let minX = 0;
    let maxX = 0;
    let minY = 0;
    let maxY = 0;
    for (const c of this.castleMap.values()) {
      if (c.block_x < minX) minX = c.block_x;
      if (c.block_x > maxX) maxX = c.block_x;
      if (c.block_y < minY) minY = c.block_y;
      if (c.block_y > maxY) maxY = c.block_y;
    }

    const leftPad = Math.max(58, (this.hudInsets.left || 16) + 46);
    const rightPad = Math.max(58, (this.hudInsets.right || 16) + 46);
    const topPad = Math.max(94, (this.hudInsets.top || 52) + 44);
    const bottomPad = Math.max(108, (this.hudInsets.bottom || 68) + 44);

    const spanX = Math.max(6, maxX - minX);
    const spanY = Math.max(6, maxY - minY);
    const availW = Math.max(240, this.width - leftPad - rightPad);
    const availH = Math.max(200, this.height - topPad - bottomPad);

    const scale = Math.max(this.minScale, Math.min(40, Math.min(availW / spanX, availH / spanY)));

    const centerScreenX = leftPad + availW * 0.5;
    const centerScreenY = topPad + availH * 0.5;
    const offsetScreenX = centerScreenX - this.width * 0.5;
    const offsetScreenY = centerScreenY - (this.height * 0.5 + 10);

    const target = {
      x: (minX + maxX) * 0.5 - offsetScreenX / scale,
      y: (minY + maxY) * 0.5 + offsetScreenY / scale,
      scale,
    };

    if (!animate || this.reducedMotion) {
      this.camera = target;
      this.targetCamera = null;
      this.requestRender();
    } else {
      this.targetCamera = target;
      this.ensureLoop();
    }
  }

  flyToCastle(index) {
    const castle = this.castleMap.get(index);
    if (!castle) return;

    const leftPad = (this.hudInsets.left || 16) + 20;
    const rightPad = (this.hudInsets.right || 16) + 20;
    const safeCenterX = leftPad + Math.max(200, this.width - leftPad - rightPad) * 0.5;
    const targetScale = Math.max(this.camera.scale, 38);
    const offsetScreenX = safeCenterX - this.width * 0.5;

    const target = {
      x: castle.block_x - offsetScreenX / targetScale,
      y: castle.block_y,
      scale: targetScale,
    };
    if (this.reducedMotion) {
      this.camera = target;
      this.targetCamera = null;
      this.requestRender();
    } else {
      this.targetCamera = target;
      this.ensureLoop();
    }
  }

  zoomBy(factor, anchorX = this.width * 0.5, anchorY = this.height * 0.5 + 10) {
    this.targetCamera = null;
    const before = this.screenToWorld(anchorX, anchorY);
    const nextScale = Math.max(this.minScale, Math.min(this.maxScale, this.camera.scale * factor));
    this.camera.scale = nextScale;
    const after = this.screenToWorld(anchorX, anchorY);
    this.camera.x += before.wx - after.wx;
    this.camera.y += before.wy - after.wy;
    this.requestRender();
  }

  hitTest(sx, sy) {
    let bestIndex = null;
    let bestScore = Infinity;

    for (const castle of this.castleMap.values()) {
      if (this.visibleIndices && !this.visibleIndices.has(castle.index)) continue;
      const pt = this.worldToScreen(castle.block_x, castle.block_y);
      const hitR = Math.max(14, this.getNodeVisualRadius(castle) + 7);
      const dist = Math.hypot(pt.x - sx, pt.y - sy);
      if (dist <= hitR && dist < bestScore) {
        bestScore = dist;
        bestIndex = castle.index;
      }
    }
    return bestIndex;
  }

  isCastleHighlighted(castle) {
    if (this.filterOwner && castle.account !== this.filterOwner) return false;
    if (this.filterFaction && castle.faction !== this.filterFaction) return false;
    return true;
  }

  hasActiveHighlightFilter() {
    return Boolean(this.filterOwner || this.filterFaction);
  }

  observeResize() {
    const updateSize = () => {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const firstInit = this.width === 0;
      this.width = rect.width;
      this.height = rect.height;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      if (firstInit && this.castleMap.size > 0) {
        this.fitBounds(false);
      } else {
        this.requestRender();
      }
    };

    this.resizeObserver = new ResizeObserver(updateSize);
    this.resizeObserver.observe(this.canvas);
    updateSize();
  }

  bindEvents() {
    this.reducedMotionQuery.addEventListener('change', (e) => {
      this.reducedMotion = e.matches;
      this.updateAnimationNeed();
      this.requestRender();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.dragMoved = false;
      this.targetCamera = null;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragCamStartX = this.camera.x;
      this.dragCamStartY = this.camera.y;
      this.canvas.classList.add('is-dragging');
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.lastPointer = { x: e.clientX, y: e.clientY };

      if (this.isDragging) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        if (Math.hypot(dx, dy) > 4) {
          this.dragMoved = true;
        }
        this.camera.x = this.dragCamStartX - dx / this.camera.scale;
        this.camera.y = this.dragCamStartY + dy / this.camera.scale;
        this.requestRender();
        if (this.hoveredIndex !== null) {
          this.hoveredIndex = null;
          this.callbacks.onHover?.(null, e.clientX, e.clientY);
        }
        return;
      }

      const hit = this.hitTest(sx, sy);
      if (hit !== this.hoveredIndex) {
        this.hoveredIndex = hit;
        this.canvas.classList.toggle('is-hovering', hit !== null);
        this.requestRender();
      }
      this.callbacks.onHover?.(hit, e.clientX, e.clientY);
    });

    const endDrag = (e) => {
      if (!this.isDragging) return;
      const wasClick = !this.dragMoved;
      this.isDragging = false;
      this.canvas.classList.remove('is-dragging');
      if (wasClick) {
        const rect = this.canvas.getBoundingClientRect();
        const hit = this.hitTest(e.clientX - rect.left, e.clientY - rect.top);
        this.callbacks.onSelect?.(hit, this.canvas);
      }
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', () => {
      this.isDragging = false;
      this.canvas.classList.remove('is-dragging');
    });

    this.canvas.addEventListener('pointerleave', () => {
      if (this.hoveredIndex !== null) {
        this.hoveredIndex = null;
        this.canvas.classList.remove('is-hovering');
        this.callbacks.onHover?.(null, 0, 0);
        this.requestRender();
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        this.zoomBy(factor, sx, sy);
      },
      { passive: false },
    );

    this.canvas.addEventListener('dblclick', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.zoomBy(1.45, e.clientX - rect.left, e.clientY - rect.top);
    });

    this.canvas.addEventListener('keydown', (e) => {
      const step = 48 / this.camera.scale;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.camera.x -= step;
        this.requestRender();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.camera.x += step;
        this.requestRender();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.camera.y += step;
        this.requestRender();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.camera.y -= step;
        this.requestRender();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        this.zoomBy(1.2);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        this.zoomBy(1 / 1.2);
      }
    });
  }

  updateAnimationNeed() {
    if (this.reducedMotion) {
      this.needsContinuousLoop = false;
      return;
    }
    let hasAnimatedBeacons = false;
    for (const c of this.castleMap.values()) {
      if (this.visibleIndices && !this.visibleIndices.has(c.index)) continue;
      if (c.relative_strength < VULNERABLE_THRESHOLD || this.recentIndices.has(c.index)) {
        hasAnimatedBeacons = true;
        break;
      }
    }
    this.needsContinuousLoop = hasAnimatedBeacons;
    if (this.needsContinuousLoop) {
      this.ensureLoop();
    }
  }

  ensureLoop() {
    if (this.rafId !== null) return;
    const tick = (ts) => {
      this.rafId = null;
      let keepGoing = this.needsContinuousLoop;

      if (this.targetCamera) {
        const lerp = 0.16;
        this.camera.x += (this.targetCamera.x - this.camera.x) * lerp;
        this.camera.y += (this.targetCamera.y - this.camera.y) * lerp;
        this.camera.scale += (this.targetCamera.scale - this.camera.scale) * lerp;

        const done =
          Math.abs(this.targetCamera.x - this.camera.x) < 0.02 &&
          Math.abs(this.targetCamera.y - this.camera.y) < 0.02 &&
          Math.abs(this.targetCamera.scale - this.camera.scale) < 0.08;
        if (done) {
          this.camera = { ...this.targetCamera };
          this.targetCamera = null;
        } else {
          keepGoing = true;
        }
      }

      this.draw(ts);
      if (keepGoing) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  requestRender() {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame((ts) => {
      this.rafId = null;
      this.draw(ts);
      if (this.needsContinuousLoop || this.targetCamera) {
        this.ensureLoop();
      }
    });
  }

  tracePolygonsWorld(ctx, polygons) {
    ctx.beginPath();
    for (let p = 0; p < polygons.length; p += 1) {
      const poly = polygons[p];
      if (poly.length < 3) continue;
      const p0 = this.worldToScreen(poly[0].x, poly[0].y);
      ctx.moveTo(p0.x, p0.y);
      for (let k = 1; k < poly.length; k += 1) {
        const pt = this.worldToScreen(poly[k].x, poly[k].y);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
    }
  }

  draw(timestamp = 0) {
    if (this.width === 0 || this.height === 0) return;
    const ctx = this.ctx;
    const t = this.tokens;
    const pulse = this.reducedMotion ? 0.5 : (Math.sin(timestamp * 0.0032) + 1) * 0.5;
    const slowPulse = this.reducedMotion ? 0.45 : (Math.sin(timestamp * 0.0018) + 1) * 0.5;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Pure dark obsidian sea (#080A0D) — ZERO blurry brown smudge, ZERO sonar circles
    this.drawObsidianSea(ctx, t);

    // 2. Jagged Wraeclast landmass, shore hachures, clipped Voronoi political provinces & mountains
    this.drawPoliticalLandmassAndProvinces(ctx, t);

    // 3. Subtle engraved serif realm names across each faction's largest territory
    this.drawFactionWatermarks(ctx, t);

    // 4. Subtle supply roads connecting adjacent castles
    this.drawSupplyRoads(ctx, t);

    // 5. Gilded (0, 0) Atlas Start star anchor at bottom-center
    this.drawAtlasStartAnchor(ctx, t);

    // 6. Tiered Gothic PoE 2 fortresses, strength arcs, siege breach badges & frameless halo labels
    this.drawCastlesAndLabels(ctx, t, pulse, slowPulse);

    // 7. Atlas Codex gilded hairline outer frame + quiet N/E/S/W edge compass markers
    this.drawCodexFrameAndEdgeCompass(ctx, t);

    ctx.restore();
  }

  drawObsidianSea(ctx, t) {
    ctx.fillStyle = t.bgObsidian;
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle cool obsidian depth gradient (strictly slate-cool, zero olive-brown)
    const grad = ctx.createRadialGradient(
      this.width * 0.52,
      this.height * 0.48,
      Math.min(this.width, this.height) * 0.08,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.78,
    );
    grad.addColorStop(0, rgba(t.mapLandRidgeRgb, 0.24));
    grad.addColorStop(0.65, rgba(t.bgObsidianRgb, 0.1));
    grad.addColorStop(1, 'rgba(3, 4, 6, 0.78)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Whisper-quiet rectangular nautical graticule hairlines (NO polar sonar circles or spokes)
    const topLeft = this.screenToWorld(0, 0);
    const botRight = this.screenToWorld(this.width, this.height);
    const step = this.camera.scale >= 36 ? 5 : 10;
    const startX = Math.floor(topLeft.wx / step) * step;
    const endX = Math.ceil(botRight.wx / step) * step;
    const startY = Math.floor(botRight.wy / step) * step;
    const endY = Math.ceil(topLeft.wy / step) * step;

    ctx.save();
    ctx.strokeStyle = rgba(t.borderSlateRgb, 0.22);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let wx = startX; wx <= endX; wx += step) {
      const p = this.worldToScreen(wx, 0);
      const x = Math.round(p.x) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
    }
    for (let wy = startY; wy <= endY; wy += step) {
      const p = this.worldToScreen(0, wy);
      const y = Math.round(p.y) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawPoliticalLandmassAndProvinces(ctx, t) {
    if (this.landPolygons.length === 0) return;

    // A. Outer engraved coastal sea ripple contour
    if (this.seaRipplePolygons.length > 0) {
      ctx.save();
      this.tracePolygonsWorld(ctx, this.seaRipplePolygons);
      ctx.strokeStyle = rgba(t.mapSeaRippleRgb, 0.65);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // B. Fine shore hachures hugging the outer edge of the jagged coast
    if (this.shoreHachures.length > 0) {
      ctx.save();
      ctx.strokeStyle = rgba(t.mapCoastHighlightRgb, 0.34);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (let i = 0; i < this.shoreHachures.length; i += 1) {
        const h = this.shoreHachures[i];
        const pa = this.worldToScreen(h.ax, h.ay);
        const pb = this.worldToScreen(h.bx, h.by);
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // C. Clipped interior of the jagged Wraeclast landmass
    ctx.save();
    this.tracePolygonsWorld(ctx, this.landPolygons);
    // Subtle obsidian continental drop-shadow into deep sea
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = t.mapLandFill;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Clip all Voronoi provinces, borders & mountain ridges strictly inside the jagged coastline!
    ctx.clip();

    // Cool carved-slate stipple texture
    if (this.slatePattern) {
      ctx.fillStyle = this.slatePattern;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    const hasFilter = this.hasActiveHighlightFilter();

    // D. Clipped Voronoi Fiefdom Province Fills (Crusader Kings style muted faction realms)
    for (const [index, poly] of this.provinces.entries()) {
      if (this.visibleIndices && !this.visibleIndices.has(index)) continue;
      const castle = this.castleMap.get(index);
      if (!castle) continue;

      const color = this.getFactionColor(castle.faction);
      const isHovered = index === this.hoveredIndex;
      const isSelected = index === this.selectedIndex;
      const isOwnerEmpire = Boolean(this.filterOwner && castle.account === this.filterOwner);
      const matched = this.isCastleHighlighted(castle);

      // Base muted faction tint (~7-10% opacity), tactilely brightened on hover / selection / empire filter
      let alpha = castle.faction === 'Ezomyte' ? 0.082 : castle.faction === 'Maraketh' ? 0.095 : 0.098;
      if (hasFilter) {
        if (isOwnerEmpire) alpha = 0.22;
        else if (matched) alpha = 0.145;
        else alpha = 0.022;
      }
      if (isSelected) alpha = Math.max(alpha, 0.18);
      if (isHovered) alpha = Math.max(alpha + 0.095, 0.19);

      ctx.beginPath();
      const p0 = this.worldToScreen(poly[0].x, poly[0].y);
      ctx.moveTo(p0.x, p0.y);
      for (let k = 1; k < poly.length; k += 1) {
        const pt = this.worldToScreen(poly[k].x, poly[k].y);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fillStyle = rgba(color.rgb, alpha);
      ctx.fill();

      // Tactile Warlord Empire or Hover/Selection inner province outline
      if (isOwnerEmpire) {
        ctx.strokeStyle = rgba(t.accentBrassBrightRgb, 0.68);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (isHovered || isSelected) {
        ctx.strokeStyle = rgba(color.rgb, 0.55);
        ctx.lineWidth = 1.15;
        ctx.stroke();
      }
    }

    // E. Whisper-quiet slate province dividers between friendly fiefdoms
    ctx.beginPath();
    for (let i = 0; i < this.voronoiEdges.length; i += 1) {
      const e = this.voronoiEdges[i];
      if (e.frontline) continue;
      if (this.visibleIndices && (!this.visibleIndices.has(e.a) || !this.visibleIndices.has(e.b))) continue;
      const pa = this.worldToScreen(e.ax, e.ay);
      const pb = this.worldToScreen(e.bx, e.by);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.strokeStyle = rgba(t.borderIronRgb, hasFilter ? 0.16 : 0.28);
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // F. Sharp Ember / Crimson-Brass Frontline Borders directly along opposing Voronoi province seams!
    const frontlineAlpha = hasFilter ? 0.42 : 0.86;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Tight soft ember aura along opposing political frontier
    ctx.beginPath();
    for (let i = 0; i < this.voronoiEdges.length; i += 1) {
      const e = this.voronoiEdges[i];
      if (!e.frontline) continue;
      if (this.visibleIndices && (!this.visibleIndices.has(e.a) || !this.visibleIndices.has(e.b))) continue;
      const pa = this.worldToScreen(e.ax, e.ay);
      const pb = this.worldToScreen(e.bx, e.by);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.strokeStyle = rgba(t.frontlineEmberRgb, frontlineAlpha * 0.24);
    ctx.lineWidth = 4.2;
    ctx.stroke();

    // Crisp razor frontline war seam
    ctx.strokeStyle = rgba(t.frontlineEmberRgb, frontlineAlpha);
    ctx.lineWidth = 1.55;
    ctx.stroke();
    ctx.restore();

    // G. Delicate procedural mountain-ridge chevrons in quiet interior land pockets
    if (this.mountainChevrons.length > 0) {
      ctx.save();
      ctx.strokeStyle = rgba(t.mapCoastHighlightRgb, 0.58);
      ctx.lineWidth = 1.05;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const unit = Math.max(4.5, Math.min(10.5, this.camera.scale * 0.25));

      ctx.beginPath();
      for (let i = 0; i < this.mountainChevrons.length; i += 1) {
        const m = this.mountainChevrons[i];
        const pt = this.worldToScreen(m.x, m.y);
        if (pt.x < -20 || pt.x > this.width + 20 || pt.y < -20 || pt.y > this.height + 20) continue;
        const w = unit * m.scale;
        const h = w * 0.58;
        ctx.moveTo(pt.x - w, pt.y + h * 0.5);
        ctx.lineTo(pt.x, pt.y - h * 0.5);
        ctx.lineTo(pt.x + w, pt.y + h * 0.5);
        if (m.peaks === 2) {
          const ox = w * 0.72;
          const oy = h * 0.28;
          ctx.moveTo(pt.x + ox - w * 0.65, pt.y + oy + h * 0.35);
          ctx.lineTo(pt.x + ox, pt.y + oy - h * 0.38);
          ctx.lineTo(pt.x + ox + w * 0.65, pt.y + oy + h * 0.35);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // Exit landmass clip

    // H. Sharp jagged hand-inked coastline stroke + subtle carved-slate shoreline bevel
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.tracePolygonsWorld(ctx, this.landPolygons);
    ctx.strokeStyle = rgba(t.mapLandCoastRgb, 0.96);
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.strokeStyle = rgba(t.mapCoastHighlightRgb, 0.72);
    ctx.lineWidth = 1.05;
    ctx.stroke();
    ctx.restore();
  }

  drawFactionWatermarks(ctx, t) {
    if (this.realmClusters.length === 0) return;
    const dict = REALM_WATERMARKS[this.locale] || REALM_WATERMARKS.en;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const cluster of this.realmClusters) {
      if (this.filterFaction && this.filterFaction !== cluster.faction) continue;
      const pt = this.worldToScreen(cluster.cx, cluster.cy);
      if (pt.x < -120 || pt.x > this.width + 120 || pt.y < -80 || pt.y > this.height + 80) continue;

      const label = dict[cluster.faction] || cluster.faction.toUpperCase();
      const spaced = [...label].join(' ');
      const fontSize = Math.round(Math.max(13, Math.min(23, this.camera.scale * 0.68)));
      const color = this.getFactionColor(cluster.faction);

      ctx.font = `600 ${fontSize}px ${t.fontDisplay}`;
      ctx.shadowColor = 'rgba(4, 5, 7, 0.85)';
      ctx.shadowBlur = 6;
      ctx.fillStyle = rgba(color.rgb, this.filterFaction === cluster.faction ? 0.36 : 0.22);
      ctx.fillText(spaced, pt.x, pt.y);
    }
    ctx.restore();
  }

  drawSupplyRoads(ctx, t) {
    const hasFilter = this.hasActiveHighlightFilter();
    const activeFocus = this.hoveredIndex ?? this.selectedIndex ?? this.radarHighlightIndex;

    ctx.save();
    ctx.lineCap = 'round';

    for (const edge of this.edges) {
      if (this.visibleIndices && (!this.visibleIndices.has(edge.a) || !this.visibleIndices.has(edge.b))) {
        continue;
      }
      const ca = this.castleMap.get(edge.a);
      const cb = this.castleMap.get(edge.b);
      if (!ca || !cb) continue;

      const pa = this.worldToScreen(ca.block_x, ca.block_y);
      const pb = this.worldToScreen(cb.block_x, cb.block_y);

      const touchesFocus = activeFocus !== null && (edge.a === activeFocus || edge.b === activeFocus);
      const isRadarAttack =
        this.radarHighlightIndex !== null &&
        this.radarFaction !== null &&
        ((edge.a === this.radarHighlightIndex && cb.faction === this.radarFaction) ||
          (edge.b === this.radarHighlightIndex && ca.faction === this.radarFaction));

      const bothMatch = this.isCastleHighlighted(ca) || this.isCastleHighlighted(cb);

      if (isRadarAttack) {
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.setLineDash([]);
        ctx.strokeStyle = rgba(t.frontlineEmberRgb, 0.28);
        ctx.lineWidth = 5.4;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = rgba(t.frontlineEmberRgb, 0.96);
        ctx.lineWidth = 2.1;
        ctx.stroke();
      } else if (touchesFocus) {
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.setLineDash([]);
        ctx.strokeStyle = rgba(t.bgObsidianRgb, 0.78);
        ctx.lineWidth = 3.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.setLineDash(edge.frontline ? [5, 3.5] : []);
        ctx.strokeStyle = edge.frontline
          ? rgba(t.frontlineEmberRgb, 0.92)
          : rgba(t.accentBrassBrightRgb, 0.88);
        ctx.lineWidth = 1.85;
        ctx.stroke();
      } else if (edge.frontline) {
        // Subtle dashed crossing link across Voronoi frontline border (keeps borders dominant, never messy)
        const alpha = hasFilter ? (bothMatch ? 0.56 : 0.08) : 0.44;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = rgba(t.frontlineEmberRgb, alpha);
        ctx.lineWidth = 1.1;
        ctx.stroke();
      } else {
        // Quiet obsidian-brass supply road
        const alpha = hasFilter ? (bothMatch ? 0.42 : 0.07) : 0.26;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.setLineDash([]);
        ctx.strokeStyle = rgba(t.bgObsidianRgb, alpha * 1.4);
        ctx.lineWidth = 2.1;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.strokeStyle = rgba(t.inkMutedRgb, alpha);
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }

    ctx.setLineDash([]);
    ctx.restore();
  }

  drawAtlasStartAnchor(ctx, t) {
    const pt = this.worldToScreen(0, 0);
    if (pt.x < -60 || pt.x > this.width + 60 || pt.y < -60 || pt.y > this.height + 60) return;

    const rOuter = 11.5;
    const rInner = 3.2;

    ctx.save();
    ctx.translate(pt.x, pt.y);

    // Subtle dark obsidian backing halo
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, rOuter + 10);
    glow.addColorStop(0, rgba(t.accentBrassRgb, 0.22));
    glow.addColorStop(0.55, rgba(t.bgObsidianRgb, 0.65));
    glow.addColorStop(1, rgba(t.bgObsidianRgb, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, rOuter + 10, 0, Math.PI * 2);
    ctx.fill();

    // Crisp gilded 8-point Atlas Codex Origin Star (zero sonar rings!)
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const ang = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? rOuter : rInner;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = t.bgSlate;
    ctx.fill();
    ctx.strokeStyle = t.accentBrassBright;
    ctx.lineWidth = 1.35;
    ctx.stroke();

    // Central brass beacon pip
    ctx.beginPath();
    ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = t.accentBrassBright;
    ctx.fill();

    // Frameless dark-halo gilded caption
    const caption = START_LABEL[this.locale] || START_LABEL.en;
    ctx.font = `600 10.5px ${t.fontDisplay}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = rgba(t.bgObsidianRgb, 0.94);
    ctx.strokeText(caption, 0, rOuter + 5);
    ctx.fillStyle = t.accentBrassBright;
    ctx.fillText(caption, 0, rOuter + 5);

    ctx.restore();
  }

  drawFallbackFortress(ctx, cx, cy, r, color, t, tier) {
    ctx.fillStyle = t.bgSlate;
    ctx.strokeStyle = color.hex;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const w = r * (tier === 'citadel' ? 1.05 : tier === 'keep' ? 0.92 : 0.72);
    const h = r * (tier === 'citadel' ? 1.0 : 0.82);
    ctx.fillStyle = color.hex;
    ctx.fillRect(cx - w * 0.5, cy - h * 0.3, w, h * 0.72);
    ctx.beginPath();
    ctx.moveTo(cx, cy - h * 0.82);
    ctx.lineTo(cx + w * 0.35, cy - h * 0.25);
    ctx.lineTo(cx - w * 0.35, cy - h * 0.25);
    ctx.closePath();
    ctx.fill();
  }

  drawCastlesAndLabels(ctx, t, pulse, slowPulse) {
    const hasFilter = this.hasActiveHighlightFilter();
    const zoomedIn = this.camera.scale >= 42;
    const siegeBadge = this.atlas.getSiegeBadge();

    const drawList = [];
    for (const castle of this.castleMap.values()) {
      if (this.visibleIndices && !this.visibleIndices.has(castle.index)) continue;
      const pt = this.worldToScreen(castle.block_x, castle.block_y);
      if (pt.x < -64 || pt.x > this.width + 64 || pt.y < -64 || pt.y > this.height + 64) continue;
      const tier = getFortressTier(castle.commanders);
      const isSelected = castle.index === this.selectedIndex;
      const isHovered = castle.index === this.hoveredIndex;
      const isVuln = castle.relative_strength < VULNERABLE_THRESHOLD;
      const zOrder =
        (isSelected ? 50 : isHovered ? 40 : 0) +
        (tier === 'citadel' ? 20 : tier === 'keep' ? 10 : 0) +
        (isVuln ? 5 : 0);
      drawList.push({ castle, pt, tier, isSelected, isHovered, isVuln, zOrder });
    }

    drawList.sort((a, b) => (a.zOrder - b.zOrder) || (a.castle.index - b.castle.index));

    const labelCandidates = [];

    for (const item of drawList) {
      const { castle, pt, tier, isSelected, isHovered, isVuln } = item;
      const color = this.getFactionColor(castle.faction);
      const isOwnerHit = Boolean(this.filterOwner && castle.account === this.filterOwner);
      const matched = this.isCastleHighlighted(castle);
      const dimmed = hasFilter && !matched && !isSelected && !isHovered;

      const r = this.getNodeVisualRadius(castle);
      const spriteSize = r * (tier === 'citadel' ? 2.58 : tier === 'keep' ? 2.45 : 2.34);
      const alpha = dimmed ? 0.22 : 1;

      ctx.save();
      ctx.globalAlpha = alpha;

      // 1. Crisp grounding shadow
      const shadowGrad = ctx.createRadialGradient(pt.x, pt.y + r * 0.2, r * 0.15, pt.x, pt.y + r * 0.2, r * 1.38);
      shadowGrad.addColorStop(0, 'rgba(3, 4, 6, 0.78)');
      shadowGrad.addColorStop(1, 'rgba(3, 4, 6, 0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y + r * 0.2, r * 1.38, 0, Math.PI * 2);
      ctx.fill();

      // 2. Recent-capture (<6h) quiet antique brass ripple
      if (this.recentIndices.has(castle.index) && !dimmed) {
        const recentR = r + 5.5 + slowPulse * 4.5;
        ctx.strokeStyle = rgba(t.accentBrassRgb, 0.42 - slowPulse * 0.24);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, recentR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 3. Vulnerable (<15%) breached crimson dashed siege ring
      if (isVuln && !dimmed) {
        const breachR = r + 4.5 + pulse * 3;
        ctx.save();
        ctx.strokeStyle = rgba(t.statusDangerRgb, 0.88 - pulse * 0.25);
        ctx.lineWidth = 1.65;
        ctx.setLineDash([4.5, 3]);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, breachR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Thin crisp radial relative_strength arc around base
      const arcR = r + 2.1;
      const clampedStr = Math.max(0, Math.min(1, castle.relative_strength || 0));
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, arcR, -Math.PI * 0.5, Math.PI * 1.5);
      ctx.strokeStyle = 'rgba(6, 8, 11, 0.85)';
      ctx.lineWidth = tier === 'citadel' ? 2.5 : 1.9;
      ctx.stroke();

      if (clampedStr > 0.005) {
        ctx.beginPath();
        ctx.arc(
          pt.x,
          pt.y,
          arcR,
          -Math.PI * 0.5,
          -Math.PI * 0.5 + Math.PI * 2 * clampedStr,
        );
        ctx.strokeStyle = isVuln ? t.statusDanger : color.hex;
        ctx.lineWidth = tier === 'citadel' ? 2.3 : 1.8;
        ctx.stroke();
      }

      // 5. Tiered PoE 2 Gothic fortress silhouette sprite
      const sprite = this.atlas.getCastleSprite(castle.faction, castle.commanders);
      if (sprite) {
        ctx.drawImage(sprite, pt.x - spriteSize * 0.5, pt.y - spriteSize * 0.5, spriteSize, spriteSize);
      } else {
        this.drawFallbackFortress(ctx, pt.x, pt.y, r, color, t, tier);
      }

      // 6. Subtle hover / selection antique brass reticle
      if (isHovered && !isSelected) {
        ctx.strokeStyle = rgba(t.inkBoneRgb, 0.85);
        ctx.lineWidth = 1.35;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, arcR + 2, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (isSelected) {
        const ret = arcR + 6;
        ctx.strokeStyle = t.accentBrassBright;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, ret, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y - ret - 4.5);
        ctx.lineTo(pt.x, pt.y - ret + 1.5);
        ctx.moveTo(pt.x, pt.y + ret - 1.5);
        ctx.lineTo(pt.x, pt.y + ret + 4.5);
        ctx.moveTo(pt.x - ret - 4.5, pt.y);
        ctx.lineTo(pt.x - ret + 1.5, pt.y);
        ctx.moveTo(pt.x + ret - 1.5, pt.y);
        ctx.lineTo(pt.x + ret + 4.5, pt.y);
        ctx.stroke();
      }

      // 7. Crossed-swords siege badge on vulnerable (<15%) targets
      if (isVuln && !dimmed && siegeBadge) {
        const badgeSize = Math.max(12.5, Math.min(17, r * 1.12));
        const bx = pt.x + r * 0.78;
        const by = pt.y - r * 0.78;
        ctx.drawImage(siegeBadge, bx - badgeSize * 0.5, by - badgeSize * 0.5, badgeSize, badgeSize);
      }

      ctx.restore();

      // Frameless dark-halo nameplate candidates
      if (dimmed) continue;
      const isTopCitadel = this.topCitadelIds.has(castle.index);
      const isWeakFront = this.topWeakFrontlineIds.has(castle.index);

      if (isSelected || isHovered) {
        const ownerShort = formatShortAccount(castle.account, 12);
        labelCandidates.push({
          castle,
          pt,
          r,
          priority: isSelected ? 110 : 105,
          kind: isVuln ? 'weak' : 'focus',
          text: `#${castle.index} · ${ownerShort} · ${formatCompactCmd(castle.commanders)}`,
          isSelected,
        });
      } else if (isTopCitadel) {
        const ownerShort = formatShortAccount(castle.account, 12);
        labelCandidates.push({
          castle,
          pt,
          r,
          priority: 85 + Math.min(10, Math.log10(1 + (castle.commanders || 0)) * 2),
          kind: 'citadel',
          text: `#${castle.index} · ${ownerShort} · ${formatCompactCmd(castle.commanders)}`,
          isSelected: false,
        });
      } else if (isWeakFront) {
        const pct = `${Math.round(Math.max(0, Math.min(1, castle.relative_strength || 0)) * 100)}%`;
        labelCandidates.push({
          castle,
          pt,
          r,
          priority: 76 - castle.relative_strength * 10,
          kind: 'weak',
          text: `#${castle.index} · ${pct}`,
          isSelected: false,
        });
      } else if (isOwnerHit) {
        labelCandidates.push({
          castle,
          pt,
          r,
          priority: 68,
          kind: 'owner',
          text: `#${castle.index} · ${formatCompactCmd(castle.commanders)}`,
          isSelected: false,
        });
      } else if (zoomedIn) {
        const ownerShort = formatShortAccount(castle.account, 10);
        labelCandidates.push({
          castle,
          pt,
          r,
          priority: 25 + Math.log10(1 + (castle.commanders || 0)),
          kind: 'zoom',
          text: `#${castle.index} · ${ownerShort}`,
          isSelected: false,
        });
      }
    }

    const nodeBoxes = drawList.map((item) => {
      const nr = this.getNodeVisualRadius(item.castle) + 5;
      return {
        index: item.castle.index,
        x: item.pt.x - nr,
        y: item.pt.y - nr,
        w: nr * 2,
        h: nr * 2,
      };
    });

    // Also avoid colliding with the (0, 0) Atlas Start star & caption
    const originPt = this.worldToScreen(0, 0);
    nodeBoxes.push({
      index: -9999,
      x: originPt.x - 52,
      y: originPt.y - 16,
      w: 104,
      h: 46,
    });

    this.drawFramelessHaloLabels(ctx, t, labelCandidates, nodeBoxes);
  }

  getHudExclusionBoxes() {
    const boxes = [];
    boxes.push({ x: 0, y: 0, w: this.width, h: (this.hudInsets.top || 52) + 12 });
    if (this.hudInsets.left > 40) {
      boxes.push({ x: 0, y: 0, w: this.hudInsets.left + 12, h: this.height });
    } else {
      boxes.push({ x: 0, y: 50, w: 230, h: 48 });
    }
    if (this.hudInsets.right > 40) {
      boxes.push({ x: this.width - this.hudInsets.right - 12, y: 0, w: this.hudInsets.right + 12, h: this.height });
    }
    const legH = this.hudInsets.legendOpen ? 156 : 42;
    boxes.push({ x: 0, y: this.height - legH - 12, w: this.hudInsets.legendOpen ? 302 : 210, h: legH + 12 });
    const chronoW = Math.min(540, this.width - 140);
    boxes.push({ x: (this.width - chronoW) * 0.5, y: this.height - 64, w: chronoW, h: 64 });
    boxes.push({ x: this.width - 64, y: this.height - 96, w: 64, h: 96 });
    return boxes;
  }

  drawFramelessHaloLabels(ctx, t, candidates, nodeBoxes = []) {
    if (candidates.length === 0) return;

    candidates.sort((a, b) => (b.priority - a.priority) || (b.castle.commanders - a.castle.commanders) || (a.castle.index - b.castle.index));

    const placed = [];
    const hudBoxes = this.getHudExclusionBoxes();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    for (const item of candidates) {
      const isCitadel = item.kind === 'citadel' || item.kind === 'focus';
      const isWeak = item.kind === 'weak';
      const font = isCitadel
        ? `600 11px ${t.fontSans}`
        : isWeak
          ? `600 10.5px ${t.fontMono}`
          : `500 10.5px ${t.fontSans}`;
      ctx.font = font;

      const textW = Math.ceil(ctx.measureText(item.text).width);
      const boxW = textW + 8;
      const boxH = 16;
      const extraY = item.isSelected ? 15 : 8;

      const slots = [
        { x: item.pt.x - boxW * 0.5, y: item.pt.y + item.r + extraY },
        { x: item.pt.x - boxW * 0.5, y: item.pt.y - item.r - extraY - boxH },
        { x: item.pt.x + item.r + 10, y: item.pt.y - boxH * 0.5 },
        { x: item.pt.x - item.r - 10 - boxW, y: item.pt.y - boxH * 0.5 },
      ];

      let chosen = null;
      let fallbackSlot = null;
      for (const slot of slots) {
        const box = { x: slot.x, y: slot.y, w: boxW, h: boxH };
        if (box.x < 10 || box.y < 60 || box.x + box.w > this.width - 10 || box.y + box.h > this.height - 10) {
          continue;
        }
        const hitsHud = item.priority < 100 && hudBoxes.some((hb) => rectsOverlap(box, hb, 3, 3));
        if (hitsHud) continue;
        const hitsLabel = placed.some((pb) => rectsOverlap(box, pb, 6, 4));
        if (hitsLabel) continue;
        const hitsOtherNode = nodeBoxes.some(
          (nb) => nb.index !== item.castle.index && rectsOverlap(box, nb, 2, 2),
        );
        if (!hitsOtherNode) {
          chosen = box;
          break;
        }
        if (!fallbackSlot && item.priority >= 82) {
          fallbackSlot = box;
        }
      }

      chosen = chosen || fallbackSlot;
      if (!chosen) continue;
      placed.push(chosen);

      // Lightweight frameless dark-halo typography (zero heavy black bordered boxes)
      const cx = chosen.x + chosen.w * 0.5;
      const cy = chosen.y + chosen.h * 0.5;

      ctx.shadowColor = 'rgba(4, 5, 8, 0.96)';
      ctx.shadowBlur = 5;
      ctx.lineWidth = 3.8;
      ctx.strokeStyle = rgba(t.bgObsidianRgb, 0.94);
      ctx.strokeText(item.text, cx, cy);

      ctx.shadowBlur = 0;
      ctx.fillStyle = isWeak ? t.mapWeakInk : isCitadel ? t.inkBone : t.inkMuted;
      ctx.fillText(item.text, cx, cy);
    }

    ctx.restore();
  }

  drawCodexFrameAndEdgeCompass(ctx, t) {
    const top = (this.hudInsets.top || 52) + 6;
    const inset = 7;
    const x = inset;
    const y = top;
    const w = this.width - inset * 2;
    const h = this.height - top - inset;
    if (w < 220 || h < 180) return;

    ctx.save();
    // Subtle Atlas Codex antique-gilded hairline border
    ctx.strokeStyle = rgba(t.borderBrassStrongRgb, 0.34);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Delicate antique-brass corner filigree brackets (Stitch Option 3 charm)
    const bLen = 15;
    ctx.strokeStyle = rgba(t.accentBrassRgb, 0.56);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + bLen);
    ctx.lineTo(x + 0.5, y + 0.5);
    ctx.lineTo(x + bLen, y + 0.5);
    ctx.moveTo(x + w - bLen, y + 0.5);
    ctx.lineTo(x + w - 0.5, y + 0.5);
    ctx.lineTo(x + w - 0.5, y + bLen);
    ctx.moveTo(x + 0.5, y + h - bLen);
    ctx.lineTo(x + 0.5, y + h - 0.5);
    ctx.lineTo(x + bLen, y + h - 0.5);
    ctx.moveTo(x + w - bLen, y + h - 0.5);
    ctx.lineTo(x + w - 0.5, y + h - 0.5);
    ctx.lineTo(x + w - 0.5, y + h - bLen);
    ctx.stroke();

    // Subtle N / E / S / W (С / В / Ю / З) edge compass markers on the outer frame
    // Centered cleanly within the open map span so they never touch open rails or pills
    const safeL = this.hudInsets.left > 40 ? this.hudInsets.left + 8 : x + 8;
    const safeR = this.hudInsets.right > 40 ? this.width - this.hudInsets.right - 8 : x + w - 8;
    const midX = (safeL + safeR) * 0.5;
    const midY = y + (h - 48) * 0.5;
    const dirs = this.locale === 'ru' ? ['С', 'В', 'Ю', 'З'] : ['N', 'E', 'S', 'W'];

    ctx.font = `600 11px ${t.fontDisplay}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = rgba(t.bgObsidianRgb, 0.92);
    ctx.fillStyle = rgba(t.accentBrassRgb, 0.72);

    const drawMarker = (ch, mx, my) => {
      ctx.strokeText(ch, mx, my);
      ctx.fillText(ch, mx, my);
    };

    // North (top frame center of open map)
    drawMarker(dirs[0], midX, y + 12);
    // South (just above chronology pill if open, or bottom frame)
    drawMarker(dirs[2], midX, this.height - 72);
    // West (only when left rail is collapsed so it doesn't sit behind rail)
    if (this.hudInsets.left <= 40) {
      drawMarker(dirs[3], x + 14, midY);
    }
    // East (only when right dossier is collapsed so it doesn't sit behind dossier)
    if (this.hudInsets.right <= 40) {
      drawMarker(dirs[1], x + w - 14, midY);
    }

    ctx.restore();
  }

  destroy() {
    this.resizeObserver?.disconnect();
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
  }
}
