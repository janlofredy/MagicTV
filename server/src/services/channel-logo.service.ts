const DEFAULT_ACCENT_COLOR = '#06b6d4';

const BROADCAST_PALETTE = [
  '#06b6d4', // Cyan
  '#3b82f6', // Blue
  '#8b5cf6', // Violet
  '#ec4899', // Pink
  '#ef4444', // Red
  '#f97316', // Orange
  '#f59e0b', // Amber
  '#10b981', // Emerald
  '#14b8a6', // Teal
  '#6366f1', // Indigo
];

const CURATED_CALL_SIGNS: Array<[string, string]> = [
  ['warner bros', 'WB'],
  ['universal', 'UNIV'],
  ['paramount', 'PARA'],
  ['columbia', 'COL'],
  ['new line', 'NLC'],
  ['walt disney', 'DSNY'],
  ['disney', 'DSNY'],
  ['lionsgate', 'LION'],
  ['fox', 'FOX'],
  ['sony', 'SONY'],
  ['marvel', 'MRVL'],
  ['pixar', 'PIXR'],
  ['dreamworks', 'DMWK'],
  ['a24', 'A24'],
  ['hbo', 'HBO'],
  ['netflix', 'NFLX'],
  ['shows', 'SHOWS'],
  ['movies', 'MOV'],
  ['magic tv', 'MGTV'],
  ['science fiction', 'SCIFI'],
  ['sci-fi', 'SCIFI'],
  ['action', 'ACTN'],
  ['adventure', 'ADVN'],
  ['animation', 'ANIM'],
  ['anime', 'ANIME'],
  ['comedy', 'CMDY'],
  ['crime', 'CRIME'],
  ['documentary', 'DOCS'],
  ['drama', 'DRMA'],
  ['family', 'FAM'],
  ['fantasy', 'FANT'],
  ['horror', 'HORR'],
  ['mystery', 'MYST'],
  ['romance', 'ROM'],
  ['thriller', 'THRL'],
  ['western', 'WEST'],
  ['war', 'WAR'],
  ['music', 'MUSC'],
  ['history', 'HIST'],
];

const KEYWORD_ACCENT_COLORS: Array<[string, string]> = [
  ['science fiction', '#06b6d4'],
  ['sci-fi', '#06b6d4'],
  ['action', '#ef4444'],
  ['adventure', '#f97316'],
  ['animation', '#ec4899'],
  ['anime', '#ec4899'],
  ['comedy', '#eab308'],
  ['crime', '#64748b'],
  ['documentary', '#10b981'],
  ['drama', '#6366f1'],
  ['family', '#14b8a6'],
  ['fantasy', '#8b5cf6'],
  ['horror', '#dc2626'],
  ['mystery', '#7c3aed'],
  ['romance', '#f43f5e'],
  ['thriller', '#f59e0b'],
  ['western', '#d97706'],
  ['war', '#64748b'],
  ['music', '#ec4899'],
  ['history', '#f59e0b'],
];

const NOISE_TOKENS = new Set([
  '24/7',
  '247',
  'tv',
  'channel',
  'network',
  'pictures',
  'entertainment',
  'studios',
  'studio',
  'productions',
  'films',
]);

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Derives a compact 2-6 character uppercase call sign from an explicit callSign or channel name.
 */
export function deriveCallSign(name: string, callSign?: string | null): string {
  const cleanedExplicit = callSign?.trim();
  if (cleanedExplicit) {
    return cleanedExplicit.toUpperCase().slice(0, 6);
  }

  const lowerName = name.toLowerCase();
  for (const [keyword, code] of CURATED_CALL_SIGNS) {
    if (lowerName.includes(keyword)) {
      return code;
    }
  }

  const rawWords = name
    .replace(/[^a-zA-Z0-9/\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const meaningfulWords = rawWords.filter(w => !NOISE_TOKENS.has(w.toLowerCase()));
  const words = meaningfulWords.length > 0 ? meaningfulWords : rawWords;

  if (words.length === 0) {
    return 'TV';
  }

  if (words.length === 1) {
    const clean = words[0].replace(/[^a-zA-Z0-9]/g, '');
    if (!clean) return 'TV';
    return clean.slice(0, clean.length === 5 ? 5 : 4).toUpperCase();
  }

  return words
    .map(w => w.replace(/[^a-zA-Z0-9]/g, '')[0])
    .filter(Boolean)
    .join('')
    .slice(0, 4)
    .toUpperCase() || 'TV';
}

/**
 * Validates a 6-digit hex color or falls back to default cyan.
 */
export function sanitizeAccentColor(color?: string | null): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
    return color.trim();
  }
  return DEFAULT_ACCENT_COLOR;
}

/**
 * Resolves an accent color for a channel: uses explicit valid hex if provided,
 * otherwise matches genre/keyword colors or hashes the channel name into a broadcast palette.
 */
export function resolveAccentColor(channel: { name: string; accentColor?: string | null }): string {
  if (channel.accentColor && /^#[0-9a-fA-F]{6}$/.test(channel.accentColor.trim())) {
    return channel.accentColor.trim();
  }

  const lowerName = channel.name.toLowerCase();
  for (const [keyword, hex] of KEYWORD_ACCENT_COLORS) {
    if (lowerName.includes(keyword)) {
      return hex;
    }
  }

  let hash = 0;
  for (let i = 0; i < lowerName.length; i++) {
    hash = (hash * 31 + lowerName.charCodeAt(i)) >>> 0;
  }
  return BROADCAST_PALETTE[hash % BROADCAST_PALETTE.length];
}

const MAX_HALF_CANVAS_WIDTH = 112;

/**
 * Estimates total text width as a multiple of font-size using conservative DejaVu Sans Bold metrics.
 * Kept below half the 256px canvas so Svg.Skia's un-anchored [x, x + textWidth] bounds never overflow.
 */
export function estimateTextWidthRatio(text: string): number {
  let ratio = 0;
  for (const ch of text.toUpperCase()) {
    if (ch === 'W') ratio += 1.08;
    else if (ch === 'M') ratio += 0.98;
    else if (ch === 'O' || ch === 'Q' || ch === 'G' || ch === 'D') ratio += 0.85;
    else if (ch === 'L' || ch === 'J') ratio += 0.64;
    else if (ch === 'I' || ch === '1') ratio += 0.38;
    else if (ch === '0' || (ch >= '2' && ch <= '9')) ratio += 0.72;
    else if (ch === '&') ratio += 0.9;
    else ratio += 0.8;
  }
  return ratio;
}

/**
 * Computes a font size that keeps the badge width within MAX_HALF_CANVAS_WIDTH.
 */
export function computeSafeBadgeFontSize(badge: string): number {
  const ratio = Math.max(1, estimateTextWidthRatio(badge));
  return Math.max(16, Math.min(76, Math.floor(MAX_HALF_CANVAS_WIDTH / ratio)));
}

/**
 * Generates the full-bleed 256x256 branded MagicTV SVG icon for the flagship Magic TV channel.
 */
export function generateMagicTvLogoSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" preserveAspectRatio="xMidYMid meet" overflow="hidden" role="img" aria-label="Magic TV">
  <defs>
    <clipPath id="magictv-frame">
      <rect x="0" y="0" width="256" height="256" />
    </clipPath>
    <linearGradient id="magictv-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#06b6d4" />
      <stop offset="50%" stop-color="#2563eb" />
      <stop offset="100%" stop-color="#4f46e5" />
    </linearGradient>
    <linearGradient id="magictv-screen" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0f172a" />
      <stop offset="100%" stop-color="#020617" />
    </linearGradient>
  </defs>
  <g clip-path="url(#magictv-frame)">
    <rect x="0" y="0" width="256" height="256" fill="url(#magictv-bg)" />
    <rect x="28" y="40" width="200" height="150" rx="16" fill="url(#magictv-screen)" stroke="#38bdf8" stroke-width="4" stroke-opacity="0.55" />
    <path d="M105 90 L170 115 L105 140 Z" fill="#38bdf8" />
    <rect x="110" y="190" width="36" height="20" rx="3" fill="#1e293b" />
    <rect x="78" y="210" width="100" height="8" rx="4" fill="#334155" />
  </g>
</svg>`;
}

/**
 * Generates a crisp, full-bleed 256x256 broadcast-style SVG station badge for a channel.
 */
export function generateChannelLogoSvg(channel: {
  number: number;
  name: string;
  callSign?: string | null;
  accentColor?: string | null;
}): string {
  const accent = resolveAccentColor(channel);
  const badge = deriveCallSign(channel.name, channel.callSign);

  const escapedBadge = escapeXml(badge);
  const escapedName = escapeXml(channel.name);
  const escapedNumber = escapeXml(`CH ${channel.number}`);

  const badgeFontSize = computeSafeBadgeFontSize(badge);
  const badgeY = Math.round(116 + badgeFontSize * 0.35);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" preserveAspectRatio="xMidYMid meet" overflow="hidden" role="img" aria-label="${escapedName}">
  <defs>
    <clipPath id="frame">
      <rect x="0" y="0" width="256" height="256" />
    </clipPath>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.42" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0.08" />
    </linearGradient>
    <radialGradient id="glow" cx="0.85" cy="0.15" r="0.7">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.35" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <g clip-path="url(#frame)">
    <rect x="0" y="0" width="256" height="256" fill="#0b1120" />
    <rect x="0" y="0" width="256" height="256" fill="url(#bg)" />
    <rect x="0" y="0" width="256" height="256" fill="url(#glow)" />
    <text x="128" y="${badgeY}" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="${badgeFontSize}" font-weight="900" fill="#f8fafc">${escapedBadge}</text>
    <text x="128" y="184" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="18" font-weight="800" fill="${accent}">${escapedNumber}</text>
    <rect x="0" y="246" width="256" height="10" fill="${accent}" />
  </g>
</svg>`;
}

/**
 * Safely parses a base64 data:image/* URI into a mimeType and Buffer.
 */
export function parseDataUriImage(dataUri: string): { mimeType: string; buffer: Buffer } | null {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUri.trim()
  );
  if (!match) {
    return null;
  }

  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    return null;
  }

  return { mimeType, buffer };
}
