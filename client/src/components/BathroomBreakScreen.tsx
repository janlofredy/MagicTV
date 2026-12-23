import React, { useEffect, useRef, useState } from 'react';
import { Coffee, FastForward, Volume2, VolumeX, Tv } from 'lucide-react';
import { intermissionAudio } from '../utils/intermissionAudio.js';

interface BathroomBreakProgram {
  id: string;
  mediaItemId?: string;
  title: string;
  overview?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  endTime: string;
  duration: number;
  remainingSeconds: number;
  mediaOffset?: number;
  intermissionKind?: 'mid_movie' | 'post_program';
}

interface NextProgramPreview {
  id: string;
  mediaItemId?: string;
  title: string;
  type?: string;
  seriesName?: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  startTime: string;
  posterUrl?: string | null;
  isIntermission?: boolean;
}

interface BathroomBreakScreenProps {
  currentProgram: BathroomBreakProgram;
  nextProgram?: NextProgramPreview | null;
  channelNumber?: number;
  channelName?: string;
  isMuted: boolean;
  onToggleMute: () => void;
  onCountdownComplete: () => void;
  onSkipMidMovie: (mediaOffset: number) => void;
  onSkipToNext: (nextProgramId: string) => void;
}

export const BathroomBreakScreen: React.FC<BathroomBreakScreenProps> = ({
  currentProgram,
  nextProgram,
  channelNumber,
  channelName,
  isMuted,
  onToggleMute,
  onCountdownComplete,
  onSkipMidMovie,
  onSkipToNext,
}) => {
  const isMidMovie =
    currentProgram.intermissionKind === 'mid_movie' ||
    (currentProgram.mediaOffset || 0) > 0;

  const totalDuration = Math.max(1, currentProgram.duration || 300);

  // Anchor countdown end time using server remainingSeconds to avoid client/server clock skew
  const anchorEndMsRef = useRef<number>(
    Date.now() + Math.max(0, currentProgram.remainingSeconds) * 1000
  );
  const completedIdRef = useRef<string | null>(null);
  const lastTickSecondRef = useRef<number | null>(null);

  const [secondsLeft, setSecondsLeft] = useState<number>(
    Math.max(0, currentProgram.remainingSeconds)
  );

  // Re-anchor whenever the break program or server remainingSeconds updates
  useEffect(() => {
    anchorEndMsRef.current =
      Date.now() + Math.max(0, currentProgram.remainingSeconds) * 1000;
    setSecondsLeft(Math.max(0, currentProgram.remainingSeconds));
    if (completedIdRef.current !== currentProgram.id) {
      lastTickSecondRef.current = null;
    }
  }, [currentProgram.id, currentProgram.remainingSeconds]);

  // Start/stop lounge audio + announcement on mount/unmount
  useEffect(() => {
    const cleanMovieTitle = currentProgram.title
      .replace(/^Intermission:\s*Bathroom Break\s*\(([^)]+)\)$/i, '$1')
      .replace(/\s*\((Part 1|Part 2|Intermission[^)]*)\)/gi, '')
      .trim();

    const announcement = isMidMovie
      ? `Bathroom break. ${nextProgram?.title || cleanMovieTitle || 'Your movie'} will resume shortly.`
      : nextProgram
        ? `Bathroom break. Up next: ${nextProgram.title}.`
        : 'Bathroom break. Next program begins shortly.';

    intermissionAudio.start({
      announcement,
      muted: isMuted,
    });

    return () => {
      intermissionAudio.stop();
    };
  }, [currentProgram.id]);

  // Sync mute state with audio engine
  useEffect(() => {
    intermissionAudio.setMuted(isMuted);
  }, [isMuted]);

  // Smooth live countdown tick
  useEffect(() => {
    const updateTimer = () => {
      const rem = Math.max(0, Math.ceil((anchorEndMsRef.current - Date.now()) / 1000));
      setSecondsLeft(rem);

      if (rem <= 5 && rem >= 0 && lastTickSecondRef.current !== rem) {
        lastTickSecondRef.current = rem;
        intermissionAudio.playCountdownTick(rem);
      }

      if (rem === 0 && completedIdRef.current !== currentProgram.id) {
        completedIdRef.current = currentProgram.id;
        onCountdownComplete();
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 250);
    return () => clearInterval(interval);
  }, [currentProgram.id, onCountdownComplete]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formattedCountdown = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const elapsed = Math.max(0, totalDuration - secondsLeft);
  const progressPct = Math.min(100, Math.max(0, (elapsed / totalDuration) * 100));

  const ringRadius = 54;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progressPct / 100);

  const cleanTitle = currentProgram.title
    .replace(/^Intermission:\s*Bathroom Break\s*\(([^)]+)\)$/i, '$1')
    .replace(/\s*\((Part 1|Part 2|Intermission[^)]*)\)/gi, '')
    .trim();

  const resolveArtworkUrl = (
    rawUrl?: string | null,
    mediaItemId?: string,
    imgType: 'poster' | 'backdrop' = 'poster'
  ): string | null => {
    if (!rawUrl) return null;
    if (rawUrl.startsWith('https://') || rawUrl.startsWith('/api/')) return rawUrl;
    if (mediaItemId) {
      return `/api/proxy/image?mediaId=${mediaItemId}&type=${imgType}`;
    }
    return rawUrl;
  };

  const currentPosterSrc = resolveArtworkUrl(currentProgram.posterUrl, currentProgram.mediaItemId, 'poster');
  const nextPosterSrc = resolveArtworkUrl(nextProgram?.posterUrl, nextProgram?.mediaItemId, 'poster');
  const backdropImage =
    resolveArtworkUrl(currentProgram.backdropUrl, currentProgram.mediaItemId, 'backdrop') ||
    nextPosterSrc ||
    currentPosterSrc;

  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/95 backdrop-blur-md select-none text-center p-6 overflow-hidden">
      {/* Ambient blurred cinema backdrop */}
      {backdropImage && (
        <div
          className="absolute inset-0 opacity-20 bg-cover bg-center filter blur-2xl scale-110 pointer-events-none transition-opacity duration-700"
          style={{ backgroundImage: `url(${backdropImage})` }}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-950/80 to-slate-950 pointer-events-none" />

      <div className="relative z-10 flex flex-col items-center max-w-xl w-full">
        {/* Top badge */}
        <div className="flex items-center gap-2 mb-4">
          <span className="px-3.5 py-1 rounded-full text-xs font-mono font-bold tracking-widest bg-amber-500/15 text-amber-300 border border-amber-500/30 uppercase shadow-sm flex items-center gap-2">
            <Coffee className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
            INTERMISSION • BATHROOM BREAK
          </span>
          {channelNumber !== undefined && (
            <span className="px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-slate-900/90 text-slate-300 border border-slate-700/80">
              CH {channelNumber}{channelName ? ` • ${channelName}` : ''}
            </span>
          )}
        </div>

        <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight mb-2">
          Bathroom Break
        </h1>

        <p className="text-sm sm:text-base text-slate-300 font-medium mb-6 max-w-md">
          {isMidMovie ? (
            <>
              Stretch or grab snacks!{' '}
              <span className="text-white font-bold">{nextProgram?.title || cleanTitle || 'The movie'}</span>{' '}
              will resume automatically (with a 5s rewind recap).
            </>
          ) : (
            <>
              Stretch, refill your drink, or use the restroom before the next program starts.
            </>
          )}
        </p>

        {/* Circular + Bar Countdown Timer Card */}
        <div className="w-full bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-2xl mb-5">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-5">
            {/* Circular SVG Countdown Ring */}
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 128 128">
                <circle
                  cx="64"
                  cy="64"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  className="text-slate-800"
                />
                <circle
                  cx="64"
                  cy="64"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#breakTimerGrad)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-300 ease-linear"
                />
                <defs>
                  <linearGradient id="breakTimerGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#f59e0b" />
                    <stop offset="100%" stopColor="#facc15" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  {isMidMovie ? 'Resumes' : 'Up Next'}
                </span>
                <span className="text-2xl font-black font-mono tabular-nums text-amber-400">
                  {formattedCountdown}
                </span>
              </div>
            </div>

            {/* Right-side info + Up Next card */}
            <div className="flex-1 w-full text-left space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono uppercase tracking-wider text-slate-400 font-semibold">
                  {isMidMovie ? 'Resuming Feature' : 'Coming Up Next'}
                </span>
                <button
                  onClick={onToggleMute}
                  className={`pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                    isMuted
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40'
                      : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/40'
                  }`}
                >
                  {isMuted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>Enable Break Audio [M]</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                      <span>Break Audio Playing</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800/90">
                {(isMidMovie ? currentPosterSrc : nextPosterSrc) ? (
                  <img
                    src={(isMidMovie ? currentPosterSrc : nextPosterSrc) || ''}
                    alt=""
                    className="w-10 h-14 object-cover rounded-lg border border-slate-800 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-14 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0">
                    <Tv className="w-4 h-4 text-slate-500" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white truncate">
                    {isMidMovie
                      ? (nextProgram?.title || `${cleanTitle || 'Movie'} (Part 2)`)
                      : nextProgram?.title || 'Next Scheduled Program'}
                  </div>
                  <div className="text-xs text-slate-400 truncate mt-0.5">
                    {isMidMovie
                      ? 'Includes 5-second rewind recap'
                      : nextProgram?.seriesName
                        ? `${nextProgram.seriesName} • S${String(nextProgram.seasonNumber || 1).padStart(2, '0')}E${String(nextProgram.episodeNumber || 1).padStart(2, '0')}`
                        : 'Starts automatically when timer ends'}
                  </div>
                </div>
              </div>

              {/* Linear progress bar */}
              <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-amber-500 to-yellow-400 h-full rounded-full transition-all duration-300 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Skip Break Action */}
        {isMidMovie ? (
          <button
            onClick={() => onSkipMidMovie(currentProgram.mediaOffset || 0)}
            className="pointer-events-auto flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white font-semibold text-xs transition-all shadow-md active:scale-95"
          >
            <FastForward className="w-4 h-4 text-amber-400" />
            <span>Skip Break & Resume Now</span>
          </button>
        ) : nextProgram ? (
          <button
            onClick={() => onSkipToNext(nextProgram.id)}
            className="pointer-events-auto flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white font-semibold text-xs transition-all shadow-md active:scale-95"
          >
            <FastForward className="w-4 h-4 text-amber-400" />
            <span>Skip Break & Play Up Next</span>
          </button>
        ) : null}

        <p className="mt-5 text-[11px] text-slate-500 font-mono">
          Music: &ldquo;Local Forecast - Elevator&rdquo; by Kevin MacLeod (CC BY 3.0)
        </p>
      </div>
    </div>
  );
};
