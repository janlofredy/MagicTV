import { prisma } from '../db.js';
import type { Channel, MediaItem, MediaServer } from '@prisma/client';

export interface ResolvedArtwork {
  buffer: Buffer;
  contentType: string;
}

export function resolveGenreAliases(genre: string): string[] {
  const lower = genre.trim().toLowerCase();
  if (lower === 'sci-fi') return [genre.trim(), 'Science Fiction'];
  if (lower === 'science fiction') return [genre.trim(), 'Sci-Fi'];
  return [genre.trim()];
}

export function buildMediaItemPosterUrls(
  item: Pick<MediaItem, 'posterUrl' | 'seriesId' | 'serverItemId'> & {
    server: Pick<MediaServer, 'type' | 'url' | 'token'>;
  },
  preferSeries: boolean
): string[] {
  if (item.posterUrl && (item.posterUrl.startsWith('http://') || item.posterUrl.startsWith('https://'))) {
    return [item.posterUrl];
  }

  const base = item.server.url.replace(/\/+$/, '');
  const urls: string[] = [];

  if (item.server.type === 'jellyfin') {
    if (preferSeries && item.seriesId) {
      urls.push(`${base}/Items/${item.seriesId}/Images/Primary?api_key=${item.server.token}`);
    }
    urls.push(`${base}/Items/${item.serverItemId}/Images/Primary?api_key=${item.server.token}`);
  } else if (item.server.type === 'plex' && item.posterUrl) {
    urls.push(`${base}${item.posterUrl}?X-Plex-Token=${item.server.token}`);
  }

  return urls;
}

async function fetchFirstOkImage(urls: string[]): Promise<ResolvedArtwork | null> {
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length > 0) {
          return {
            buffer,
            contentType: res.headers.get('content-type') || 'image/jpeg',
          };
        }
      }
    } catch {
      // Try next candidate URL
    }
  }
  return null;
}

export async function fetchChannelArtwork(channel: Channel): Promise<ResolvedArtwork | null> {
  // 1. Legacy relative upstream path (e.g. Jellyfin /Items/... or Plex /library/...)
  if (channel.logoUrl && channel.logoUrl.startsWith('/') && !channel.logoUrl.startsWith('/api/')) {
    let item = await prisma.mediaItem.findFirst({
      where: { posterUrl: channel.logoUrl },
      include: { server: true },
    });
    if (!item) {
      item = await prisma.mediaItem.findFirst({
        where: { seriesName: channel.name },
        include: { server: true },
      });
    }
    if (item?.server) {
      const base = item.server.url.replace(/\/+$/, '');
      const candidateUrls: string[] = [];
      if (item.server.type === 'jellyfin') {
        if (item.seriesId) {
          candidateUrls.push(`${base}/Items/${item.seriesId}/Images/Primary?api_key=${item.server.token}`);
        }
        candidateUrls.push(`${base}${channel.logoUrl}?api_key=${item.server.token}`);
      } else if (item.server.type === 'plex') {
        candidateUrls.push(`${base}${channel.logoUrl}?X-Plex-Token=${item.server.token}`);
      }
      const img = await fetchFirstOkImage(candidateUrls);
      if (img) return img;
    }
  }

  let rules: Record<string, any> = {};
  if (channel.rules) {
    try {
      rules = JSON.parse(channel.rules) || {};
    } catch {
      rules = {};
    }
  }

  const activeServer = await prisma.mediaServer.findFirst({
    where: { isActive: true, type: { not: 'demo' } },
  });

  const studioName: string | null =
    Array.isArray(rules.studios) && rules.studios.length > 0
      ? String(rules.studios[0]).trim()
      : channel.groupTitle === 'Studios'
        ? channel.name.replace(/\s+TV$/i, '').trim()
        : null;

  const libraryName: string | null =
    Array.isArray(rules.libraries) && rules.libraries.length > 0
      ? String(rules.libraries[0]).trim()
      : channel.groupTitle === 'Libraries'
        ? channel.name.replace(/\s+Channel$/i, '').trim()
        : null;

  const genreName: string | null =
    Array.isArray(rules.genres) && rules.genres.length > 0
      ? String(rules.genres[0]).trim()
      : channel.groupTitle === 'Genres'
        ? channel.name.replace(/\s+24\/7$/i, '').trim()
        : null;

  // A. Studio channels -> Jellyfin Studio Logo / Primary / Thumb
  if (studioName && activeServer?.type === 'jellyfin') {
    const base = activeServer.url.replace(/\/+$/, '');
    const encoded = encodeURIComponent(studioName);
    const img = await fetchFirstOkImage([
      `${base}/Studios/${encoded}/Images/Logo?api_key=${activeServer.token}`,
      `${base}/Studios/${encoded}/Images/Primary?api_key=${activeServer.token}`,
      `${base}/Studios/${encoded}/Images/Thumb?api_key=${activeServer.token}`,
    ]);
    if (img) return img;
  }

  // B. Library channels -> Jellyfin Library Primary image
  if (libraryName) {
    const lib = await prisma.mediaLibrary.findFirst({
      where: { name: libraryName },
      include: { server: true },
    });
    if (lib?.server?.type === 'jellyfin') {
      const base = lib.server.url.replace(/\/+$/, '');
      const img = await fetchFirstOkImage([
        `${base}/Items/${lib.serverSectionId}/Images/Primary?api_key=${lib.server.token}`,
      ]);
      if (img) return img;
    }
  }

  // C. Genre channels -> Jellyfin Genre Primary image
  if (genreName && activeServer?.type === 'jellyfin') {
    const base = activeServer.url.replace(/\/+$/, '');
    const genreUrls = resolveGenreAliases(genreName).map(
      alias => `${base}/Genres/${encodeURIComponent(alias)}/Images/Primary?api_key=${activeServer.token}`
    );
    const img = await fetchFirstOkImage(genreUrls);
    if (img) return img;
  }

  // D. Representative Movie / Show Poster fallback (skip flagship Magic TV so it uses its branded icon)
  if (channel.name.toLowerCase() !== 'magic tv') {
    let repItem: (MediaItem & { server: MediaServer }) | null = null;
    const preferSeries = Boolean(Array.isArray(rules.seriesNames) && rules.seriesNames.length > 0);

    if (preferSeries) {
      repItem = await prisma.mediaItem.findFirst({
        where: { seriesName: String(rules.seriesNames[0]), posterUrl: { not: null } },
        include: { server: true },
        orderBy: { rating: 'desc' },
      });
    } else if (studioName) {
      repItem = await prisma.mediaItem.findFirst({
        where: { studios: { contains: studioName }, posterUrl: { not: null } },
        include: { server: true },
        orderBy: { rating: 'desc' },
      });
    } else if (genreName) {
      repItem = await prisma.mediaItem.findFirst({
        where: { genres: { contains: genreName }, posterUrl: { not: null } },
        include: { server: true },
        orderBy: { rating: 'desc' },
      });
    } else if (libraryName) {
      repItem = await prisma.mediaItem.findFirst({
        where: { libraryName, posterUrl: { not: null } },
        include: { server: true },
        orderBy: { rating: 'desc' },
      });
    } else {
      const sched = await prisma.programSchedule.findFirst({
        where: { channelId: channel.id },
        include: { mediaItem: { include: { server: true } } },
        orderBy: { startTime: 'asc' },
      });
      if (sched?.mediaItem?.posterUrl) {
        repItem = sched.mediaItem;
      }
    }

    if (repItem?.server) {
      const img = await fetchFirstOkImage(buildMediaItemPosterUrls(repItem, preferSeries));
      if (img) return img;
    }
  }

  return null;
}
