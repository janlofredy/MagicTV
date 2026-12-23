import { describe, it, expect } from 'vitest';
import {
  buildBreakClipGenerateArgs,
  computeBreakClipSeek,
} from '../services/break-clip.service.js';
import {
  buildBreakFfmpegArgs,
  buildMediaFfmpegArgs,
  urlAlreadyAppliesOffset,
} from '../services/ffmpeg-playout.service.js';

describe('FFmpeg Option 1 Continuous MPEG-TS Playout', () => {
  describe('computeBreakClipSeek', () => {
    it('starts at 0s when full break duration remains', () => {
      expect(computeBreakClipSeek(300, 300)).toEqual({
        seekSeconds: 0,
        playSeconds: 300,
      });
    });

    it('seeks into the clip when joining mid-break so countdown ends at 00:00', () => {
      expect(computeBreakClipSeek(300, 120)).toEqual({
        seekSeconds: 180,
        playSeconds: 120,
      });
    });

    it('clamps playSeconds to clipDuration when remaining exceeds clip length', () => {
      expect(computeBreakClipSeek(300, 600)).toEqual({
        seekSeconds: 0,
        playSeconds: 300,
      });
    });
  });

  describe('buildBreakClipGenerateArgs', () => {
    it('uses looped MP3 audio asset when audioPath is provided', () => {
      const args = buildBreakClipGenerateArgs(
        300,
        '/tmp/break-300s.ts',
        '/usr/share/fonts/DejaVuSans-Bold.ttf',
        '/app/server/assets/bathroom-break-music.mp3'
      );
      const joined = args.join(' ');

      expect(joined).toContain('drawtext=');
      expect(joined).toContain('BATHROOM BREAK');
      expect(joined).toContain('-stream_loop -1 -i /app/server/assets/bathroom-break-music.mp3');
      expect(joined).toContain('-shortest');
      expect(joined).toContain('-c:v libx264');
      expect(joined).toContain('-c:a aac');
      expect(joined).toContain('-f mpegts');
      expect(args[args.length - 1]).toBe('/tmp/break-300s.ts');
    });

    it('falls back to lavfi aevalsrc audio when no audioPath is provided', () => {
      const args = buildBreakClipGenerateArgs(300, '/tmp/break-300s.ts', '/usr/share/fonts/DejaVuSans-Bold.ttf');
      const joined = args.join(' ');

      expect(joined).toContain('drawtext=');
      expect(joined).toContain('aevalsrc=');
      expect(joined).not.toContain('-stream_loop');
    });
  });

  describe('urlAlreadyAppliesOffset & buildMediaFfmpegArgs', () => {
    it('detects Jellyfin StartTimeTicks and Plex offset parameters', () => {
      expect(
        urlAlreadyAppliesOffset('http://jellyfin:8096/Videos/1/stream.mp4?StartTimeTicks=600000000&api_key=abc')
      ).toBe(true);
      expect(
        urlAlreadyAppliesOffset('http://plex:32400/video/:/transcode/universal/start?offset=120&X-Plex-Token=xyz')
      ).toBe(true);
      expect(
        urlAlreadyAppliesOffset('https://example.com/movie.mp4')
      ).toBe(false);
    });

    it('omits -ss when media URL already applies offset and uses -c copy MPEG-TS', () => {
      const args = buildMediaFfmpegArgs(
        'http://jellyfin:8096/Videos/1/stream.mp4?StartTimeTicks=35950000000',
        2405,
        3595
      );
      expect(args).not.toContain('-ss');
      expect(args).toContain('-t');
      expect(args).toContain('2405');
      expect(args).toContain('-c');
      expect(args).toContain('copy');
      expect(args).toContain('-mpegts_flags');
      expect(args).toContain('+initial_discontinuity');
      expect(args.slice(-2)).toEqual(['mpegts', 'pipe:1']);
    });

    it('includes -ss when media URL does not already apply offset', () => {
      const args = buildMediaFfmpegArgs('https://example.com/movie.mp4', 1800, 3595);
      const ssIdx = args.indexOf('-ss');
      expect(ssIdx).toBeGreaterThan(-1);
      expect(args[ssIdx + 1]).toBe('3595');
    });
  });

  describe('buildBreakFfmpegArgs', () => {
    it('streams pre-rendered break clip with -c copy and optional -ss seek', () => {
      const args = buildBreakFfmpegArgs('/data/cache/bathroom-break-300s.ts', 180, 120);
      expect(args).toContain('-re');
      expect(args).toContain('-ss');
      expect(args).toContain('180');
      expect(args).toContain('-t');
      expect(args).toContain('120');
      expect(args).toContain('-c');
      expect(args).toContain('copy');
      expect(args.slice(-2)).toEqual(['mpegts', 'pipe:1']);
    });
  });
});
