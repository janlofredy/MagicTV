import crypto from 'crypto';
import { Readable } from 'stream';
import { Request, Response } from 'express';

const SIGNING_SECRET =
  process.env.STREAM_PROXY_SECRET || crypto.randomBytes(32).toString('hex');

export function signProxyUrl(upstreamUrl: string): string {
  const encoded = Buffer.from(upstreamUrl, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `/api/proxy/stream?u=${encoded}&s=${sig}`;
}

export function verifyProxyUrl(encodedUrl: string, sig: string): string | null {
  if (!encodedUrl || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encodedUrl)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const decoded = Buffer.from(encodedUrl, 'base64url').toString('utf8');
    const parsed = new URL(decoded);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function rewriteHlsPlaylist(content: string, upstreamBaseUrl: string): string {
  const lines = content.split(/\r?\n/);
  const rewritten = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    if (trimmed.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => {
        try {
          const resolved = new URL(uri, upstreamBaseUrl).toString();
          return `URI="${signProxyUrl(resolved)}"`;
        } catch {
          return `URI="${uri}"`;
        }
      });
    }

    try {
      const resolved = new URL(trimmed, upstreamBaseUrl).toString();
      return signProxyUrl(resolved);
    } catch {
      return line;
    }
  });

  return rewritten.join('\n');
}

export async function proxyMediaStream(
  upstreamUrl: string,
  req: Request,
  res: Response
): Promise<void> {
  const controller = new AbortController();
  const onClose = () => controller.abort();
  req.on('close', onClose);

  try {
    const headers: Record<string, string> = {};
    if (typeof req.headers.range === 'string') {
      headers['Range'] = req.headers.range;
    }

    const upstreamRes = await fetch(upstreamUrl, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      res.status(upstreamRes.status).send(`Upstream media error: ${upstreamRes.statusText}`);
      return;
    }

    const contentType = upstreamRes.headers.get('content-type') || '';
    const finalUrl = upstreamRes.url || upstreamUrl;
    const looksLikeHls =
      contentType.toLowerCase().includes('mpegurl') ||
      finalUrl.split('?')[0].toLowerCase().endsWith('.m3u8');

    if (looksLikeHls) {
      const text = await upstreamRes.text();
      const rewritten = rewriteHlsPlaylist(text, finalUrl);
      res.status(200);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.send(rewritten);
      return;
    }

    res.status(upstreamRes.status);
    if (contentType) res.setHeader('Content-Type', contentType);

    const passthroughHeaders = [
      'content-length',
      'content-range',
      'accept-ranges',
      'etag',
      'last-modified',
    ];
    for (const h of passthroughHeaders) {
      const val = upstreamRes.headers.get(h);
      if (val) res.setHeader(h, val);
    }

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');

    if (!upstreamRes.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstreamRes.body as unknown as import('stream/web').ReadableStream);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (!isAbort && !res.headersSent) {
      const msg = err instanceof Error ? err.message : 'Unknown proxy error';
      res.status(502).send(`Stream proxy error: ${msg}`);
    }
  } finally {
    req.off('close', onClose);
  }
}
