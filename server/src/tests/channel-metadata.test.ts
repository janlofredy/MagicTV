import { describe, it, expect } from 'vitest';
import {
  deriveCallSign,
  generateChannelLogoSvg,
  generateMagicTvLogoSvg,
  parseDataUriImage,
  resolveAccentColor,
  estimateTextWidthRatio,
  computeSafeBadgeFontSize,
} from '../services/channel-logo.service.js';
import {
  resolveGenreAliases,
  buildMediaItemPosterUrls,
} from '../services/channel-artwork.service.js';
import { IptvService } from '../services/iptv.service.js';

describe('Channel Metadata & Logo Service', () => {
  describe('deriveCallSign', () => {
    it('uses explicit callSign uppercased and trimmed up to 6 characters', () => {
      expect(deriveCallSign('Magic Cinema', ' mgtv ')).toBe('MGTV');
      expect(deriveCallSign('Long Channel', 'abcdefgh')).toBe('ABCDEF');
    });

    it('maps curated genres, studios, and flagship names to distinct call signs', () => {
      expect(deriveCallSign('Magic TV')).toBe('MGTV');
      expect(deriveCallSign('Action 24/7')).toBe('ACTN');
      expect(deriveCallSign('Adventure 24/7')).toBe('ADVN');
      expect(deriveCallSign('Animation 24/7')).toBe('ANIM');
      expect(deriveCallSign('Science Fiction 24/7')).toBe('SCIFI');
      expect(deriveCallSign('Warner Bros. Pictures TV')).toBe('WB');
      expect(deriveCallSign('Shows Channel')).toBe('SHOWS');
    });

    it('strips trailing noise tokens and derives clean codes for custom names', () => {
      expect(deriveCallSign('Retro Classics Channel')).toBe('RC');
      expect(deriveCallSign('Cinema 24/7')).toBe('CINE');
      expect(deriveCallSign('HBO')).toBe('HBO');
    });
  });

  describe('resolveAccentColor', () => {
    it('uses explicit valid hex accentColor when provided', () => {
      expect(resolveAccentColor({ name: 'Action 24/7', accentColor: '#123456' })).toBe('#123456');
    });

    it('maps genre keywords to distinct colors and deterministically hashes others', () => {
      expect(resolveAccentColor({ name: 'Action 24/7' })).toBe('#ef4444');
      expect(resolveAccentColor({ name: 'Comedy 24/7' })).toBe('#eab308');
      const studioColor = resolveAccentColor({ name: 'Lionsgate TV' });
      expect(studioColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(resolveAccentColor({ name: 'Lionsgate TV' })).toBe(studioColor);
    });
  });

  describe('computeSafeBadgeFontSize', () => {
    it('keeps estimated text width within half-canvas width (112px) for wide badges', () => {
      for (const badge of ['DRMA', 'SHORT', 'MOVIE', 'CRIME', 'WWWWWW', 'SCIFI']) {
        const fontSize = computeSafeBadgeFontSize(badge);
        expect(estimateTextWidthRatio(badge) * fontSize).toBeLessThanOrEqual(112);
        expect(fontSize).toBeGreaterThanOrEqual(16);
        expect(fontSize).toBeLessThanOrEqual(76);
      }
    });
  });

  describe('generateChannelLogoSvg', () => {
    it('generates full-bleed SVG with clipPath, overflow hidden, channel number, callSign, and accent color', () => {
      const svg = generateChannelLogoSvg({
        number: 7,
        name: 'Sci-Fi Classics',
        callSign: 'SCIFI',
        accentColor: '#a855f7',
      });

      expect(svg).toContain('<svg');
      expect(svg).toContain('overflow="hidden"');
      expect(svg).toContain('<clipPath id="frame">');
      expect(svg).toContain('CH 7');
      expect(svg).toContain('SCIFI');
      expect(svg).toContain('#a855f7');
      expect(svg).toContain(`font-size="${computeSafeBadgeFontSize('SCIFI')}"`);
    });

    it('escapes XML special characters safely and uses keyword/palette fallback color', () => {
      const svg = generateChannelLogoSvg({
        number: 1,
        name: 'Tom & <"TV">',
        callSign: 'T&J',
        accentColor: 'invalid-color',
      });

      expect(svg).toContain('aria-label="Tom &amp; &lt;&quot;TV&quot;&gt;"');
      expect(svg).toContain('T&amp;J');
      expect(svg).toMatch(/fill="#[0-9a-f]{6}"/i);
    });
  });

  describe('parseDataUriImage', () => {
    it('parses valid base64 PNG and SVG data URIs', () => {
      const pngBase64 = Buffer.from('fake-png-bytes').toString('base64');
      const parsedPng = parseDataUriImage(`data:image/png;base64,${pngBase64}`);
      expect(parsedPng).not.toBeNull();
      expect(parsedPng?.mimeType).toBe('image/png');
      expect(parsedPng?.buffer.toString()).toBe('fake-png-bytes');

      const svgBase64 = Buffer.from('<svg></svg>').toString('base64');
      const parsedSvg = parseDataUriImage(`data:image/svg+xml;base64,${svgBase64}`);
      expect(parsedSvg?.mimeType).toBe('image/svg+xml');
    });

    it('rejects non-image or malformed data URIs', () => {
      expect(parseDataUriImage('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
      expect(parseDataUriImage('not-a-data-uri')).toBeNull();
      expect(parseDataUriImage('data:image/png;base64,')).toBeNull();
    });
  });

  describe('generateMagicTvLogoSvg', () => {
    it('generates full-bleed 256x256 branded MagicTV SVG', () => {
      const svg = generateMagicTvLogoSvg();
      expect(svg).toContain('viewBox="0 0 256 256"');
      expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
      expect(svg).toContain('overflow="hidden"');
      expect(svg).toContain('aria-label="Magic TV"');
    });
  });

  describe('Channel Artwork Helpers', () => {
    it('resolves genre aliases between Sci-Fi and Science Fiction', () => {
      expect(resolveGenreAliases('Sci-Fi')).toEqual(['Sci-Fi', 'Science Fiction']);
      expect(resolveGenreAliases('Science Fiction')).toEqual(['Science Fiction', 'Sci-Fi']);
      expect(resolveGenreAliases('Action')).toEqual(['Action']);
    });

    it('builds poster URLs for Jellyfin series/movies, Plex, and external URLs', () => {
      expect(
        buildMediaItemPosterUrls(
          {
            posterUrl: '/Items/ep1/Images/Primary',
            seriesId: 'series1',
            serverItemId: 'ep1',
            server: { type: 'jellyfin', url: 'http://jf:8096/', token: 'tok' },
          },
          true
        )
      ).toEqual([
        'http://jf:8096/Items/series1/Images/Primary?api_key=tok',
        'http://jf:8096/Items/ep1/Images/Primary?api_key=tok',
      ]);

      expect(
        buildMediaItemPosterUrls(
          {
            posterUrl: '/library/metadata/99/thumb/1',
            seriesId: null,
            serverItemId: '99',
            server: { type: 'plex', url: 'http://plex:32400', token: 'ptok' },
          },
          false
        )
      ).toEqual(['http://plex:32400/library/metadata/99/thumb/1?X-Plex-Token=ptok']);

      expect(
        buildMediaItemPosterUrls(
          {
            posterUrl: 'https://img.example.com/poster.jpg',
            seriesId: null,
            serverItemId: '1',
            server: { type: 'jellyfin', url: 'http://jf:8096', token: 'tok' },
          },
          false
        )
      ).toEqual(['https://img.example.com/poster.jpg']);
    });
  });

  describe('IptvService.resolveChannelLogoUrl', () => {
    const baseUrl = 'http://localhost:8000';

    it('preserves absolute http(s) URLs', () => {
      expect(
        IptvService.resolveChannelLogoUrl(
          { id: 'ch1', logoUrl: 'https://cdn.example.com/logo.png' },
          baseUrl
        )
      ).toBe('https://cdn.example.com/logo.png');
    });

    it('prefixes /api/ relative paths with baseUrl and routes legacy upstream paths to /api/channels/:id/logo', () => {
      expect(
        IptvService.resolveChannelLogoUrl(
          { id: 'ch1', logoUrl: '/api/proxy/image?mediaId=m1' },
          baseUrl
        )
      ).toBe('http://localhost:8000/api/proxy/image?mediaId=m1');

      expect(
        IptvService.resolveChannelLogoUrl(
          { id: 'ch33', logoUrl: '/Items/abc/Images/Primary' },
          baseUrl
        )
      ).toBe('http://localhost:8000/api/channels/ch33/logo');

      expect(
        IptvService.resolveChannelLogoUrl(
          { id: 'ch34', logoUrl: '/library/metadata/123/thumb/456' },
          baseUrl
        )
      ).toBe('http://localhost:8000/api/channels/ch34/logo');
    });

    it('falls back to /api/channels/:id/logo for data URIs and null logos', () => {
      expect(
        IptvService.resolveChannelLogoUrl(
          { id: 'ch1', logoUrl: 'data:image/png;base64,AAAA' },
          baseUrl
        )
      ).toBe('http://localhost:8000/api/channels/ch1/logo');

      expect(
        IptvService.resolveChannelLogoUrl({ id: 'ch1', logoUrl: null }, baseUrl)
      ).toBe('http://localhost:8000/api/channels/ch1/logo');
    });
  });
});
