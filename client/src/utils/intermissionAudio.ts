/**
 * Synthesizes relaxing cinema-lounge intermission music, broadcast chimes,
 * final-5-second countdown ticks, and optional voice announcement using Web Audio API.
 */
class IntermissionAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private chordTimer: ReturnType<typeof setInterval> | null = null;
  private activeOscillators = new Set<OscillatorNode>();
  private isRunning = false;
  private muted = true;
  private chordIndex = 0;

  // Warm jazz-lounge progression: Cmaj7 -> Am7 -> Dm7 -> G7
  private readonly chords: number[][] = [
    [261.63, 329.63, 392.0, 493.88], // Cmaj7
    [220.0, 261.63, 329.63, 392.0],  // Am7
    [293.66, 349.23, 440.0, 523.25], // Dm7
    [246.94, 293.66, 349.23, 440.0], // G7sus/G9 feel
  ];

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startTime + 0.08);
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

  private playStartChime() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.playTone(523.25, now, 0.55, 0.22, 'triangle');        // C5
    this.playTone(659.25, now + 0.14, 0.75, 0.22, 'triangle'); // E5
    this.playTone(783.99, now + 0.28, 1.0, 0.2, 'sine');       // G5
  }

  private playChordStep() {
    if (!this.ctx || !this.isRunning) return;
    const now = this.ctx.currentTime;
    const chord = this.chords[this.chordIndex % this.chords.length];
    this.chordIndex++;

    // Soft electric-piano pad voices
    chord.forEach((freq, idx) => {
      this.playTone(freq, now + idx * 0.04, 3.8, 0.08, idx === 0 ? 'triangle' : 'sine');
    });

    // Gentle bell arpeggio accents
    this.playTone(chord[1] * 2, now + 1.0, 0.9, 0.045, 'sine');
    this.playTone(chord[2] * 2, now + 2.0, 0.9, 0.045, 'sine');
    this.playTone(chord[3] * 2, now + 3.0, 0.9, 0.04, 'sine');
  }

  start(options: { announcement?: string; muted?: boolean } = {}) {
    this.stop();
    this.muted = options.muted ?? true;
    this.chordIndex = 0;

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.isRunning = true;
    this.playStartChime();

    // Start lounge loop
    this.playChordStep();
    this.chordTimer = setInterval(() => {
      if (this.isRunning) {
        this.playChordStep();
      }
    }, 4000);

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
      this.playTone(secondsLeft === 1 ? 880 : 660, now, 0.25, 0.16, 'triangle');
    } else if (secondsLeft === 0) {
      this.playTone(523.25, now, 0.45, 0.2, 'triangle');
      this.playTone(783.99, now + 0.1, 0.65, 0.2, 'sine');
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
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
    if (this.chordTimer) {
      clearInterval(this.chordTimer);
      this.chordTimer = null;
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
