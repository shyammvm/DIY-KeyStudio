import { midiToFrequency } from '../utils/musicTheory';

interface ActiveVoice {
  stop: () => void;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private metronomeGain: GainNode | null = null;
  private activeVoices = new Map<number, ActiveVoice>();
  private sustainedNotes = new Set<number>();
  private sustainDown = false;

  private synthEnabled = true;
  private metronomeEnabled = true;
  private synthVolume = 0.65;
  private metronomeVolume = 0.65;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      // Gentle limiter/compressor prevents clipping when playing multi-note chords
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.15;
      this.compressor.connect(this.ctx.destination);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.synthVolume;
      this.masterGain.connect(this.compressor);

      this.metronomeGain = this.ctx.createGain();
      this.metronomeGain.gain.value = this.metronomeVolume;
      this.metronomeGain.connect(this.compressor);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setSustain(down: boolean): void {
    this.sustainDown = down;
    if (!down) {
      const toStop = Array.from(this.sustainedNotes);
      this.sustainedNotes.clear();
      toStop.forEach((m) => this.forceStopNote(m));
    }
  }
  setSynthEnabled(enabled: boolean): void {
    this.synthEnabled = enabled;
    if (!enabled) {
      this.stopAllNotes();
    }
  }

  setMetronomeEnabled(enabled: boolean): void {
    this.metronomeEnabled = enabled;
  }

  setSynthVolume(vol: number): void {
    this.synthVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.synthVolume, this.ctx.currentTime, 0.015);
    }
  }

  setMetronomeVolume(vol: number): void {
    this.metronomeVolume = Math.max(0, Math.min(1, vol));
    if (this.metronomeGain && this.ctx) {
      this.metronomeGain.gain.setTargetAtTime(this.metronomeVolume, this.ctx.currentTime, 0.015);
    }
  }

  /**
   * Plays a clean, warm acoustic/electric-piano voice using harmonic sine partials
   * so low notes (C2–C4) and high notes (C5–C7) stay balanced and free of triangle buzz.
   * `forcePlay` bypasses `synthEnabled` (used for Demo / Listen & Watch playback).
   */
  playNote(midi: number, velocity = 90, forcePlay = false): void {
    if (!forcePlay && !this.synthEnabled) return;
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    this.forceStopNote(midi);

    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.2, Math.min(1, velocity / 127));

    // Brightness scales gently with register & velocity (warmer on bass, brighter on midrange)
    const harmonicScale = midi < 48 ? 0.55 : midi > 76 ? 0.45 : 0.8;

    // Partial 1: Pure fundamental
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    // Partial 2: Octave overtone (adds piano body, decays faster than fundamental)
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.28 * harmonicScale * velNorm, now);
    osc2Gain.gain.exponentialRampToValueAtTime(0.025, now + 0.65);

    // Partial 3: 3rd harmonic subtle attack sheen (fades quickly so sustain stays pure)
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, now);

    const osc3Gain = ctx.createGain();
    osc3Gain.gain.setValueAtTime(0.11 * harmonicScale * velNorm, now);
    osc3Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    // Master note amplitude envelope (natural piano-like decay)
    const env = ctx.createGain();
    const peak = 0.34 * velNorm;
    const decayTime = midi < 50 ? 3.8 : midi > 76 ? 2.1 : 2.9;

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.008);
    env.gain.exponentialRampToValueAtTime(peak * 0.42, now + 0.28);
    env.gain.exponentialRampToValueAtTime(0.0001, now + decayTime);

    osc1.connect(env);
    osc2.connect(osc2Gain);
    osc2Gain.connect(env);
    osc3.connect(osc3Gain);
    osc3Gain.connect(env);
    env.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);

    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      const param = env.gain as AudioParam & { cancelAndHoldAtTime?: (time: number) => void };
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(t);
      } else {
        param.cancelScheduledValues(t);
        param.setValueAtTime(Math.max(0.0001, param.value), t);
      }
      // Smooth 110ms damper release (prevents clicks/pops on note off)
      param.setTargetAtTime(0.0001, t, 0.032);
      const stopAt = t + 0.16;
      osc1.stop(stopAt);
      osc2.stop(stopAt);
      osc3.stop(stopAt);
    };

    this.activeVoices.set(midi, { stop });
  }

  private forceStopNote(midi: number): void {
    const voice = this.activeVoices.get(midi);
    if (voice) {
      voice.stop();
      this.activeVoices.delete(midi);
    }
    this.sustainedNotes.delete(midi);
  }

  stopNote(midi: number): void {
    if (this.sustainDown) {
      if (this.activeVoices.has(midi)) {
        this.sustainedNotes.add(midi);
      }
      return;
    }
    this.forceStopNote(midi);
  }

  stopAllNotes(): void {
    this.sustainDown = false;
    this.sustainedNotes.clear();
    this.activeVoices.forEach((v) => v.stop());
    this.activeVoices.clear();
  }

  /**
   * Plays a dry, crisp woodblock-style metronome click without pitch-bend artifacts.
   */
  playMetronomeClick(isAccent: boolean): void {
    if (!this.metronomeEnabled) return;
    const ctx = this.ensureContext();
    if (!this.metronomeGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isAccent ? 1560 : 1040, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(isAccent ? 0.36 : 0.2, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(env);
    env.connect(this.metronomeGain);

    osc.start(now);
    osc.stop(now + 0.04);
  }

  /**
   * Subtle error thud when pressing a wrong key in Wait Mode.
   */
  playSoftWrongCue(): void {
    if (!this.synthEnabled) return;
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(105, now + 0.08);
    env.gain.setValueAtTime(0.12, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }
}

export const audioEngine = new AudioEngine();
