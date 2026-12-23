import { ChildProcess, spawn, spawnSync } from 'child_process';
import { Request, Response } from 'express';
import { prisma } from '../db.js';
import { SchedulerService } from './scheduler.service.js';
import { BreakClipService, computeBreakClipSeek, getFfmpegBinary } from './break-clip.service.js';

export function urlAlreadyAppliesOffset(url: string): boolean {
  return /([?&](StartTimeTicks|offset)=)/i.test(url);
}

export function buildMediaFfmpegArgs(
  mediaUrl: string,
  remainingSeconds: number,
  offsetSeconds: number
): string[] {
  const safeRemaining = Math.max(1, Math.ceil(remainingSeconds));
  const safeOffset = Math.max(0, Math.floor(offsetSeconds));
  const includeSeek = safeOffset > 0 && !urlAlreadyAppliesOffset(mediaUrl);

  return [
    '-hide_banner',
    '-loglevel', 'error',
    '-re',
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_delay_max', '5',
    ...(includeSeek ? ['-ss', String(safeOffset)] : []),
    '-i', mediaUrl,
    '-t', String(safeRemaining),
    '-c', 'copy',
    '-mpegts_flags', '+initial_discontinuity',
    '-f', 'mpegts',
    'pipe:1',
  ];
}

export function buildBreakFfmpegArgs(
  clipPath: string,
  seekSeconds: number,
  playSeconds: number
): string[] {
  const safePlay = Math.max(1, Math.ceil(playSeconds));
  const safeSeek = Math.max(0, Math.floor(seekSeconds));

  return [
    '-hide_banner',
    '-loglevel', 'error',
    '-re',
    ...(safeSeek > 0 ? ['-ss', String(safeSeek)] : []),
    '-i', clipPath,
    '-t', String(safePlay),
    '-c', 'copy',
    '-mpegts_flags', '+initial_discontinuity',
    '-f', 'mpegts',
    'pipe:1',
  ];
}

class ChannelStreamSession {
  private viewers = new Set<Response>();
  private currentProc: ChildProcess | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private loopRunning = false;
  private rapidFailures = 0;

  constructor(
    private readonly channelId: string,
    private readonly channelNumber: number,
    private readonly maxBitrate: number | undefined,
    private readonly onClosed: () => void
  ) {}

  addViewer(req: Request, res: Response) {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    this.viewers.add(res);

    const cleanup = () => {
      if (!this.viewers.delete(res)) return;
      if (this.viewers.size === 0 && !this.stopped) {
        this.idleTimer = setTimeout(() => {
          if (this.viewers.size === 0) {
            this.stop();
          }
        }, 8000);
      }
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);

    if (!this.loopRunning) {
      this.loopRunning = true;
      void this.runLoop();
    }
  }

  private broadcast(chunk: Buffer) {
    for (const res of this.viewers) {
      if (res.writableEnded || res.destroyed) {
        this.viewers.delete(res);
        continue;
      }
      try {
        res.write(chunk);
      } catch {
        this.viewers.delete(res);
      }
    }
  }

  private async runLoop() {
    const ffmpeg = getFfmpegBinary();

    while (!this.stopped && this.viewers.size > 0) {
      const startedAt = Date.now();
      let args: string[];

      try {
        const now = new Date();
        const state = await SchedulerService.getCurrentPlayoutState(this.channelId, now);

        if (state.isIntermission || state.isOffAir || !state.currentProgram) {
          const progDur = state.currentProgram?.duration;
          const clipDuration =
            progDur && progDur >= 30 && progDur <= 1800 ? progDur : 300;
          const remaining = state.currentProgram?.remainingSeconds ?? 30;
          const { seekSeconds, playSeconds } = computeBreakClipSeek(clipDuration, remaining);
          const clipPath = await BreakClipService.ensureBreakClip(clipDuration);
          args = buildBreakFfmpegArgs(clipPath, seekSeconds, playSeconds);
        } else {
          const mediaUrl = await SchedulerService.resolveIptvStreamUrl(
            this.channelNumber,
            false,
            now,
            undefined,
            this.maxBitrate
          );
          const totalOffset =
            (state.currentProgram.mediaOffset || 0) + state.currentProgram.elapsedSeconds;
          args = buildMediaFfmpegArgs(
            mediaUrl,
            state.currentProgram.remainingSeconds,
            totalOffset
          );
        }
      } catch (err) {
        console.error(`[FFmpegPlayout] Channel #${this.channelNumber} segment prep error:`, err);
        this.rapidFailures++;
        if (this.rapidFailures >= 5) break;
        await new Promise(r => setTimeout(r, 1500));
        continue;
      }

      if (this.stopped || this.viewers.size === 0) break;

      const exitCode = await new Promise<number | null>(resolve => {
        const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        this.currentProc = proc;

        let stderr = '';
        proc.stdout?.on('data', (chunk: Buffer) => {
          this.broadcast(chunk);
        });
        proc.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        proc.on('error', err => {
          console.error(`[FFmpegPlayout] Channel #${this.channelNumber} spawn error:`, err);
          resolve(-1);
        });
        proc.on('exit', code => {
          if (this.currentProc === proc) {
            this.currentProc = null;
          }
          if (code !== 0 && !this.stopped && stderr.trim()) {
            console.warn(
              `[FFmpegPlayout] Channel #${this.channelNumber} ffmpeg exited (${code}): ${stderr.trim()}`
            );
          }
          resolve(code);
        });
      });

      if (this.stopped || this.viewers.size === 0) break;

      const elapsedMs = Date.now() - startedAt;
      if (exitCode !== 0 && elapsedMs < 1000) {
        this.rapidFailures++;
        if (this.rapidFailures >= 5) {
          console.error(
            `[FFmpegPlayout] Channel #${this.channelNumber} reached 5 rapid failures, closing stream.`
          );
          break;
        }
        await new Promise(r => setTimeout(r, 1500));
      } else {
        this.rapidFailures = 0;
      }
    }

    this.stop();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;

    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    if (this.currentProc && !this.currentProc.killed) {
      try {
        this.currentProc.kill('SIGKILL');
      } catch {}
      this.currentProc = null;
    }

    for (const res of this.viewers) {
      if (!res.writableEnded && !res.destroyed) {
        try {
          res.end();
        } catch {}
      }
    }
    this.viewers.clear();
    this.onClosed();
  }
}

export class FfmpegPlayoutService {
  private static ffmpegAvailableCache: boolean | null = null;
  private static sessions = new Map<number, ChannelStreamSession>();

  static isFfmpegAvailable(): boolean {
    if (this.ffmpegAvailableCache !== null) {
      return this.ffmpegAvailableCache;
    }
    try {
      const res = spawnSync(getFfmpegBinary(), ['-version'], {
        stdio: 'ignore',
        timeout: 3000,
      });
      this.ffmpegAvailableCache = res.status === 0;
    } catch {
      this.ffmpegAvailableCache = false;
    }
    return this.ffmpegAvailableCache;
  }

  static async attachViewer(
    channelNumber: number,
    req: Request,
    res: Response,
    options?: { maxBitrate?: number }
  ): Promise<void> {
    const channel = await prisma.channel.findUnique({
      where: { number: channelNumber },
    });

    if (!channel) {
      res.status(404).send(`Channel #${channelNumber} not found`);
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let session = this.sessions.get(channelNumber);
    if (!session) {
      session = new ChannelStreamSession(
        channel.id,
        channelNumber,
        options?.maxBitrate,
        () => {
          this.sessions.delete(channelNumber);
        }
      );
      this.sessions.set(channelNumber, session);
    }

    session.addViewer(req, res);
  }
}
