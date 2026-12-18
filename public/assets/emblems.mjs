// Pre-rasterized Path of Exile 2 Obsidian Gothic Fortress & Siege Sprites for Canvas.
// All colors derive strictly from CSS custom properties passed via getComputedStyle tokens.

function encodeSvgDataUri(svgStr) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr.replace(/\s+/g, ' ').trim())}`;
}

function rgbArrayToHex(rgb) {
  const toHex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

function mixRgb(rgb, targetRgb, t) {
  return [
    rgb[0] + (targetRgb[0] - rgb[0]) * t,
    rgb[1] + (targetRgb[1] - rgb[1]) * t,
    rgb[2] + (targetRgb[2] - rgb[2]) * t,
  ];
}

function factionCrestInnerSvg(faction, lightHex, mainHex, darkHex) {
  if (faction === 'Ezomyte') {
    return `
      <path d="M64 49 L66.5 58 L64 78 L61.5 58 Z" fill="${lightHex}"/>
      <path d="M56 59 H72 L70.2 61.8 H57.8 Z" fill="${lightHex}"/>
      <path d="M59 69 C53.5 66.5 51 61.5 52 55.5 C54.5 57.5 56.2 60.2 57 63" stroke="${mainHex}" stroke-width="2.8" stroke-linecap="round" fill="none"/>
      <path d="M69 69 C74.5 66.5 77 61.5 76 55.5 C73.5 57.5 71.8 60.2 71 63" stroke="${mainHex}" stroke-width="2.8" stroke-linecap="round" fill="none"/>
      <circle cx="64" cy="60.4" r="2.2" fill="${darkHex}" stroke="${lightHex}" stroke-width="1.2"/>
    `;
  }
  if (faction === 'Maraketh') {
    return `
      <path d="M53 69 C56.5 75.2 64 78.2 71.5 74 C66 74.2 60.8 71.5 59 66" stroke="${mainHex}" stroke-width="2.6" stroke-linecap="round" fill="none"/>
      <path d="M75 69 C71.5 75.2 64 78.2 56.5 74 C62 74.2 67.2 71.5 69 66" stroke="${mainHex}" stroke-width="2.6" stroke-linecap="round" fill="none"/>
      <path d="M64 49.5 L67.2 57.6 L75.2 60.8 L67.2 64 L64 72.1 L60.8 64 L52.8 60.8 L60.8 57.6 Z" fill="${lightHex}"/>
      <circle cx="64" cy="60.8" r="3.4" fill="${darkHex}" stroke="${lightHex}" stroke-width="1.5"/>
    `;
  }
  if (faction === 'Karui') {
    return `
      <path d="M64 50 V76" stroke="${lightHex}" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M62.6 55.5 C56.8 54 52.8 56.8 51.8 62.2 C54.8 66.5 58.6 68 62.6 66 Z" fill="${mainHex}"/>
      <path d="M65.4 55.5 C71.2 54 75.2 56.8 76.2 62.2 C73.2 66.5 69.4 68 65.4 66 Z" fill="${mainHex}"/>
      <path d="M57.5 51.5 L64 54.6 L70.5 51.5" stroke="${lightHex}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      <polygon points="64,57.5 66.6,61.5 64,65.5 61.4,61.5" fill="${darkHex}" stroke="${lightHex}" stroke-width="1.2"/>
    `;
  }
  return `<polygon points="64,53 72,62 64,71 56,62" fill="${mainHex}" stroke="${lightHex}" stroke-width="1.6"/>`;
}

function buildWatchtowerSvg(faction, colors, tokens) {
  const main = colors.hex;
  const light = rgbArrayToHex(mixRgb(colors.rgb, tokens.inkBoneRgb, 0.44));
  const dark = rgbArrayToHex(mixRgb(colors.rgb, tokens.bgObsidianRgb, 0.80));
  const deep = tokens.bgObsidian;
  const stoneTop = rgbArrayToHex(mixRgb(tokens.borderIronRgb, tokens.inkBoneRgb, 0.24));
  const stoneBot = tokens.bgSlate;
  const rim = rgbArrayToHex(mixRgb(colors.rgb, tokens.borderIronRgb, 0.25));

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
      <defs>
        <radialGradient id="ped" cx="50%" cy="45%" r="52%">
          <stop offset="0%" stop-color="${dark}"/>
          <stop offset="86%" stop-color="${deep}"/>
        </radialGradient>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${stoneTop}"/>
          <stop offset="100%" stop-color="${stoneBot}"/>
        </linearGradient>
      </defs>
      <!-- Restrained Obsidian Shield-Disc Base (zero loud glow) -->
      <circle cx="64" cy="64" r="43" fill="url(#ped)" stroke="${rim}" stroke-width="3.4"/>
      <!-- Flying Faction Pennant -->
      <line x1="64" y1="22" x2="64" y2="41" stroke="${light}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M65.4 23.8 L86 28.8 L74 33.8 L65.4 35.4 Z" fill="${main}" stroke="${light}" stroke-width="1.1"/>
      <!-- Gothic Stone Watchtower -->
      <path d="M47 41 H55 V47 H60 V41 H68 V47 H73 V41 H81 V53 L77 57 V91 H51 V57 L47 53 Z" fill="url(#wall)" stroke="${light}" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="51" y1="57" x2="77" y2="57" stroke="${main}" stroke-width="1.8"/>
      <line x1="45" y1="91" x2="83" y2="91" stroke="${main}" stroke-width="3.2" stroke-linecap="round"/>
      <rect x="61.2" y="63.5" width="5.6" height="10.5" rx="2.4" fill="${light}"/>
      <path d="M57.5 91 V82.5 C57.5 79.2 60.3 76.8 64 76.8 C67.7 76.8 70.5 79.2 70.5 82.5 V91 Z" fill="${deep}" stroke="${main}" stroke-width="1.7"/>
      <polygon points="64,49 67.2,52.2 64,55.4 60.8,52.2" fill="${main}"/>
    </svg>
  `;
}

function buildKeepSvg(faction, colors, tokens) {
  const main = colors.hex;
  const light = rgbArrayToHex(mixRgb(colors.rgb, tokens.inkBoneRgb, 0.48));
  const dark = rgbArrayToHex(mixRgb(colors.rgb, tokens.bgObsidianRgb, 0.76));
  const deep = tokens.bgObsidian;
  const stoneTop = rgbArrayToHex(mixRgb(tokens.borderIronRgb, tokens.inkBoneRgb, 0.28));
  const stoneBot = tokens.bgSlate;
  const brass = tokens.accentBrass;

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
      <defs>
        <radialGradient id="ped" cx="50%" cy="46%" r="52%">
          <stop offset="0%" stop-color="${dark}"/>
          <stop offset="84%" stop-color="${deep}"/>
        </radialGradient>
        <linearGradient id="stone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${stoneTop}"/>
          <stop offset="100%" stop-color="${stoneBot}"/>
        </linearGradient>
        <linearGradient id="roof" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${light}"/>
          <stop offset="100%" stop-color="${main}"/>
        </linearGradient>
      </defs>
      <!-- Carved Octagonal Slate Keep Pedestal -->
      <polygon points="46,18 82,18 110,46 110,82 82,110 46,110 18,82 18,46" fill="url(#ped)" stroke="${main}" stroke-width="3.6" stroke-linejoin="round"/>
      <polygon points="49,23 79,23 105,49 105,79 79,105 49,105 23,79 23,49" fill="none" stroke="${brass}" stroke-opacity="0.32" stroke-width="1.3"/>
      <!-- Twin Flanking Spires -->
      <polygon points="39,25 48,46 30,46" fill="url(#roof)" stroke="${light}" stroke-width="1.5" stroke-linejoin="round"/>
      <polygon points="89,25 98,46 80,46" fill="url(#roof)" stroke="${light}" stroke-width="1.5" stroke-linejoin="round"/>
      <!-- Double-Turreted Gothic Keep -->
      <path d="M31 46 H47 V56 H53 V39 H59 V45 H69 V39 H75 V56 H81 V46 H97 V94 H31 Z" fill="url(#stone)" stroke="${light}" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="31" y1="62" x2="97" y2="62" stroke="${brass}" stroke-opacity="0.72" stroke-width="1.8"/>
      <line x1="27" y1="94" x2="101" y2="94" stroke="${main}" stroke-width="3.6" stroke-linecap="round"/>
      <rect x="37" y="68" width="4.5" height="10" rx="2" fill="${light}"/>
      <rect x="86.5" y="68" width="4.5" height="10" rx="2" fill="${light}"/>
      <path d="M55 94 V79 C55 74 59 70.5 64 70.5 C69 70.5 73 74 73 79 V94 Z" fill="${deep}" stroke="${brass}" stroke-width="1.8"/>
      <circle cx="64" cy="54" r="10.2" fill="${deep}" stroke="${main}" stroke-width="2.2"/>
      <g transform="translate(64,54) scale(0.55) translate(-64,-62)">
        ${factionCrestInnerSvg(faction, light, main, deep)}
      </g>
    </svg>
  `;
}

function buildCitadelSvg(faction, colors, tokens) {
  const main = colors.hex;
  const light = rgbArrayToHex(mixRgb(colors.rgb, tokens.inkBoneRgb, 0.54));
  const dark = rgbArrayToHex(mixRgb(colors.rgb, tokens.bgObsidianRgb, 0.72));
  const deep = tokens.bgObsidian;
  const brass = tokens.accentBrass;
  const brassBright = rgbArrayToHex(mixRgb(tokens.accentBrassRgb, tokens.inkBoneRgb, 0.42));
  const wallTop = rgbArrayToHex(mixRgb(tokens.borderIronRgb, tokens.inkBoneRgb, 0.34));
  const wallMid = tokens.bgBezel;
  const wallBot = tokens.bgSlate;

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
      <defs>
        <radialGradient id="ped" cx="50%" cy="46%" r="52%">
          <stop offset="0%" stop-color="${dark}"/>
          <stop offset="80%" stop-color="${deep}"/>
        </radialGradient>
        <linearGradient id="citWall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${wallTop}"/>
          <stop offset="55%" stop-color="${wallMid}"/>
          <stop offset="100%" stop-color="${wallBot}"/>
        </linearGradient>
        <linearGradient id="spire" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${brassBright}"/>
          <stop offset="45%" stop-color="${main}"/>
          <stop offset="100%" stop-color="${dark}"/>
        </linearGradient>
      </defs>
      <!-- Sculpted Obsidian-Gilded Citadel Shield-Octagon -->
      <polygon points="64,11 96,23 115,54 110,89 85,113 43,113 18,89 13,54 32,23" fill="url(#ped)" stroke="${brass}" stroke-width="2.6" stroke-linejoin="round"/>
      <polygon points="64,16 91,27 109,55 104,86 82,108 46,108 24,86 19,55 37,27" fill="none" stroke="${main}" stroke-width="3.2" stroke-linejoin="round"/>
      <!-- Finials -->
      <circle cx="64" cy="12" r="3" fill="${brassBright}"/>
      <circle cx="113" cy="54" r="2.4" fill="${brass}"/>
      <circle cx="15" cy="54" r="2.4" fill="${brass}"/>
      <!-- Soaring Cathedral Spire + Flanking Bastion Steeples -->
      <polygon points="64,16 74,44 54,44" fill="url(#spire)" stroke="${brassBright}" stroke-width="1.6" stroke-linejoin="round"/>
      <polygon points="34,30 43,51 25,51" fill="url(#spire)" stroke="${light}" stroke-width="1.4" stroke-linejoin="round"/>
      <polygon points="94,30 103,51 85,51" fill="url(#spire)" stroke="${light}" stroke-width="1.4" stroke-linejoin="round"/>
      <!-- Multi-tiered Citadel Masonry & Flying Buttresses -->
      <path d="M25 51 H43 V61 H49 V44 H79 V61 H85 V51 H103 V96 H25 Z" fill="url(#citWall)" stroke="${brassBright}" stroke-width="2.1" stroke-linejoin="round"/>
      <path d="M19 72 L25 65 V96 H19 Z M109 72 L103 65 V96 H109 Z" fill="${wallMid}" stroke="${brass}" stroke-width="1.6"/>
      <line x1="25" y1="65" x2="103" y2="65" stroke="${brass}" stroke-width="2.1"/>
      <line x1="17" y1="96" x2="111" y2="96" stroke="${brassBright}" stroke-width="3.6" stroke-linecap="round"/>
      <rect x="31.5" y="71" width="5" height="12" rx="2.4" fill="${brassBright}"/>
      <rect x="91.5" y="71" width="5" height="12" rx="2.4" fill="${brassBright}"/>
      <path d="M53.5 96 V80 C53.5 74 58.2 70 64 70 C69.8 70 74.5 74 74.5 80 V96 Z" fill="${deep}" stroke="${brassBright}" stroke-width="2"/>
      <line x1="64" y1="71" x2="64" y2="95" stroke="${brass}" stroke-opacity="0.55" stroke-width="1.3"/>
      <circle cx="64" cy="56" r="13.2" fill="${deep}" stroke="${brassBright}" stroke-width="2.2"/>
      <circle cx="64" cy="56" r="10.8" fill="none" stroke="${main}" stroke-width="1.7"/>
      <g transform="translate(64,56) scale(0.71) translate(-64,-62)">
        ${factionCrestInnerSvg(faction, light, main, deep)}
      </g>
    </svg>
  `;
}

function buildSiegeSwordsSvg(tokens) {
  const danger = tokens.statusDanger;
  const bone = tokens.inkBone;
  const brass = tokens.accentBrass;
  const deep = tokens.bgObsidian;

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <circle cx="32" cy="32" r="26" fill="${deep}" fill-opacity="0.94" stroke="${danger}" stroke-width="4.2"/>
      <path d="M18 18 L46 46 M46 18 L18 46" stroke="${bone}" stroke-width="4.8" stroke-linecap="round"/>
      <path d="M16 25 L25 16 M39 16 L48 25" stroke="${brass}" stroke-width="3.8" stroke-linecap="round"/>
      <path d="M19 39 L25 45 M45 39 L39 45" stroke="${brass}" stroke-width="4.2" stroke-linecap="round"/>
      <circle cx="32" cy="32" r="4.8" fill="${danger}" stroke="${deep}" stroke-width="2"/>
    </svg>
  `;
}

export function getFortressTier(commanders) {
  const n = Number(commanders) || 0;
  if (n >= 100) return 'citadel';
  if (n >= 10) return 'keep';
  return 'watchtower';
}

export class Poe2SpriteAtlas {
  constructor(onReady) {
    this.onReady = onReady;
    this.sprites = new Map();
    this.images = new Map();
    this.themeSignature = '';
  }

  ensureTheme(tokens) {
    const sig = [
      tokens.factions.Ezomyte.hex,
      tokens.factions.Maraketh.hex,
      tokens.factions.Karui.hex,
      tokens.factions.Unknown.hex,
      tokens.accentBrass,
      tokens.statusDanger,
      tokens.bgObsidian,
      tokens.bgSlate,
      tokens.borderIron,
    ].join('|');

    if (sig === this.themeSignature) return;
    this.themeSignature = sig;
    this.sprites.clear();

    const factionNames = ['Ezomyte', 'Maraketh', 'Karui', 'Unknown'];
    const tiers = [
      ['watchtower', buildWatchtowerSvg],
      ['keep', buildKeepSvg],
      ['citadel', buildCitadelSvg],
    ];

    for (const faction of factionNames) {
      const colors = tokens.factions[faction] || tokens.factions.Unknown;
      for (const [tier, builder] of tiers) {
        const key = `${faction}:${tier}`;
        const svg = builder(faction, colors, tokens);
        this.rasterizeSvg(key, svg, 128);
      }
    }

    this.rasterizeSvg('siege:swords', buildSiegeSwordsSvg(tokens), 64);
  }

  rasterizeSvg(key, svgMarkup, size) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      octx.clearRect(0, 0, size, size);
      octx.drawImage(img, 0, 0, size, size);
      this.sprites.set(key, off);
      this.onReady?.();
    };
    img.src = encodeSvgDataUri(svgMarkup);
    this.images.set(key, img);
  }

  getCastleSprite(faction, commanders) {
    const known = ['Ezomyte', 'Maraketh', 'Karui'].includes(faction) ? faction : 'Unknown';
    const tier = getFortressTier(commanders);
    return this.sprites.get(`${known}:${tier}`) || null;
  }

  getSiegeBadge() {
    return this.sprites.get('siege:swords') || null;
  }
}
