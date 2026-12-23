import { prisma } from '../db.js';
import { Channel, MediaItem, ProgramSchedule } from '@prisma/client';
import { ChannelRules, PlayoutState, TimeBlock } from '../types/index.js';
import { PlexService } from './plex.service.js';
import { JellyfinService } from './jellyfin.service.js';

export class SchedulerService {
  /**
   * Evaluates rules or manual playlists for a channel to get eligible media items
   */
  static async getEligibleMediaItems(channel: Channel): Promise<MediaItem[]> {
    if (channel.manualItemIds) {
      try {
        const ids: string[] = JSON.parse(channel.manualItemIds);
        if (Array.isArray(ids) && ids.length > 0) {
          const items = await prisma.mediaItem.findMany({
            where: { id: { in: ids } },
            include: { server: true },
          });
          // Preserve manual order
          const idMap = new Map(items.map(item => [item.id, item]));
          const sorted = ids.map(id => idMap.get(id)).filter(Boolean) as MediaItem[];
          if (sorted.length > 0) return sorted;
        }
      } catch (err) {
        console.warn(`Error parsing manualItemIds for channel ${channel.id}:`, err);
      }
    }

    let allItems = await prisma.mediaItem.findMany({
      where: {
        server: {
          type: { not: 'demo' },
        },
      },
      include: { server: true },
    });

    if (allItems.length === 0) {
      return [];
    }

    // Filter by channel type (movie vs series)
    if (channel.type === 'series') {
      allItems = allItems.filter(item => item.type === 'episode');
    } else if (channel.type === 'movie') {
      allItems = allItems.filter(item => item.type === 'movie');
    }

    // Filter by dedicated seriesIds if present on channel
    if (channel.seriesIds) {
      try {
        const allowedSeries = JSON.parse(channel.seriesIds);
        if (Array.isArray(allowedSeries) && allowedSeries.length > 0) {
          allItems = allItems.filter(item =>
            (item.seriesId && allowedSeries.includes(item.seriesId)) ||
            (item.seriesName && allowedSeries.some(s => s.toLowerCase() === item.seriesName?.toLowerCase()))
          );
        }
      } catch {}
    }

    if (!channel.rules) {
      if (channel.playMode === 'sequential') {
        return allItems.sort((a, b) =>
          (a.seasonNumber || 1) - (b.seasonNumber || 1) ||
          (a.episodeNumber || 1) - (b.episodeNumber || 1)
        );
      }
      return channel.shuffle ? this.shuffleArray([...allItems]) : allItems;
    }

    let rules: ChannelRules = {};
    try {
      rules = JSON.parse(channel.rules);
    } catch {
      return allItems;
    }

    let filtered = allItems.filter(item => {
      // Rule media type filter
      if (rules.type && rules.type !== 'all') {
        if (rules.type === 'movie' && item.type !== 'movie') return false;
        if (rules.type === 'episode' && item.type !== 'episode') return false;
      }

      // Series names filter
      if (rules.seriesNames && rules.seriesNames.length > 0) {
        if (!item.seriesName) return false;
        const matchesSeries = rules.seriesNames.some(s =>
          item.seriesName?.toLowerCase() === s.toLowerCase()
        );
        if (!matchesSeries) return false;
      }

      // Libraries filter
      if (rules.libraries && rules.libraries.length > 0) {
        if (!item.libraryName) return false;
        const matchesLib = rules.libraries.some(lib =>
          item.libraryName?.toLowerCase() === lib.toLowerCase()
        );
        if (!matchesLib) return false;
      }

      // 1. Genre filter
      if (rules.genres && rules.genres.length > 0) {
        let itemGenres: string[] = [];
        try {
          itemGenres = JSON.parse(item.genres || '[]');
        } catch {
          itemGenres = [];
        }
        
        const operator = rules.genresOperator || 'OR';
        if (operator === 'OR') {
          const hasMatch = rules.genres.some(g =>
            itemGenres.some(ig => ig.toLowerCase() === g.toLowerCase())
          );
          if (!hasMatch) return false;
        } else {
          const hasAll = rules.genres.every(g =>
            itemGenres.some(ig => ig.toLowerCase() === g.toLowerCase())
          );
          if (!hasAll) return false;
        }
      }

      // 2. Year filter
      if (rules.minYear && item.year && item.year < rules.minYear) return false;
      if (rules.maxYear && item.year && item.year > rules.maxYear) return false;

      // 3. Rating filter
      if (rules.minRating && item.rating && item.rating < rules.minRating) return false;

      // 4. Directors filter
      if (rules.directors && rules.directors.length > 0) {
        let itemDirectors: string[] = [];
        try {
          itemDirectors = JSON.parse(item.directors || '[]');
        } catch {
          itemDirectors = [];
        }
        const hasDirector = rules.directors.some(d =>
          itemDirectors.some(id => id.toLowerCase().includes(d.toLowerCase()))
        );
        if (!hasDirector) return false;
      }

      // 5. Studios filter
      if (rules.studios && rules.studios.length > 0) {
        let itemStudios: string[] = [];
        try {
          itemStudios = JSON.parse(item.studios || '[]');
        } catch {
          itemStudios = [];
        }
        const hasStudio = rules.studios.some(s =>
          itemStudios.some(is => is.toLowerCase().includes(s.toLowerCase()))
        );
        if (!hasStudio) return false;
      }

      // 6. Collections filter
      if (rules.collections && rules.collections.length > 0) {
        let itemCollections: string[] = [];
        try {
          itemCollections = JSON.parse(item.collections || '[]');
        } catch {
          itemCollections = [];
        }
        const hasColl = rules.collections.some(c =>
          itemCollections.some(ic => ic.toLowerCase().includes(c.toLowerCase()))
        );
        if (!hasColl) return false;
      }

      return true;
    });

    // If filtering eliminated all items, fallback to allItems so channel never goes black
    if (filtered.length === 0) {
      filtered = allItems;
    }

    // Sort or Shuffle
    if (channel.playMode === 'sequential' || rules.sortBy === 'episode_asc') {
      filtered.sort((a, b) => {
        // First group by seriesName if applicable
        if (a.seriesName && b.seriesName && a.seriesName !== b.seriesName) {
          return a.seriesName.localeCompare(b.seriesName);
        }
        return (
          (a.seasonNumber || 1) - (b.seasonNumber || 1) ||
          (a.episodeNumber || 1) - (b.episodeNumber || 1)
        );
      });
    } else if (rules.sortBy === 'year_asc') {
      filtered.sort((a, b) => (a.year || 0) - (b.year || 0));
    } else if (rules.sortBy === 'year_desc') {
      filtered.sort((a, b) => (b.year || 0) - (a.year || 0));
    } else if (rules.sortBy === 'title') {
      filtered.sort((a, b) => a.title.localeCompare(b.title));
    } else if (rules.sortBy === 'rating') {
      filtered.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else if (channel.playMode === 'shuffle' || channel.shuffle || rules.sortBy === 'random') {
      filtered = this.shuffleArray(filtered);
    }

    if (rules.limit && rules.limit > 0) {
      filtered = filtered.slice(0, rules.limit);
    }

    return filtered;
  }

  /**
   * Helper to check if a given hour falls inside a time block [startHour, endHour)
   * Supports wrap-around midnight (e.g. 22:00 to 02:00)
   */
  private static isHourInBlock(hour: number, startHour: number, endHour: number): boolean {
    if (startHour <= endHour) {
      return hour >= startHour && hour < endHour;
    } else {
      // Wraps around midnight (e.g. 23:00 to 04:00)
      return hour >= startHour || hour < endHour;
    }
  }

  /**
   * Clamps an endTime so it does not overrun into any upcoming off_air time block
   */
  private static clampToOffAir(
    startTime: Date,
    endTime: Date,
    offAirBlocks: TimeBlock[]
  ): { endTime: Date; clamped: boolean } {
    let adjustedEnd = endTime;
    let clamped = false;
    for (const oBlock of offAirBlocks) {
      const nextOffAirStart = new Date(startTime);
      if (oBlock.startHour > startTime.getHours()) {
        nextOffAirStart.setHours(oBlock.startHour, 0, 0, 0);
      } else {
        nextOffAirStart.setDate(nextOffAirStart.getDate() + 1);
        nextOffAirStart.setHours(oBlock.startHour, 0, 0, 0);
      }
      if (adjustedEnd > nextOffAirStart && startTime < nextOffAirStart) {
        adjustedEnd = nextOffAirStart;
        clamped = true;
      }
    }
    return { endTime: adjustedEnd, clamped };
  }

  /**
   * Generates or extends programming timeline for a channel
   */
  static async ensureSchedule(channelId: string, hoursAhead: number = 48): Promise<number> {
    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
    });

    if (!channel || !channel.enabled) return 0;

    let rules: ChannelRules = {};
    try {
      if (channel.rules) rules = JSON.parse(channel.rules);
    } catch {}

    const hasTimeBlocks = rules.timeBlocks && Array.isArray(rules.timeBlocks) && rules.timeBlocks.length > 0;

    // Fetch all eligible items for general playout
    const items = await this.getEligibleMediaItems(channel);
    if (items.length === 0) return 0;

    // Separate media pools for time block scheduling
    const moviePool = items.filter(i => i.type === 'movie');
    const episodePool = items.filter(i => i.type === 'episode');

    // Group episodes by series for Marathon sequential binge
    const seriesMap = new Map<string, MediaItem[]>();
    for (const ep of episodePool) {
      const sName = ep.seriesName || 'Default Series';
      if (!seriesMap.has(sName)) {
        seriesMap.set(sName, []);
      }
      seriesMap.get(sName)!.push(ep);
    }

    // Sort episodes inside each series in chronological order (S01E01 -> SxxExx)
    for (const [_, epList] of seriesMap) {
      epList.sort((a, b) =>
        (a.seasonNumber || 1) - (b.seasonNumber || 1) ||
        (a.episodeNumber || 1) - (b.episodeNumber || 1)
      );
    }

    const seriesNames = Array.from(seriesMap.keys());
    let currentSeriesIndex = 0;
    let currentSeriesEpIndex = 0;

    // Per-series episode tracking for daily rotation and continuity
    const seriesEpTracker = new Map<string, number>();
    for (const name of seriesNames) {
      seriesEpTracker.set(name, 0);
    }

    // Inspect existing program schedule to restore the latest episode played for each series
    const recentEpisodeSchedules = await prisma.programSchedule.findMany({
      where: {
        channelId,
        mediaItem: { type: 'episode' },
      },
      orderBy: { startTime: 'desc' },
      take: 100,
      include: { mediaItem: true },
    });

    const seriesLastSeenTime = new Map<string, Date>();
    for (const sched of recentEpisodeSchedules) {
      const sName = sched.mediaItem.seriesName;
      if (sName && seriesMap.has(sName)) {
        if (!seriesLastSeenTime.has(sName)) {
          seriesLastSeenTime.set(sName, sched.startTime);
          const epList = seriesMap.get(sName)!;
          const foundIdx = epList.findIndex(e => e.id === sched.mediaItemId);
          if (foundIdx !== -1) {
            seriesEpTracker.set(sName, (foundIdx + 1) % epList.length);
          }
        }
      }
    }

    // Daily rotation slot counter per calendar day (dayKey string -> count of scheduled shows that day)
    const dailySlotTracker = new Map<string, number>();

    const now = new Date();
    const horizon = new Date(now.getTime() + hoursAhead * 60 * 60 * 1000);

    // Find the latest scheduled program
    const latest = await prisma.programSchedule.findFirst({
      where: { channelId },
      orderBy: { endTime: 'desc' },
    });

    let currentStartTime = latest && latest.endTime > now ? new Date(latest.endTime) : new Date(now);
    
    // For slotted mode, snap start time to nearest slot boundary
    if (channel.mode === 'slotted') {
      const slotMs = (channel.slotDuration || 120) * 60 * 1000;
      if (!latest || latest.endTime <= now) {
        const slotsElapsed = Math.floor(now.getTime() / slotMs);
        currentStartTime = new Date(slotsElapsed * slotMs);
      }
    }

    let addedCount = 0;
    let orderIndex = (latest?.orderIndex || 0) + 1;
    let lastScheduledId: string | undefined = latest?.mediaItemId;

    // Track index positions for continuity across scheduling runs so movies/items don't restart from 0
    let itemIndex = 0;
    let movieIndex = 0;

    if (lastScheduledId) {
      const lastItemIdx = items.findIndex(i => i.id === lastScheduledId);
      if (lastItemIdx !== -1) {
        itemIndex = (lastItemIdx + 1) % items.length;
      }
      const lastMovieIdx = moviePool.findIndex(m => m.id === lastScheduledId);
      if (lastMovieIdx !== -1) {
        movieIndex = (lastMovieIdx + 1) % moviePool.length;
      }
    }

    const schedulesToCreate: Array<{
      channelId: string;
      mediaItemId: string;
      title: string;
      startTime: Date;
      endTime: Date;
      duration: number;
      orderIndex: number;
      mediaOffset?: number;
      isIntermission?: boolean;
    }> = [];

    while (currentStartTime < horizon) {
      let chosenItem: MediaItem | null = null;

      if (hasTimeBlocks && rules.timeBlocks) {
        const hour = currentStartTime.getHours();
        const activeBlock = rules.timeBlocks.find(b => this.isHourInBlock(hour, b.startHour, b.endHour));

        if (activeBlock) {
          if (activeBlock.type === 'daily_rotation' && seriesNames.length > 0) {
            // Daily rotation: 1 episode per TV show per day.
            // Day identifier based on calendar date (YYYY-MM-DD) in local time
            const dayKey = `${currentStartTime.getFullYear()}-${String(currentStartTime.getMonth() + 1).padStart(2, '0')}-${String(currentStartTime.getDate()).padStart(2, '0')}`;
            const slotIndexToday = dailySlotTracker.get(dayKey) || 0;
            dailySlotTracker.set(dayKey, slotIndexToday + 1);

            // Select show for this slot today
            const seriesIndex = slotIndexToday % seriesNames.length;
            const currentShowName = seriesNames[seriesIndex];
            const epList = seriesMap.get(currentShowName) || [];

            if (epList.length > 0) {
              const currentEpIdx = seriesEpTracker.get(currentShowName) || 0;
              chosenItem = epList[currentEpIdx % epList.length];

              // Advance episode tracker for this show for tomorrow
              seriesEpTracker.set(currentShowName, (currentEpIdx + 1) % epList.length);
            }
          } else if (activeBlock.type === 'off_air') {
            // Off-air block: intentionally leave blank/gap (no programs scheduled)
            const blockEnd = new Date(currentStartTime);
            if (activeBlock.endHour > activeBlock.startHour) {
              blockEnd.setHours(activeBlock.endHour, 0, 0, 0);
            } else {
              // Wraps midnight (e.g. 1 AM to 4 AM, or 23:00 to 04:00)
              if (hour >= activeBlock.startHour) {
                blockEnd.setDate(blockEnd.getDate() + 1);
              }
              blockEnd.setHours(activeBlock.endHour, 0, 0, 0);
            }
            // Advance timeline to end of off-air block without scheduling anything
            currentStartTime = blockEnd;
            lastScheduledId = undefined; // Reset after off-air gap
            continue;
          } else if (activeBlock.type === 'movie' && moviePool.length > 0) {
            let matchedMovies = moviePool;
            if (activeBlock.genres && activeBlock.genres.length > 0) {
              matchedMovies = moviePool.filter(m => {
                try {
                  const g: string[] = JSON.parse(m.genres || '[]');
                  return activeBlock.genres!.some(bg => g.some(mg => mg.toLowerCase() === bg.toLowerCase()));
                } catch {
                  return false;
                }
              });
              if (matchedMovies.length === 0) matchedMovies = moviePool;
            }
            if (matchedMovies.length > 1 && matchedMovies[movieIndex % matchedMovies.length].id === lastScheduledId) {
              movieIndex++;
            }
            chosenItem = matchedMovies[movieIndex % matchedMovies.length];
            movieIndex++;
          } else if (activeBlock.type === 'series_marathon' && seriesNames.length > 0) {
            const currentShowName = seriesNames[currentSeriesIndex % seriesNames.length];
            const epList = seriesMap.get(currentShowName) || [];
            
            if (epList.length > 0) {
              chosenItem = epList[currentSeriesEpIndex % epList.length];
              currentSeriesEpIndex++;
              // When series finishes all episodes, rotate to next show
              if (currentSeriesEpIndex >= epList.length) {
                currentSeriesIndex = (currentSeriesIndex + 1) % seriesNames.length;
                currentSeriesEpIndex = 0;
              }
            }
          }
        }
      }

      // Fallback if not in a special block or no item was selected
      if (!chosenItem) {
        if (items.length > 1 && items[itemIndex % items.length].id === lastScheduledId) {
          itemIndex++;
        }
        chosenItem = items[itemIndex % items.length];
        itemIndex++;
      }

      // Safety guard: ensure the same media item never plays back-to-back if alternatives exist
      if (chosenItem && lastScheduledId && chosenItem.id === lastScheduledId && items.length > 1) {
        const altItem = items.find(i => i.id !== lastScheduledId);
        if (altItem) {
          chosenItem = altItem;
        }
      }

      if (chosenItem) {
        lastScheduledId = chosenItem.id;
      }

      // Bathroom break / Intermission rules
      // 1) Long movies (>= threshold, default 75m) get a break every 60 minutes with a 5s rewind on resume
      // 2) Every movie and episode gets a bathroom break at the end
      const enableIntermissions = rules.enableIntermissions ?? true;
      const intermissionThreshold = (rules.intermissionThresholdMinutes ?? 75) * 60; // 75 mins = 4500s
      const intermissionBreak = Math.max(30, (rules.intermissionBreakMinutes ?? 5) * 60); // 5 mins = 300s
      const intermissionInterval = Math.max(60, (rules.intermissionIntervalMinutes ?? 60) * 60); // 60 mins = 3600s
      const minRemainingAfterBreak = Math.max(60, intermissionThreshold - intermissionInterval); // default 15 mins = 900s
      const rewindSeconds = Math.max(0, rules.intermissionRewindSeconds ?? 5);
      const offAirBlocks = hasTimeBlocks && rules.timeBlocks
        ? rules.timeBlocks.filter(b => b.type === 'off_air')
        : [];

      const qualifiesForBreak = enableIntermissions &&
        chosenItem.type === 'movie' &&
        chosenItem.duration >= intermissionThreshold;

      if (qualifiesForBreak) {
        const blockStartTime = new Date(currentStartTime);
        let partNumber = 1;
        let currentOffset = 0;

        while (currentOffset < chosenItem.duration) {
          const remainingMedia = chosenItem.duration - currentOffset;
          const hasAnotherPart = remainingMedia >= intermissionInterval + minRemainingAfterBreak;
          const partDuration = hasAnotherPart ? intermissionInterval : remainingMedia;

          const rawPartEnd = new Date(currentStartTime.getTime() + partDuration * 1000);
          const partClamp = this.clampToOffAir(currentStartTime, rawPartEnd, offAirBlocks);
          const actualPartDuration = Math.max(1, Math.round((partClamp.endTime.getTime() - currentStartTime.getTime()) / 1000));

          schedulesToCreate.push({
            channelId: channel.id,
            mediaItemId: chosenItem.id,
            title: `${chosenItem.title} (Part ${partNumber})`,
            startTime: new Date(currentStartTime),
            endTime: partClamp.endTime,
            duration: actualPartDuration,
            mediaOffset: currentOffset,
            isIntermission: false,
            orderIndex: orderIndex++,
          });
          addedCount++;

          if (partClamp.clamped) {
            currentStartTime = new Date(partClamp.endTime);
            break;
          }

          if (hasAnotherPart) {
            // 5-second rewind when the next part resumes
            const nextOffset = Math.max(0, currentOffset + partDuration - rewindSeconds);

            // Mid-Movie Bathroom Break every 60 minutes
            const rawBreakEnd = new Date(partClamp.endTime.getTime() + intermissionBreak * 1000);
            const breakClamp = this.clampToOffAir(partClamp.endTime, rawBreakEnd, offAirBlocks);
            const actualBreakDuration = Math.max(0, Math.round((breakClamp.endTime.getTime() - partClamp.endTime.getTime()) / 1000));

            if (actualBreakDuration > 0) {
              schedulesToCreate.push({
                channelId: channel.id,
                mediaItemId: chosenItem.id,
                title: `Intermission: Bathroom Break (${chosenItem.title})`,
                startTime: partClamp.endTime,
                endTime: breakClamp.endTime,
                duration: actualBreakDuration,
                mediaOffset: nextOffset,
                isIntermission: true,
                orderIndex: orderIndex++,
              });
              addedCount++;
            }

            if (breakClamp.clamped) {
              currentStartTime = new Date(breakClamp.endTime);
              break;
            }

            currentStartTime = new Date(breakClamp.endTime);
            currentOffset = nextOffset;
            partNumber++;
          } else {
            // End-of-Movie Bathroom Break after the final part
            let rawEndBreakEnd: Date;
            if (channel.mode === 'slotted') {
              const totalSlotSeconds = (channel.slotDuration || 120) * 60;
              const slotEndTime = new Date(blockStartTime.getTime() + totalSlotSeconds * 1000);
              rawEndBreakEnd = slotEndTime > partClamp.endTime
                ? slotEndTime
                : new Date(partClamp.endTime.getTime() + intermissionBreak * 1000);
            } else {
              rawEndBreakEnd = new Date(partClamp.endTime.getTime() + intermissionBreak * 1000);
            }

            const endBreakClamp = this.clampToOffAir(partClamp.endTime, rawEndBreakEnd, offAirBlocks);
            const endBreakDur = Math.max(0, Math.round((endBreakClamp.endTime.getTime() - partClamp.endTime.getTime()) / 1000));

            if (endBreakDur > 0) {
              schedulesToCreate.push({
                channelId: channel.id,
                mediaItemId: chosenItem.id,
                title: 'Bathroom Break',
                startTime: partClamp.endTime,
                endTime: endBreakClamp.endTime,
                duration: endBreakDur,
                mediaOffset: 0,
                isIntermission: true,
                orderIndex: orderIndex++,
              });
              addedCount++;
              currentStartTime = new Date(endBreakClamp.endTime);
            } else {
              currentStartTime = new Date(partClamp.endTime);
            }
            break;
          }
        }
      } else {
        // Standard single movie (< threshold or intermissions disabled) or TV episode
        const duration = chosenItem.duration; // in seconds
        let rawEndTime: Date;

        if (channel.mode === 'slotted' && !enableIntermissions) {
          const slotSeconds = (channel.slotDuration || 120) * 60;
          rawEndTime = new Date(currentStartTime.getTime() + slotSeconds * 1000);
        } else {
          rawEndTime = new Date(currentStartTime.getTime() + duration * 1000);
        }

        const progClamp = this.clampToOffAir(currentStartTime, rawEndTime, offAirBlocks);
        const actualDuration = Math.max(1, Math.round((progClamp.endTime.getTime() - currentStartTime.getTime()) / 1000));

        const formattedTitle = chosenItem.type === 'episode' && chosenItem.seriesName
          ? `${chosenItem.seriesName} - S${String(chosenItem.seasonNumber || 1).padStart(2, '0')}E${String(chosenItem.episodeNumber || 1).padStart(2, '0')}: ${chosenItem.title}`
          : chosenItem.title;

        schedulesToCreate.push({
          channelId: channel.id,
          mediaItemId: chosenItem.id,
          title: formattedTitle,
          startTime: new Date(currentStartTime),
          endTime: progClamp.endTime,
          duration: actualDuration,
          mediaOffset: 0,
          isIntermission: false,
          orderIndex: orderIndex++,
        });
        addedCount++;

        // End-of-program Bathroom Break after every movie and series episode
        if (enableIntermissions && (chosenItem.type === 'movie' || chosenItem.type === 'episode') && !progClamp.clamped) {
          let rawBreakEnd: Date;
          if (channel.mode === 'slotted') {
            const slotSeconds = (channel.slotDuration || 120) * 60;
            const slotEndTime = new Date(currentStartTime.getTime() + slotSeconds * 1000);
            rawBreakEnd = slotEndTime > progClamp.endTime
              ? slotEndTime
              : new Date(progClamp.endTime.getTime() + intermissionBreak * 1000);
          } else {
            rawBreakEnd = new Date(progClamp.endTime.getTime() + intermissionBreak * 1000);
          }

          const breakClamp = this.clampToOffAir(progClamp.endTime, rawBreakEnd, offAirBlocks);
          const breakDur = Math.max(0, Math.round((breakClamp.endTime.getTime() - progClamp.endTime.getTime()) / 1000));

          if (breakDur > 0) {
            schedulesToCreate.push({
              channelId: channel.id,
              mediaItemId: chosenItem.id,
              title: 'Bathroom Break',
              startTime: progClamp.endTime,
              endTime: breakClamp.endTime,
              duration: breakDur,
              mediaOffset: 0,
              isIntermission: true,
              orderIndex: orderIndex++,
            });
            addedCount++;
            currentStartTime = new Date(breakClamp.endTime);
          } else {
            currentStartTime = new Date(progClamp.endTime);
          }
        } else {
          currentStartTime = new Date(progClamp.endTime);
        }
      }
    }

    if (schedulesToCreate.length > 0) {
      await prisma.programSchedule.createMany({
        data: schedulesToCreate,
      });
    }

    // Clean up old past schedules older than 12 hours
    const purgeTime = new Date(now.getTime() - 12 * 60 * 60 * 1000);
    await prisma.programSchedule.deleteMany({
      where: {
        channelId,
        endTime: { lt: purgeTime },
      },
    });

    return addedCount;
  }

  /**
   * Calculates the exact playout state and offset for a channel right now
   */
  static async getCurrentPlayoutState(channelId: string, timestamp: Date = new Date()): Promise<PlayoutState> {
    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
    });

    if (!channel) {
      throw new Error(`Channel ${channelId} not found`);
    }

    // Ensure we have active schedules only if none exist in the future
    const upcomingCount = await prisma.programSchedule.count({
      where: {
        channelId,
        endTime: { gt: timestamp },
      },
    });

    if (upcomingCount === 0) {
      await this.ensureSchedule(channelId, 24);
    }

    const currentSchedule = await prisma.programSchedule.findFirst({
      where: {
        channelId,
        startTime: { lte: timestamp },
        endTime: { gt: timestamp },
      },
      include: {
        mediaItem: {
          include: { server: true },
        },
      },
      orderBy: { startTime: 'desc' },
    });

    const nextSchedule = await prisma.programSchedule.findFirst({
      where: {
        channelId,
        startTime: { gte: timestamp },
      },
      include: {
        mediaItem: true,
      },
      orderBy: { startTime: 'asc' },
    });

    const baseUrl = process.env.BASE_URL || '';
    const streamUrl = baseUrl ? `${baseUrl}/channels/${channel.number}/stream.m3u8` : `/channels/${channel.number}/stream.m3u8`;

    if (!currentSchedule) {
      let isOffAir = false;
      let offAirMessage = 'Off-Air (Broadcasting Resumes Shortly)';

      try {
        if (channel.rules) {
          const rules: ChannelRules = JSON.parse(channel.rules);
          if (rules.timeBlocks && Array.isArray(rules.timeBlocks)) {
            const hour = timestamp.getHours();
            const activeOffAir = rules.timeBlocks.find(
              b => b.type === 'off_air' && this.isHourInBlock(hour, b.startHour, b.endHour)
            );
            if (activeOffAir) {
              isOffAir = true;
              const resumeHour = String(activeOffAir.endHour).padStart(2, '0');
              offAirMessage = `Off-Air (Broadcasting Resumes at ${resumeHour}:00)`;
            }
          }
        }
      } catch {}

      return {
        channelId: channel.id,
        channelNumber: channel.number,
        channelName: channel.name,
        currentProgram: null,
        nextProgram: null,
        streamUrl,
        isIntermission: !isOffAir,
        isOffAir,
        offAirMessage,
      };
    }

    const media = currentSchedule.mediaItem;
    const elapsedSeconds = Math.max(0, Math.floor((timestamp.getTime() - currentSchedule.startTime.getTime()) / 1000));
    const duration = currentSchedule.duration;
    const isOverrun = elapsedSeconds > duration;
    const remainingSeconds = isOverrun
      ? Math.max(0, Math.floor((currentSchedule.endTime.getTime() - timestamp.getTime()) / 1000))
      : Math.max(0, duration - elapsedSeconds);
    const progressPercentage = Math.min(100, Math.round((elapsedSeconds / Math.max(1, duration)) * 100));

    const intermissionKind: 'mid_movie' | 'post_program' | undefined = currentSchedule.isIntermission
      ? ((currentSchedule.mediaOffset || 0) > 0 ? 'mid_movie' : 'post_program')
      : undefined;

    const intermissionOverview = currentSchedule.isIntermission
      ? (intermissionKind === 'mid_movie'
          ? `Bathroom break! ${nextSchedule?.title || `${media.title} (Part 2)`} will resume shortly (with a 5-second recap).`
          : (nextSchedule
              ? `Bathroom break! Up next: ${nextSchedule.title || nextSchedule.mediaItem.title}`
              : 'Bathroom break! Next program begins shortly.'))
      : media.overview;

    let genres: string[] = [];
    try {
      genres = JSON.parse(media.genres || '[]');
    } catch {
      genres = [];
    }

    return {
      channelId: channel.id,
      channelNumber: channel.number,
      channelName: channel.name,
      currentProgram: {
        id: currentSchedule.id,
        mediaItemId: media.id,
        title: currentSchedule.title || media.title,
        type: media.type,
        seriesName: media.seriesName,
        seasonNumber: media.seasonNumber,
        episodeNumber: media.episodeNumber,
        year: media.year,
        overview: intermissionOverview,
        posterUrl: media.posterUrl,
        backdropUrl: media.backdropUrl,
        genres,
        rating: media.rating,
        contentRating: media.contentRating,
        startTime: currentSchedule.startTime.toISOString(),
        endTime: currentSchedule.endTime.toISOString(),
        duration,
        elapsedSeconds,
        remainingSeconds,
        progressPercentage,
        mediaOffset: currentSchedule.mediaOffset || 0,
        isIntermission: currentSchedule.isIntermission || false,
        intermissionKind,
      },
      nextProgram: nextSchedule
        ? {
            id: nextSchedule.id,
            title: nextSchedule.title || nextSchedule.mediaItem.title,
            type: nextSchedule.mediaItem.type,
            seriesName: nextSchedule.mediaItem.seriesName,
            seasonNumber: nextSchedule.mediaItem.seasonNumber,
            episodeNumber: nextSchedule.mediaItem.episodeNumber,
            startTime: nextSchedule.startTime.toISOString(),
            endTime: nextSchedule.endTime.toISOString(),
            duration: nextSchedule.duration,
            posterUrl: nextSchedule.mediaItem.posterUrl,
            isIntermission: nextSchedule.isIntermission || false,
          }
        : null,
      streamUrl,
      isIntermission: currentSchedule.isIntermission || isOverrun,
    };
  }

  /**
   * Resolves the target stream URL with calculated offset for HTTP 302 redirect
   */
  static async resolveStreamRedirectUrl(
    channelNumber: number,
    preferHls: boolean = true,
    timestamp: Date = new Date(),
    customOffsetSeconds?: number,
    maxBitrate?: number,
    overrideProgramId?: string
  ): Promise<string> {
    const channel = await prisma.channel.findUnique({
      where: { number: channelNumber },
    });

    if (!channel) {
      throw new Error(`Channel #${channelNumber} not found`);
    }

    if (overrideProgramId) {
      const overrideSchedule = await prisma.programSchedule.findFirst({
        where: { id: overrideProgramId, channelId: channel.id },
        include: { mediaItem: { include: { server: true } } },
      });

      if (overrideSchedule) {
        const mediaItem = overrideSchedule.mediaItem;
        const offset = customOffsetSeconds !== undefined
          ? Math.max(0, customOffsetSeconds)
          : (overrideSchedule.mediaOffset || 0);

        if (mediaItem.rawMetadata) {
          try {
            const raw = JSON.parse(mediaItem.rawMetadata);
            if (raw.streamUrl) {
              return raw.streamUrl;
            }
          } catch {}
        }

        if (mediaItem.server.type === 'plex') {
          let partKey: string | undefined;
          try {
            if (mediaItem.rawMetadata) {
              const raw = JSON.parse(mediaItem.rawMetadata);
              partKey = raw.partKey;
            }
          } catch {}

          return PlexService.getDirectStreamUrl(
            mediaItem.server.url,
            mediaItem.server.token,
            mediaItem.serverItemId,
            partKey,
            offset,
            preferHls,
            maxBitrate
          );
        } else if (mediaItem.server.type === 'jellyfin') {
          return JellyfinService.getDirectStreamUrl(
            mediaItem.server.url,
            mediaItem.server.token,
            mediaItem.serverItemId,
            offset,
            preferHls,
            maxBitrate
          );
        }
      }
    }

    const state = await this.getCurrentPlayoutState(channel.id, timestamp);

    if (!state.currentProgram) {
      return 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
    }

    const mediaItem = await prisma.mediaItem.findUnique({
      where: { id: state.currentProgram.mediaItemId },
      include: { server: true },
    });

    if (!mediaItem) {
      throw new Error(`MediaItem not found for program`);
    }

    // During intermission / bathroom break, return the standby clip unless the user specifically seeks/resumes
    if (state.isIntermission && customOffsetSeconds === undefined) {
      return 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
    }

    const server = mediaItem.server;
    const mediaOffset = state.currentProgram.mediaOffset || 0;
    const offset = customOffsetSeconds !== undefined ? Math.max(0, customOffsetSeconds) : mediaOffset + state.currentProgram.elapsedSeconds;

    // Check if rawMetadata has demo direct stream
    if (mediaItem.rawMetadata) {
      try {
        const raw = JSON.parse(mediaItem.rawMetadata);
        if (raw.streamUrl) {
          return raw.streamUrl;
        }
      } catch {}
    }

    if (server.type === 'plex') {
      let partKey: string | undefined;
      try {
        if (mediaItem.rawMetadata) {
          const raw = JSON.parse(mediaItem.rawMetadata);
          partKey = raw.partKey;
        }
      } catch {}

      return PlexService.getDirectStreamUrl(
        server.url,
        server.token,
        mediaItem.serverItemId,
        partKey,
        offset,
        preferHls,
        maxBitrate
      );
    } else if (server.type === 'jellyfin') {
      return JellyfinService.getDirectStreamUrl(
        server.url,
        server.token,
        mediaItem.serverItemId,
        offset,
        preferHls,
        maxBitrate
      );
    }

    return 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
  }

  /**
   * Resolves stream URL specifically for IPTV tuners (TiviMate, Jellyfin Live TV, Plex Live TV tuner, VLC, etc.)
   */
  static async resolveIptvStreamUrl(
    channelNumber: number,
    preferHls: boolean = false,
    timestamp: Date = new Date(),
    customOffsetSeconds?: number,
    maxBitrate?: number
  ): Promise<string> {
    return this.resolveStreamRedirectUrl(
      channelNumber,
      preferHls,
      timestamp,
      customOffsetSeconds,
      maxBitrate
    );
  }

  private static shuffleArray<T>(arr: T[]): T[] {
    const result = [...arr];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
}
