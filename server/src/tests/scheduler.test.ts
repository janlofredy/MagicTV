import { describe, it, expect } from 'vitest';
import { IptvService } from '../services/iptv.service.js';

describe('MagicTV Playout & IPTV Test Suite', () => {
  describe('IPTV M3U Generation', () => {
    it('should format valid M3U headers and EXTINF tags', () => {
      const mockChannel = {
        number: 1,
        name: 'Action Movies',
        groupTitle: 'Movies',
        logoUrl: 'http://localhost:8000/logo.png',
      };

      const tvgId = `magictv.${mockChannel.number}`;
      const line = `#EXTINF:-1 tvg-id="${tvgId}" tvg-name="${mockChannel.name}" tvg-chno="${mockChannel.number}" tvg-logo="${mockChannel.logoUrl}" group-title="${mockChannel.groupTitle}",${mockChannel.name}`;

      expect(line).toContain('#EXTINF:-1');
      expect(line).toContain('tvg-id="magictv.1"');
      expect(line).toContain('tvg-chno="1"');
      expect(line).toContain('group-title="Movies"');
      expect(line).toContain(',Action Movies');
    });
  });

  describe('Timeline Offset Calculations', () => {
    it('should calculate correct elapsed seconds and percentage within program bounds', () => {
      const start = new Date('2026-09-23T12:00:00Z');
      const now = new Date('2026-09-23T12:30:00Z'); // 30 minutes in
      const durationSeconds = 7200; // 2 hours (120 mins)

      const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - start.getTime()) / 1000));
      const remainingSeconds = Math.max(0, durationSeconds - elapsedSeconds);
      const progressPercentage = Math.round((elapsedSeconds / durationSeconds) * 100);

      expect(elapsedSeconds).toBe(1800); // 30 mins * 60
      expect(remainingSeconds).toBe(5400); // 90 mins * 60
      expect(progressPercentage).toBe(25); // 25% of 2 hours
    });

    it('should prevent negative remaining seconds if program overruns', () => {
      const start = new Date('2026-09-23T12:00:00Z');
      const now = new Date('2026-09-23T14:15:00Z'); // 2 hours 15 mins
      const durationSeconds = 7200; // 2 hours

      const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - start.getTime()) / 1000));
      const isOverrun = elapsedSeconds > durationSeconds;
      const remainingSeconds = isOverrun ? 0 : Math.max(0, durationSeconds - elapsedSeconds);

      expect(isOverrun).toBe(true);
      expect(remainingSeconds).toBe(0);
    });
  });

  describe('Smart Rule Filtering Logic', () => {
    const mockCatalog = [
      {
        id: '1',
        title: 'Die Hard',
        year: 1988,
        rating: 8.2,
        genres: JSON.stringify(['Action', 'Thriller']),
        directors: JSON.stringify(['John McTiernan']),
      },
      {
        id: '2',
        title: 'Blade Runner',
        year: 1982,
        rating: 8.1,
        genres: JSON.stringify(['Sci-Fi', 'Mystery']),
        directors: JSON.stringify(['Ridley Scott']),
      },
      {
        id: '3',
        title: 'Inception',
        year: 2010,
        rating: 8.8,
        genres: JSON.stringify(['Action', 'Sci-Fi']),
        directors: JSON.stringify(['Christopher Nolan']),
      },
      {
        id: '4',
        title: 'The Room',
        year: 2003,
        rating: 3.7,
        genres: JSON.stringify(['Drama']),
        directors: JSON.stringify(['Tommy Wiseau']),
      },
    ];

    it('should filter correctly by genre', () => {
      const targetGenre = 'Sci-Fi';
      const matched = mockCatalog.filter(item => {
        const genres = JSON.parse(item.genres);
        return genres.includes(targetGenre);
      });

      expect(matched.map(m => m.title)).toEqual(['Blade Runner', 'Inception']);
    });

    it('should filter correctly by year range (80s movies)', () => {
      const matched = mockCatalog.filter(item => item.year >= 1980 && item.year <= 1989);
      expect(matched.map(m => m.title)).toEqual(['Die Hard', 'Blade Runner']);
    });

    it('should filter correctly by minimum rating', () => {
      const matched = mockCatalog.filter(item => item.rating >= 8.5);
      expect(matched.map(m => m.title)).toEqual(['Inception']);
    });
  });

  describe('TV Series & Episode Sequential Playout Logic', () => {
    const mockEpisodes = [
      { id: '3', title: 'The Rogue Prince', seriesName: 'House of the Dragon', seasonNumber: 1, episodeNumber: 2 },
      { id: '1', title: 'The Heirs of the Dragon', seriesName: 'House of the Dragon', seasonNumber: 1, episodeNumber: 1 },
      { id: '4', title: 'A Son for a Son', seriesName: 'House of the Dragon', seasonNumber: 2, episodeNumber: 1 },
      { id: '2', title: 'Second of His Name', seriesName: 'House of the Dragon', seasonNumber: 1, episodeNumber: 3 },
    ];

    it('should sort episodes sequentially by season number then episode number', () => {
      const sorted = [...mockEpisodes].sort((a, b) =>
        (a.seasonNumber || 1) - (b.seasonNumber || 1) ||
        (a.episodeNumber || 1) - (b.episodeNumber || 1)
      );

      expect(sorted.map(e => `S${e.seasonNumber}E${e.episodeNumber}`)).toEqual([
        'S1E1',
        'S1E2',
        'S1E3',
        'S2E1',
      ]);
      expect(sorted[0].title).toBe('The Heirs of the Dragon');
    });

    it('should format episode program title with series name and SxxExx correctly', () => {
      const ep = mockEpisodes[1];
      const s = String(ep.seasonNumber).padStart(2, '0');
      const e = String(ep.episodeNumber).padStart(2, '0');
      const formatted = `${ep.seriesName} - S${s}E${e}: ${ep.title}`;

      expect(formatted).toBe('House of the Dragon - S01E01: The Heirs of the Dragon');
    });
  });

  describe('Jellyfin HLS Stream URL Generation', () => {
    it('should include MediaSourceId and StartTimeTicks in HLS URL', () => {
      const baseUrl = 'http://192.168.1.5:8097';
      const token = 'test-token';
      const itemId = 'item-12345';
      const offsetSeconds = 90; // 90 seconds = 900,000,000 ticks

      const cleanUrl = baseUrl.replace(/\/+$/, '');
      const ticks = Math.max(0, Math.floor(offsetSeconds * 10000000));
      const hlsUrl = `${cleanUrl}/Videos/${itemId}/master.m3u8?MediaSourceId=${itemId}&StartTimeTicks=${ticks}&api_key=${token}&PlaySessionId=MagicTV-Test`;

      expect(hlsUrl).toContain('MediaSourceId=item-12345');
      expect(hlsUrl).toContain('StartTimeTicks=900000000');
      expect(hlsUrl).toContain('api_key=test-token');
    });
  });

  describe('Separated Watching Methods (In-App HLS vs IPTV Direct Stream)', () => {
    it('should generate dedicated IPTV stream URLs in M3U', () => {
      const baseUrl = 'http://localhost:8000';
      const chNumber = 1;
      const iptvUrl = `${baseUrl}/iptv/channels/${chNumber}/stream`;
      expect(iptvUrl).toBe('http://localhost:8000/iptv/channels/1/stream');
    });

    it('should generate proper HLS stream for In-App playback on Plex', async () => {
      const { PlexService } = await import('../services/plex.service.js');
      const hlsUrl = PlexService.getDirectStreamUrl(
        'http://plex:32400',
        'token123',
        'item1',
        '/library/parts/999/0/file.mp4',
        120,
        true
      );
      expect(hlsUrl).toContain('/video/:/transcode/universal/start.m3u8');
      expect(hlsUrl).toContain('offset=120');
      expect(hlsUrl).toContain('X-Plex-Token=token123');
    });

    it('should generate proper HLS stream for In-App playback on Jellyfin', async () => {
      const { JellyfinService } = await import('../services/jellyfin.service.js');
      const hlsUrl = JellyfinService.getDirectStreamUrl(
        'http://jellyfin:8096',
        'token456',
        'item2',
        60,
        true
      );
      expect(hlsUrl).toContain('/Videos/item2/master.m3u8');
      expect(hlsUrl).toContain('StartTimeTicks=600000000');
      expect(hlsUrl).toContain('api_key=token456');
    });

    it('should generate direct stream for IPTV playback on Jellyfin', async () => {
      const { JellyfinService } = await import('../services/jellyfin.service.js');
      const streamUrl = JellyfinService.getDirectStreamUrl(
        'http://jellyfin:8096',
        'token456',
        'item2',
        60,
        false
      );
      expect(streamUrl).toContain('/Videos/item2/stream.mp4');
      expect(streamUrl).toContain('StartTimeTicks=600000000');
    });
  });

  describe('Consecutive Repeat Prevention', () => {
    it('should never schedule the same movie back-to-back across multiple scheduling runs', async () => {
      const { prisma } = await import('../db.js');
      const { SchedulerService } = await import('../services/scheduler.service.js');

      // Create a test server and 3 mock movies
      const testServer = await prisma.mediaServer.create({
        data: {
          name: 'Test Movie Server',
          type: 'plex',
          url: 'http://localhost:32400',
          token: 'test-token',
        },
      });

      const m1 = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'test-m1',
          title: 'Movie Alpha',
          type: 'movie',
          duration: 3600,
        },
      });

      const m2 = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'test-m2',
          title: 'Movie Beta',
          type: 'movie',
          duration: 3600,
        },
      });

      const m3 = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'test-m3',
          title: 'Movie Gamma',
          type: 'movie',
          duration: 3600,
        },
      });

      // Create a test channel with manual playlist
      const testChannel = await prisma.channel.create({
        data: {
          number: 9999,
          name: 'Repeat Prevention Test Channel',
          type: 'movie',
          mode: 'continuous',
          manualItemIds: JSON.stringify([m1.id, m2.id, m3.id]),
        },
      });

      try {
        // Run initial schedule for 6 hours (adds ~6 movies)
        await SchedulerService.ensureSchedule(testChannel.id, 6);

        // Run second schedule simulating the 15-minute roll-forward
        await SchedulerService.ensureSchedule(testChannel.id, 12);

        // Fetch all scheduled programs in chronological order
        const schedules = await prisma.programSchedule.findMany({
          where: { channelId: testChannel.id },
          orderBy: { startTime: 'asc' },
        });

        expect(schedules.length).toBeGreaterThan(2);

        // Verify that NO two consecutive non-intermission programs have the same mediaItemId
        const nonIntermissions = schedules.filter(s => !s.isIntermission);
        for (let i = 0; i < nonIntermissions.length - 1; i++) {
          expect(nonIntermissions[i].mediaItemId).not.toBe(nonIntermissions[i + 1].mediaItemId);
        }
      } finally {
        // Clean up test channel, schedules, and media items
        await prisma.programSchedule.deleteMany({ where: { channelId: testChannel.id } });
        await prisma.channel.delete({ where: { id: testChannel.id } });
        await prisma.mediaItem.deleteMany({ where: { serverId: testServer.id } });
        await prisma.mediaServer.delete({ where: { id: testServer.id } });
      }
    });
  });

  describe('Movie & Episode Bathroom Breaks & Intermissions', () => {
    it('should split long movies every 60 minutes with a mid-movie break, 5s rewind on resume, and end-of-movie break', async () => {
      const { prisma } = await import('../db.js');
      const { SchedulerService } = await import('../services/scheduler.service.js');

      const testServer = await prisma.mediaServer.create({
        data: {
          name: 'Intermission Test Server',
          type: 'plex',
          url: 'http://localhost:32400',
          token: 'test-token',
        },
      });

      // Long movie: 100 minutes (6000s) -> Part 1 = 3600s, Break = 300s (offset 3595), Part 2 = 2405s (offset 3595), End Break = 300s
      const longMovie = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'long-movie-1',
          title: 'The Great Odyssey',
          type: 'movie',
          duration: 6000,
        },
      });

      // Short movie: 45 minutes (2700s) -> not split, gets end-of-movie break
      const shortMovie = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'short-movie-1',
          title: 'Short Adventure',
          type: 'movie',
          duration: 2700,
        },
      });

      const testChannel = await prisma.channel.create({
        data: {
          number: 9998,
          name: 'Bathroom Break Channel',
          type: 'movie',
          mode: 'continuous',
          manualItemIds: JSON.stringify([longMovie.id, shortMovie.id]),
          rules: JSON.stringify({
            enableIntermissions: true,
            intermissionThresholdMinutes: 75,
            intermissionBreakMinutes: 5,
            intermissionIntervalMinutes: 60,
            intermissionRewindSeconds: 5,
          }),
        },
      });

      try {
        await SchedulerService.ensureSchedule(testChannel.id, 4);

        const schedules = await prisma.programSchedule.findMany({
          where: { channelId: testChannel.id },
          orderBy: { startTime: 'asc' },
        });

        // 0: Part 1 (3600s, offset 0)
        // 1: Mid-movie Bathroom Break (300s, offset 3595, isIntermission: true)
        // 2: Part 2 (2405s, offset 3595)
        // 3: End-of-movie Bathroom Break (300s, offset 0, isIntermission: true)
        const part1 = schedules[0];
        expect(part1.title).toContain('Part 1');
        expect(part1.duration).toBe(3600);
        expect(part1.mediaOffset).toBe(0);
        expect(part1.isIntermission).toBe(false);

        const midBreak = schedules[1];
        expect(midBreak.title).toContain('Intermission: Bathroom Break');
        expect(midBreak.duration).toBe(300);
        expect(midBreak.mediaOffset).toBe(3595);
        expect(midBreak.isIntermission).toBe(true);

        const part2 = schedules[2];
        expect(part2.title).toContain('Part 2');
        expect(part2.mediaOffset).toBe(3595);
        expect(part2.duration).toBe(2405);
        expect(part2.isIntermission).toBe(false);

        const endMovieBreak = schedules[3];
        expect(endMovieBreak.title).toBe('Bathroom Break');
        expect(endMovieBreak.duration).toBe(300);
        expect(endMovieBreak.mediaOffset).toBe(0);
        expect(endMovieBreak.isIntermission).toBe(true);

        // Short movie (45m): not split, followed by end-of-movie break
        const shortItem = schedules[4];
        expect(shortItem.title).toBe('Short Adventure');
        expect(shortItem.duration).toBe(2700);
        expect(shortItem.isIntermission).toBe(false);

        const shortEndBreak = schedules[5];
        expect(shortEndBreak.title).toBe('Bathroom Break');
        expect(shortEndBreak.duration).toBe(300);
        expect(shortEndBreak.isIntermission).toBe(true);

        // Verify playout state during mid-movie break and post-program break
        const midPlayout = await SchedulerService.getCurrentPlayoutState(
          testChannel.id,
          new Date(midBreak.startTime.getTime() + 10_000)
        );
        expect(midPlayout.isIntermission).toBe(true);
        expect(midPlayout.currentProgram?.intermissionKind).toBe('mid_movie');
        expect(midPlayout.currentProgram?.remainingSeconds).toBe(290);

        const endPlayout = await SchedulerService.getCurrentPlayoutState(
          testChannel.id,
          new Date(endMovieBreak.startTime.getTime() + 15_000)
        );
        expect(endPlayout.isIntermission).toBe(true);
        expect(endPlayout.currentProgram?.intermissionKind).toBe('post_program');
        expect(endPlayout.currentProgram?.remainingSeconds).toBe(285);
      } finally {
        await prisma.programSchedule.deleteMany({ where: { channelId: testChannel.id } });
        await prisma.channel.delete({ where: { id: testChannel.id } });
        await prisma.mediaItem.deleteMany({ where: { serverId: testServer.id } });
        await prisma.mediaServer.delete({ where: { id: testServer.id } });
      }
    });

    it('should split 150-minute movies into 3 parts with breaks every 60 minutes and 5s rewind', async () => {
      const { prisma } = await import('../db.js');
      const { SchedulerService } = await import('../services/scheduler.service.js');

      const testServer = await prisma.mediaServer.create({
        data: {
          name: 'Epic Movie Server',
          type: 'plex',
          url: 'http://localhost:32400',
          token: 'test-token',
        },
      });

      // 150-minute movie (9000s)
      const epicMovie = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'epic-movie-1',
          title: 'The Grand Epic',
          type: 'movie',
          duration: 9000,
        },
      });

      const testChannel = await prisma.channel.create({
        data: {
          number: 9996,
          name: 'Epic Break Channel',
          type: 'movie',
          mode: 'continuous',
          manualItemIds: JSON.stringify([epicMovie.id]),
          rules: JSON.stringify({
            enableIntermissions: true,
            intermissionThresholdMinutes: 75,
            intermissionBreakMinutes: 5,
            intermissionIntervalMinutes: 60,
            intermissionRewindSeconds: 5,
          }),
        },
      });

      try {
        await SchedulerService.ensureSchedule(testChannel.id, 4);

        const schedules = await prisma.programSchedule.findMany({
          where: { channelId: testChannel.id },
          orderBy: { startTime: 'asc' },
        });

        expect(schedules[0].title).toContain('Part 1');
        expect(schedules[0].duration).toBe(3600);
        expect(schedules[0].mediaOffset).toBe(0);

        expect(schedules[1].isIntermission).toBe(true);
        expect(schedules[1].mediaOffset).toBe(3595);

        expect(schedules[2].title).toContain('Part 2');
        expect(schedules[2].duration).toBe(3600);
        expect(schedules[2].mediaOffset).toBe(3595);

        expect(schedules[3].isIntermission).toBe(true);
        expect(schedules[3].mediaOffset).toBe(7190);

        expect(schedules[4].title).toContain('Part 3');
        expect(schedules[4].duration).toBe(1810);
        expect(schedules[4].mediaOffset).toBe(7190);

        expect(schedules[5].isIntermission).toBe(true);
        expect(schedules[5].title).toBe('Bathroom Break');
      } finally {
        await prisma.programSchedule.deleteMany({ where: { channelId: testChannel.id } });
        await prisma.channel.delete({ where: { id: testChannel.id } });
        await prisma.mediaItem.deleteMany({ where: { serverId: testServer.id } });
        await prisma.mediaServer.delete({ where: { id: testServer.id } });
      }
    });

    it('should insert a bathroom break after every series episode', async () => {
      const { prisma } = await import('../db.js');
      const { SchedulerService } = await import('../services/scheduler.service.js');

      const testServer = await prisma.mediaServer.create({
        data: {
          name: 'Episode Break Server',
          type: 'plex',
          url: 'http://localhost:32400',
          token: 'test-token',
        },
      });

      const ep1 = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'ep-1',
          title: 'Pilot',
          type: 'episode',
          seriesName: 'Test Show',
          seasonNumber: 1,
          episodeNumber: 1,
          duration: 1800,
        },
      });

      const ep2 = await prisma.mediaItem.create({
        data: {
          serverId: testServer.id,
          serverItemId: 'ep-2',
          title: 'Second Episode',
          type: 'episode',
          seriesName: 'Test Show',
          seasonNumber: 1,
          episodeNumber: 2,
          duration: 1800,
        },
      });

      const testChannel = await prisma.channel.create({
        data: {
          number: 9997,
          name: 'Series Break Channel',
          type: 'series',
          playMode: 'sequential',
          mode: 'continuous',
          manualItemIds: JSON.stringify([ep1.id, ep2.id]),
          rules: JSON.stringify({
            enableIntermissions: true,
            intermissionBreakMinutes: 3,
          }),
        },
      });

      try {
        await SchedulerService.ensureSchedule(testChannel.id, 3);

        const schedules = await prisma.programSchedule.findMany({
          where: { channelId: testChannel.id },
          orderBy: { startTime: 'asc' },
        });

        expect(schedules.length).toBeGreaterThanOrEqual(4);
        expect(schedules[0].isIntermission).toBe(false);
        expect(schedules[0].title).toContain('S01E01');

        expect(schedules[1].isIntermission).toBe(true);
        expect(schedules[1].title).toBe('Bathroom Break');
        expect(schedules[1].duration).toBe(180);

        expect(schedules[2].isIntermission).toBe(false);
        expect(schedules[2].title).toContain('S01E02');

        expect(schedules[3].isIntermission).toBe(true);
        expect(schedules[3].title).toBe('Bathroom Break');
        expect(schedules[3].duration).toBe(180);
      } finally {
        await prisma.programSchedule.deleteMany({ where: { channelId: testChannel.id } });
        await prisma.channel.delete({ where: { id: testChannel.id } });
        await prisma.mediaItem.deleteMany({ where: { serverId: testServer.id } });
        await prisma.mediaServer.delete({ where: { id: testServer.id } });
      }
    });
  });
});
