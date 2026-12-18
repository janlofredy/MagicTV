import { describe, it, expect } from 'vitest';
import {
  deriveCallSign,
  generateChannelLogoSvg,
  parseDataUriImage,
} from '../services/channel-logo.service.js';
import { IptvService } from '../services/iptv.service.js';

describe('Channel Metadata & Logo Service', () => {
  describe('deriveCallSign', () => {
    it('uses explicit callSign uppercased and trimmed up to 6 characters', () => {
      expect(deriveCallSign('Magic Cinema', ' mgtv ')).toBe('MGTV');
      expect(deriveCallSign('Long Channel', 'abcdefgh')).toBe('ABCDEF');
    });

    it('derives initials for multi-word channel names', () => {
      expect(deriveCallSign('Retro Sci-Fi & Action')).toBe('RSFA');
      expect(deriveCallSign('Prime Time Classics')).toBe('PTC');
    });

    it('truncates single-word channel names to 4 uppercase characters', () => {
      expect(deriveCallSign('Cinema')).toBe('CINE');
      expect(deriveCallSign('HBO')).toBe('HBO');
    });
  });

  describe('generateChannelLogoSvg', () => {
    it('generates valid SVG containing channel number, callSign, and accent color', () => {
      const svg = generateChannelLogoSvg({
        number: 7,
        name: 'Sci-Fi Classics',
        callSign: 'SCIFI',
        accentColor: '#a855f7',
      });

      expect(svg).toContain('<svg');
      expect(svg).toContain('CH 7');
      expect(svg).toContain('SCIFI');
      expect(svg).toContain('#a855f7');
    });

    it('escapes XML special characters safely', () => {
      const svg = generateChannelLogoSvg({
        number: 1,
        name: 'Tom & <"TV">',
        callSign: 'T&J',
        accentColor: 'invalid-color',
      });

      expect(svg).toContain('Tom &amp; &lt;&quot;TV&quot;&gt;');
      expect(svg).toContain('T&amp;J');
      expect(svg).toContain('#06b6d4'); // fallback accent color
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

    it('prefixes relative paths with baseUrl', () => {
      expect(
        IptvService.resolveChannelLogoUrl(
          { id: 'ch1', logoUrl: '/api/proxy/image?mediaId=m1' },
          baseUrl
        )
      ).toBe('http://localhost:8000/api/proxy/image?mediaId=m1');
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
