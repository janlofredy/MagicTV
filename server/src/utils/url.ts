import { Request } from 'express';

/**
 * Resolves the public-facing base URL (protocol + host) for MagicTV,
 * respecting BASE_URL env var and reverse proxy X-Forwarded-* headers.
 */
export function getPublicBaseUrl(req: Pick<Request, 'get' | 'protocol'>): string {
  if (process.env.BASE_URL && process.env.BASE_URL.trim()) {
    return process.env.BASE_URL.trim().replace(/\/+$/, '');
  }

  const forwardedProto = req.get('x-forwarded-proto');
  const proto = forwardedProto
    ? forwardedProto.split(',')[0].trim()
    : (req.protocol || 'http');

  const forwardedHost = req.get('x-forwarded-host');
  const host = forwardedHost
    ? forwardedHost.split(',')[0].trim()
    : (req.get('host') || 'localhost:8000');

  return `${proto}://${host}`;
}
