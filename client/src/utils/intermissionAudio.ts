/**
 * Plays upbeat royalty-free bathroom break music ("Local Forecast - Elevator" by Kevin MacLeod, CC BY 3.0)
 * via /api/proxy/break-audio, plus gentle Web Audio countdown chimes for the final 5 seconds
 * and an optional voice announcement.
 */
class IntermissionAudioEngine {
  private audioEl: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeOscillators = new Set<OscillatorNode>();
  private isRunning = false;
  private muted = true;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.28, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  private playTone(
    freq: number,
    startTime: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine'
  ) {
    if (!this.ctx || !this.masterGain) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);

    this.activeOscillators.add(osc);
    osc.onended = () => {
      this.activeOscillators.delete(osc);
      gain.disconnect();
    };

    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  start(options: { announcement?: string; muted?: boolean } = {}) {
    this.stop();
    this.muted = options.muted ?? true;
    this.isRunning = true;

    if (typeof window !== 'undefined') {
      const audio = new Audio('/api/proxy/break-audio');
      audio.loop = true;
      audio.volume = 0.45;
      audio.muted = this.muted;
      this.audioEl = audio;
      audio.play().catch(() => {
        // Browser autoplay may defer until user unmutes/interacts
      });
    }

    if (!this.muted && options.announcement) {
      this.speak(options.announcement);
    }
  }

  private speak(text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.95;
      utterance.pitch = 1.0;
      utterance.volume = 0.85;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis errors in restricted environments
    }
  }

  playCountdownTick(secondsLeft: number) {
    if (this.muted || !this.isRunning) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (secondsLeft > 0 && secondsLeft <= 5) {
      this.playTone(secondsLeft === 1 ? 880 : 660, now, 0.22, 0.16, 'triangle');
    } else if (secondsLeft === 0) {
      this.playTone(523.25, now, 0.4, 0.2, 'triangle');
      this.playTone(783.99, now + 0.1, 0.6, 0.2, 'sine');
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    if (this.audioEl) {
      this.audioEl.muted = muted;
      if (!muted && this.isRunning) {
        this.audioEl.play().catch(() => {});
      }
    }

    const ctx = this.ctx;
    if (ctx && this.masterGain) {
      if (!muted && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, now, 0.08);
    }
  }

  stop() {
    this.isRunning = false;

    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.src = '';
      } catch {}
      this.audioEl = null;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    for (const osc of this.activeOscillators) {
      try {
        osc.stop();
      } catch {}
    }
    this.activeOscillators.clear();

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0, now, 0.03);
    }
  }
}

export const intermissionAudio = new IntermissionAudioEngine();
