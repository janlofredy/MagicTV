import { describe, it, expect, afterEach } from 'vitest';
import { getPublicBaseUrl } from '../utils/url.js';
import {
  rewriteHlsPlaylist,
  signProxyUrl,
  verifyProxyUrl,
} from '../services/stream-proxy.service.js';

describe('Domain & Reverse Proxy Support', () => {
  const originalBaseUrl = process.env.BASE_URL;

  afterEach(() => {
    if (originalBaseUrl === undefined) {
      delete process.env.BASE_URL;
    } else {
      process.env.BASE_URL = originalBaseUrl;
    }
  });

  describe('getPublicBaseUrl', () => {
    it('uses X-Forwarded-Proto and X-Forwarded-Host behind HTTPS reverse proxies', () => {
      delete process.env.BASE_URL;
      const mockReq = {
        protocol: 'http',
        get: (name: string) => {
          const key = name.toLowerCase();
          if (key === 'x-forwarded-proto') return 'https, http';
          if (key === 'x-forwarded-host') return 'tv.example.com, internal:8000';
          if (key === 'host') return 'internal:8000';
          return undefined;
        },
      };

      expect(getPublicBaseUrl(mockReq as any)).toBe('https://tv.example.com');
    });

    it('falls back to req.protocol and Host header when forwarded headers are absent', () => {
      delete process.env.BASE_URL;
      const mockReq = {
        protocol: 'https',
        get: (name: string) => (name.toLowerCase() === 'host' ? 'magictv.local:8443' : undefined),
      };

      expect(getPublicBaseUrl(mockReq as any)).toBe('https://magictv.local:8443');
    });

    it('honors BASE_URL override and strips trailing slashes', () => {
      process.env.BASE_URL = 'https://custom.magictv.io/';
      const mockReq = {
        protocol: 'http',
        get: () => 'localhost:8000',
      };

      expect(getPublicBaseUrl(mockReq as any)).toBe('https://custom.magictv.io');
    });
  });

  describe('signProxyUrl & verifyProxyUrl', () => {
    it('round-trips valid http(s) URLs and rejects tampered signatures or payloads', () => {
      const target = 'http://192.168.1.50:8096/Videos/abc/master.m3u8?api_key=secret';
      const signed = signProxyUrl(target);
      expect(signed.startsWith('/api/proxy/stream?u=')).toBe(true);

      const url = new URL(`http://localhost${signed}`);
      const u = url.searchParams.get('u')!;
      const s = url.searchParams.get('s')!;

      expect(verifyProxyUrl(u, s)).toBe(target);
      expect(verifyProxyUrl(u, `${s}tampered`)).toBeNull();
      expect(verifyProxyUrl(Buffer.from('http://evil.local').toString('base64url'), s)).toBeNull();
    });
  });

  describe('rewriteHlsPlaylist', () => {
    it('rewrites relative segments, variant playlists, and URI attributes into signed proxy URLs', () => {
      const playlist = [
        '#EXTM3U',
        '#EXT-X-VERSION:6',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="English",URI="audio/eng.m3u8"',
        '#EXT-X-MAP:URI="init.mp4"',
        '#EXTINF:6.000,',
        'seg0001.ts',
        'https://cdn.example.com/seg0002.ts',
      ].join('\n');

      const base = 'http://192.168.1.50:8096/Videos/123/hls1/main/';
      const rewritten = rewriteHlsPlaylist(playlist, base);
      const lines = rewritten.split('\n');

      expect(lines[0]).toBe('#EXTM3U');
      expect(lines[2]).toContain('URI="/api/proxy/stream?u=');
      expect(lines[3]).toContain('URI="/api/proxy/stream?u=');
      expect(lines[5].startsWith('/api/proxy/stream?u=')).toBe(true);
      expect(lines[6].startsWith('/api/proxy/stream?u=')).toBe(true);

      // Verify decoded URLs match the expected resolved upstream URLs
      const seg1Url = new URL(`http://localhost${lines[5]}`);
      expect(
        verifyProxyUrl(seg1Url.searchParams.get('u')!, seg1Url.searchParams.get('s')!)
      ).toBe('http://192.168.1.50:8096/Videos/123/hls1/main/seg0001.ts');

      const seg2Url = new URL(`http://localhost${lines[6]}`);
      expect(
        verifyProxyUrl(seg2Url.searchParams.get('u')!, seg2Url.searchParams.get('s')!)
      ).toBe('https://cdn.example.com/seg0002.ts');
    });
  });
});
