const DEFAULT_ACCENT_COLOR = '#06b6d4';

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

  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return 'TV';
  }

  if (words.length === 1) {
    return words[0].slice(0, 4).toUpperCase();
  }

  return words
    .map(w => w[0])
    .join('')
    .slice(0, 5)
    .toUpperCase();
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
 * Generates a crisp 256x256 broadcast-style SVG station badge for a channel.
 */
export function generateChannelLogoSvg(channel: {
  number: number;
  name: string;
  callSign?: string | null;
  accentColor?: string | null;
}): string {
  const accent = sanitizeAccentColor(channel.accentColor);
  const badge = deriveCallSign(channel.name, channel.callSign);
  const truncatedName =
    channel.name.length > 22 ? `${channel.name.slice(0, 21).trimEnd()}…` : channel.name;

  const escapedBadge = escapeXml(badge);
  const escapedName = escapeXml(truncatedName);
  const escapedNumber = escapeXml(`CH ${channel.number}`);

  const badgeFontSize = badge.length >= 5 ? 52 : badge.length === 4 ? 62 : 74;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="${escapedName}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a" />
      <stop offset="100%" stop-color="#020617" />
    </linearGradient>
    <radialGradient id="glow" cx="0.85" cy="0.15" r="0.65">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.32" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect x="4" y="4" width="248" height="248" rx="36" fill="url(#bg)" stroke="${accent}" stroke-opacity="0.55" stroke-width="4" />
  <rect x="4" y="4" width="248" height="248" rx="36" fill="url(#glow)" />
  <rect x="20" y="20" width="76" height="28" rx="8" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5" />
  <text x="58" y="39" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="14" font-weight="800" fill="${accent}">${escapedNumber}</text>
  <text x="128" y="146" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="${badgeFontSize}" font-weight="900" letter-spacing="2" fill="#f8fafc">${escapedBadge}</text>
  <line x1="48" y1="184" x2="208" y2="184" stroke="${accent}" stroke-opacity="0.35" stroke-width="2" stroke-linecap="round" />
  <text x="128" y="216" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="15" font-weight="700" fill="#94a3b8">${escapedName}</text>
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
