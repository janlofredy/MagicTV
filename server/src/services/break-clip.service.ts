import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

const FONT_CANDIDATES = [
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/ttf-dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/System/Library/Fonts/Helvetica.ttc',
  '/Library/Fonts/Arial.ttf',
];

export function findSystemFontPath(): string | undefined {
  for (const candidate of FONT_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export function findBreakAudioPath(): string | undefined {
  const candidates: string[] = [];
  if (process.env.BREAK_AUDIO_PATH) {
    candidates.push(process.env.BREAK_AUDIO_PATH);
  }
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  candidates.push(
    path.resolve(currentDir, '../../assets/bathroom-break-music.mp3'),
    path.resolve(process.cwd(), 'assets/bathroom-break-music.mp3'),
    path.resolve(process.cwd(), 'server/assets/bathroom-break-music.mp3')
  );
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size > 0) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return undefined;
}

export function getCacheDir(): string {
  if (process.env.MAGICTV_CACHE_DIR) {
    return process.env.MAGICTV_CACHE_DIR;
  }
  if (fs.existsSync('/data')) {
    return '/data/cache';
  }
  return path.join(os.tmpdir(), 'magictv-cache');
}

export function getFfmpegBinary(): string {
  return process.env.FFMPEG_PATH || 'ffmpeg';
}

export function computeBreakClipSeek(
  clipDuration: number,
  remainingSeconds: number
): { seekSeconds: number; playSeconds: number } {
  const safeClipDuration = Math.max(1, Math.floor(clipDuration));
  const playSeconds = Math.max(1, Math.min(safeClipDuration, Math.ceil(remainingSeconds)));
  const seekSeconds = Math.max(0, safeClipDuration - playSeconds);
  return { seekSeconds, playSeconds };
}

function escapeDrawtext(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export function buildBreakClipGenerateArgs(
  durationSeconds: number,
  outputPath: string,
  fontPath?: string,
  audioPath?: string
): string[] {
  const dur = Math.max(30, Math.min(1800, Math.floor(durationSeconds)));
  const fontPrefix = fontPath ? `fontfile='${escapeDrawtext(fontPath)}':` : '';

  // Countdown expression: remaining = max(0, dur - floor(t))
  // Render MM:SS using eif for 2-digit zero-padded minutes and seconds
  const countdownExpr =
    `%{eif\\:trunc(max(0\\,${dur}-t)/60)\\:d\\:2}\\:%{eif\\:mod(trunc(max(0\\,${dur}-t))\\,60)\\:d\\:2}`;

  const videoFilter = [
    `drawtext=${fontPrefix}text='BATHROOM BREAK':fontcolor=0xf59e0b:fontsize=56:x=(w-text_w)/2:y=h*0.24`,
    `drawtext=${fontPrefix}text='Intermission • Next Program Starting Soon':fontcolor=0xcbd5e1:fontsize=28:x=(w-text_w)/2:y=h*0.36`,
    `drawtext=${fontPrefix}text='${countdownExpr}':fontcolor=0xfacc15:fontsize=112:x=(w-text_w)/2:y=h*0.50`,
  ].join(',');

  // Warm major-7th cinema-lounge chord pad fallback when no MP3 asset is present
  const audioExpr =
    '0.10*(sin(2*PI*261.63*t)+0.8*sin(2*PI*329.63*t)+0.7*sin(2*PI*392.00*t)+0.5*sin(2*PI*493.88*t))*(0.7+0.3*sin(2*PI*0.25*t))';

  const audioInputs = audioPath
    ? ['-stream_loop', '-1', '-i', audioPath]
    : ['-f', 'lavfi', '-i', `aevalsrc=${audioExpr}:s=48000:c=stereo:d=${dur}`];

  return [
    '-hide_banner',
    '-loglevel', 'error',
    '-y',
    '-f', 'lavfi',
    '-i', `color=c=#0b1120:s=1280x720:r=24:d=${dur}`,
    ...audioInputs,
    '-t', String(dur),
    '-vf', videoFilter,
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-tune', 'stillimage',
    '-pix_fmt', 'yuv420p',
    '-g', '48',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ar', '48000',
    '-ac', '2',
    ...(audioPath ? ['-shortest'] : []),
    '-f', 'mpegts',
    outputPath,
  ];
}

export class BreakClipService {
  private static inFlight = new Map<number, Promise<string>>();

  static async ensureBreakClip(durationSeconds: number = 300): Promise<string> {
    const dur = Math.max(30, Math.min(1800, Math.floor(durationSeconds || 300)));
    const cacheDir = getCacheDir();
    const targetPath = path.join(cacheDir, `bathroom-break-v2-${dur}s.ts`);

    try {
      const stat = fs.statSync(targetPath);
      if (stat.isFile() && stat.size > 0) {
        return targetPath;
      }
    } catch {
      // File doesn't exist yet
    }

    const existingPromise = this.inFlight.get(dur);
    if (existingPromise) {
      return existingPromise;
    }

    const genPromise = (async () => {
      fs.mkdirSync(cacheDir, { recursive: true });
      const tmpPath = `${targetPath}.tmp.ts`;
      const fontPath = findSystemFontPath();
      const audioPath = findBreakAudioPath();
      const args = buildBreakClipGenerateArgs(dur, tmpPath, fontPath, audioPath);

      await new Promise<void>((resolve, reject) => {
        const proc = spawn(getFfmpegBinary(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let stderr = '';
        proc.stderr?.on('data', chunk => {
          stderr += chunk.toString();
        });
        proc.on('error', err => reject(err));
        proc.on('exit', code => {
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(`ffmpeg break clip generation failed (code ${code}): ${stderr.trim()}`));
          }
        });
      });

      fs.renameSync(tmpPath, targetPath);
      return targetPath;
    })();

    this.inFlight.set(dur, genPromise);
    try {
      return await genPromise;
    } finally {
      this.inFlight.delete(dur);
    }
  }
}
