import { Router } from 'express';
import { prisma } from '../db.js';
import { proxyMediaStream, verifyProxyUrl } from '../services/stream-proxy.service.js';
import { findBreakAudioPath } from '../services/break-clip.service.js';

const router = Router();

// GET /api/proxy/break-audio - Serve bundled CC-BY bathroom break music
router.get('/break-audio', (_req, res) => {
  const audioPath = findBreakAudioPath();
  if (!audioPath) {
    return res.status(404).send('Break audio asset not found');
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(audioPath);
});

// GET /api/proxy/stream?u=<base64url>&s=<hmac>
router.get('/stream', async (req, res) => {
  const u = typeof req.query.u === 'string' ? req.query.u : '';
  const s = typeof req.query.s === 'string' ? req.query.s : '';
  const targetUrl = verifyProxyUrl(u, s);

  if (!targetUrl) {
    return res.status(403).send('Invalid or expired stream proxy signature');
  }

  await proxyMediaStream(targetUrl, req, res);
});

// GET /api/proxy/image?mediaId=...&type=poster|backdrop
router.get('/image', async (req, res) => {
  const { mediaId, type = 'poster' } = req.query;

  if (!mediaId || typeof mediaId !== 'string') {
    return res.status(400).send('Missing mediaId');
  }

  try {
    const item = await prisma.mediaItem.findUnique({
      where: { id: mediaId },
      include: { server: true },
    });

    if (!item) {
      return res.status(404).send('Media item not found');
    }

    const candidateUrls: string[] = [];
    const server = item.server;
    const rawPath = type === 'backdrop' ? item.backdropUrl : item.posterUrl;

    if (!rawPath && !(type === 'series' && server.type === 'jellyfin' && item.seriesId)) {
      return res.status(404).send('No image available');
    }

    if (rawPath && (rawPath.startsWith('http://') || rawPath.startsWith('https://'))) {
      candidateUrls.push(rawPath);
    } else if (server.type === 'plex' && rawPath) {
      candidateUrls.push(`${server.url.replace(/\/+$/, '')}${rawPath}?X-Plex-Token=${server.token}`);
    } else if (server.type === 'jellyfin') {
      const base = server.url.replace(/\/+$/, '');
      if (type === 'series' && item.seriesId) {
        candidateUrls.push(`${base}/Items/${item.seriesId}/Images/Primary?api_key=${server.token}`);
      }
      const imgType = type === 'backdrop' ? 'Backdrop' : 'Primary';
      candidateUrls.push(`${base}/Items/${item.serverItemId}/Images/${imgType}?api_key=${server.token}`);
    }

    if (candidateUrls.length === 0) {
      return res.status(404).send('Could not construct image URL');
    }

    let imageRes: Response | null = null;
    for (const targetUrl of candidateUrls) {
      try {
        const resAttempt = await fetch(targetUrl, {
          signal: AbortSignal.timeout(10000),
        });
        if (resAttempt.ok) {
          imageRes = resAttempt;
          break;
        }
      } catch {
        // Try next candidate URL
      }
    }

    if (!imageRes) {
      return res.status(502).send('Failed to fetch upstream image');
    }

    const contentType = imageRes.headers.get('content-type') || 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');

    const buffer = Buffer.from(await imageRes.arrayBuffer());
    res.send(buffer);
  } catch (err: any) {
    res.status(500).send(`Image proxy error: ${err.message}`);
  }
});

export default router;
