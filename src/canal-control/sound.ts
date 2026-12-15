/**
 * Canal Control's sounds, synthesized with Web Audio: no files to load.
 * Every voice has a soft attack and release so nothing clicks, and everything
 * runs through one gentle compressor so the mix stays even.
 */

type TVoice = {
  frequency: number;
  /** Where the pitch glides to by the end. */
  to?: number;
  type?: OscillatorType;
  ms: number;
  gain?: number;
  delay?: number;
  /** A lowpass cutoff, to soften bright waveforms. */
  cutoff?: number;
};

type TNoise = {
  ms: number;
  /** The band of noise to keep, and where it sweeps to. */
  band: number;
  bandTo?: number;
  q?: number;
  gain?: number;
  delay?: number;
};

export class CanalSound {
  muted: boolean;
  private context: AudioContext | undefined;
  private output: AudioNode | undefined;
  private noiseBuffer: AudioBuffer | undefined;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  private ready() {
    if (this.muted) return undefined;
    if (!this.context) {
      this.context = new AudioContext();
      const compressor = this.context.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.ratio.value = 4;
      const master = this.context.createGain();
      master.gain.value = 0.7;
      master.connect(compressor).connect(this.context.destination);
      this.output = master;
      const length = this.context.sampleRate;
      this.noiseBuffer = this.context.createBuffer(1, length, length);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.context.state === "suspended") void this.context.resume();
    return this.context;
  }

  /** An envelope that rises fast and falls away smoothly. */
  private envelope(context: AudioContext, start: number, ms: number, gain: number) {
    const node = context.createGain();
    const end = start + ms / 1000;
    node.gain.setValueAtTime(0.0001, start);
    node.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.012, ms / 4000));
    node.gain.exponentialRampToValueAtTime(0.0001, end);
    return { node, end };
  }

  private voice({ frequency, to = frequency, type = "sine", ms, gain = 0.2, delay = 0, cutoff }: TVoice) {
    const context = this.ready();
    if (!context || !this.output) return;
    const start = context.currentTime + delay / 1000;
    const { node, end } = this.envelope(context, start, ms, gain);
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, end);
    let chain: AudioNode = oscillator;
    if (cutoff) {
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = cutoff;
      chain = chain.connect(filter);
    }
    chain.connect(node).connect(this.output);
    oscillator.start(start);
    oscillator.stop(end + 0.05);
  }

  private noise({ ms, band, bandTo = band, q = 1.5, gain = 0.15, delay = 0 }: TNoise) {
    const context = this.ready();
    if (!context || !this.output || !this.noiseBuffer) return;
    const start = context.currentTime + delay / 1000;
    const { node, end } = this.envelope(context, start, ms, gain);
    const source = context.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = q;
    filter.frequency.setValueAtTime(band, start);
    filter.frequency.exponentialRampToValueAtTime(bandTo, end);
    source.connect(filter).connect(node).connect(this.output);
    source.start(start);
    source.stop(end + 0.05);
  }

  /** A small random detune, so repeated sounds don't feel mechanical. */
  private vary(value: number) {
    return value * (0.94 + Math.random() * 0.12);
  }

  /** A pipe clunks into place. */
  place() {
    this.voice({ frequency: this.vary(190), to: 110, type: "triangle", ms: 140, gain: 0.35 });
    this.noise({ ms: 45, band: 1800, gain: 0.12 });
  }

  /** A dry pipe is pulled out and another clunks in. */
  replace() {
    this.voice({ frequency: 520, to: 260, ms: 120, gain: 0.12 });
    this.voice({ frequency: this.vary(170), to: 100, type: "triangle", ms: 150, gain: 0.3, delay: 90 });
    this.noise({ ms: 45, band: 1500, gain: 0.1, delay: 90 });
  }

  /** A muffled knock: nothing can go there. */
  blocked() {
    this.voice({ frequency: 120, to: 90, type: "square", ms: 90, gain: 0.12, cutoff: 500 });
    this.voice({ frequency: 105, to: 80, type: "square", ms: 110, gain: 0.1, cutoff: 500, delay: 100 });
  }

  /** Water moves on a tile: a bubbly bloop. */
  wave() {
    const base = this.vary(260);
    this.voice({ frequency: base, to: base * 2.6, ms: 140, gain: 0.22 });
    this.voice({ frequency: base * 1.5, to: base * 3.4, ms: 110, gain: 0.12, delay: 70 });
    this.noise({ ms: 220, band: 500, bandTo: 1400, q: 3, gain: 0.06 });
  }

  /** A soft tick in the last seconds before a wave. */
  tick(last: boolean) {
    this.voice({ frequency: last ? 1320 : 990, ms: 60, gain: 0.07 });
  }

  /** Speeding up whooshes up; slowing down whooshes down. */
  speed(fast: boolean) {
    this.noise({ ms: 260, band: fast ? 400 : 2400, bandTo: fast ? 2400 : 400, q: 2.5, gain: 0.12 });
  }

  /** The drain fills: a rising chime. */
  cleared() {
    [523.25, 659.25, 783.99, 1046.5].forEach((frequency, i) => {
      this.voice({ frequency, type: "triangle", ms: 420, gain: 0.2, delay: i * 95 });
      this.voice({ frequency: frequency * 2, ms: 300, gain: 0.04, delay: i * 95 });
    });
    this.noise({ ms: 500, band: 800, bandTo: 3000, q: 2, gain: 0.05, delay: 80 });
  }

  /** Water spills: a gurgle, then two falling notes. */
  over() {
    for (let i = 0; i < 4; i++) {
      this.voice({ frequency: this.vary(420 - i * 70), to: 120, ms: 140, gain: 0.14, delay: i * 85 });
    }
    this.noise({ ms: 450, band: 900, bandTo: 250, q: 2, gain: 0.1 });
    this.voice({ frequency: 392, to: 370, type: "triangle", ms: 320, gain: 0.16, delay: 420 });
    this.voice({ frequency: 311.13, to: 290, type: "triangle", ms: 520, gain: 0.16, delay: 720 });
  }
}
