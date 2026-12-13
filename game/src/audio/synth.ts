import { CUES, type CueId } from './cues';

// The sounds themselves (ILI-2389, ILI-2392 to ILI-2396): every cue is synthesized, so the game
// ships no sound files. A recipe draws its cue into `dest` starting at `t`, on any audio context,
// live or offline, and returns how long it lasts. Each is a signature: a shape of its own, so the
// event is known by ear (Chad, 2026-12-07).
export type Out = { ctx: BaseAudioContext; dest: AudioNode };

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext) {
  let b = noiseBuffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = b.getChannelData(0);
    let x = 22222; // a fixed seed: the same noise every time, so a render replays exactly
    for (let i = 0; i < d.length; i++) {
      x = (x * 1664525 + 1013904223) >>> 0;
      d[i] = x / 2147483648 - 1;
    }
    noiseBuffers.set(ctx, b);
  }
  return b;
}

type Tone = { type?: OscillatorType; f: number; f2?: number; at?: number; dur: number; gain?: number; attack?: number; lp?: number };
export function tone(o: Out, t: number, { type = 'sine', f, f2, at = 0, dur, gain = 0.2, attack = 0.004, lp }: Tone) {
  const { ctx } = o;
  const start = t + at;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, start);
  if (f2) osc.frequency.exponentialRampToValueAtTime(f2, start + dur);
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(gain, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0005, start + dur);
  if (lp) {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = lp;
    osc.connect(flt).connect(g);
  } else osc.connect(g);
  g.connect(o.dest);
  osc.start(start);
  osc.stop(start + dur + 0.02);
  return at + dur;
}

type Noise = { at?: number; dur: number; gain?: number; type?: BiquadFilterType; f: number; f2?: number; q?: number; attack?: number };
export function noise(o: Out, t: number, { at = 0, dur, gain = 0.2, type = 'bandpass', f, f2, q = 1, attack = 0.002 }: Noise) {
  const { ctx } = o;
  const start = t + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const flt = ctx.createBiquadFilter();
  flt.type = type;
  flt.Q.value = q;
  flt.frequency.setValueAtTime(f, start);
  if (f2) flt.frequency.exponentialRampToValueAtTime(f2, start + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(gain, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0005, start + dur);
  src.connect(flt).connect(g).connect(o.dest);
  src.start(start, (start * 0.37) % 0.9);
  src.stop(start + dur + 0.02);
  return at + dur;
}

// A radio keying up: the squelch every call on the net opens with.
const squelch = (o: Out, t: number, at = 0) => noise(o, t, { at, dur: 0.09, gain: 0.16, f: 1900, q: 1.5 });

type Recipe = (o: Out, t: number) => number;
const RECIPES: Record<CueId, Recipe> = {
  // The war room answering a touch: small and dry.
  'ui.tap': (o, t) => tone(o, t, { f: 1250, f2: 1100, dur: 0.035, gain: 0.16 }),
  'ui.deny': (o, t) => tone(o, t, { type: 'square', f: 170, f2: 130, dur: 0.08, gain: 0.1, lp: 600 }),
  'map.select': (o, t) => Math.max(tone(o, t, { f: 880, dur: 0.04, gain: 0.12 }), tone(o, t, { f: 1320, at: 0.045, dur: 0.06, gain: 0.12 })),
  'map.release': (o, t) => tone(o, t, { f: 660, f2: 520, dur: 0.05, gain: 0.1 }),

  // ORION-3: a servo whir as it turns, two rising beeps on the lock, a shutter, then the read.
  'orion.slew': (o, t) => Math.max(tone(o, t, { type: 'sawtooth', f: 180, f2: 320, dur: 0.55, gain: 0.07, attack: 0.08, lp: 900 }), noise(o, t, { dur: 0.55, gain: 0.03, f: 2400, q: 4, attack: 0.1 })),
  'orion.lock': (o, t) => Math.max(tone(o, t, { type: 'square', f: 1480, dur: 0.06, gain: 0.07, lp: 3000 }), tone(o, t, { type: 'square', f: 1976, at: 0.09, dur: 0.12, gain: 0.08, lp: 3500 })),
  'orion.imaging': (o, t) => Math.max(noise(o, t, { dur: 0.03, gain: 0.046, type: 'highpass', f: 3500 }), noise(o, t, { at: 0.07, dur: 0.03, gain: 0.046, type: 'highpass', f: 3500 }), noise(o, t, { at: 0.14, dur: 0.05, gain: 0.04, type: 'highpass', f: 2500 })),
  'orion.clear': (o, t) => Math.max(tone(o, t, { type: 'triangle', f: 880, dur: 0.18, gain: 0.1 }), tone(o, t, { type: 'triangle', f: 1174.66, at: 0.12, dur: 0.3, gain: 0.1 })),
  'orion.contact': (o, t) => Math.max(...[0, 0.16, 0.32].map((at) => tone(o, t, { type: 'square', f: 932.33, f2: 880, at, dur: 0.1, gain: 0.11, lp: 2600 }))),

  // Warnings. The ALERT is a two-tone klaxon; nothing else in the game sounds like it.
  'alert.raise': (o, t) => Math.max(...[0, 0.36].flatMap((at) => [tone(o, t, { type: 'sawtooth', f: 587.33, at, dur: 0.16, gain: 0.16, lp: 2200 }), tone(o, t, { type: 'sawtooth', f: 440, at: at + 0.17, dur: 0.16, gain: 0.16, lp: 2200 })])),
  // ALPHA on the net: squelch, then three notes that ask.
  'alpha.call': (o, t) => Math.max(squelch(o, t), tone(o, t, { type: 'triangle', f: 440, at: 0.1, dur: 0.12, gain: 0.16 }), tone(o, t, { type: 'triangle', f: 440, at: 0.24, dur: 0.12, gain: 0.16 }), tone(o, t, { type: 'triangle', f: 587.33, at: 0.38, dur: 0.3, gain: 0.18 })),
  'alpha.imagery': (o, t) => Math.max(squelch(o, t), tone(o, t, { type: 'triangle', f: 440, at: 0.1, dur: 0.12, gain: 0.11 }), tone(o, t, { type: 'triangle', f: 523.25, at: 0.24, dur: 0.22, gain: 0.11 })),
  // Somebody else's net: fast data chirps, thin and high.
  'traffic.up': (o, t) => Math.max(...[0, 0.05, 0.1, 0.2, 0.25, 0.4, 0.45, 0.5].map((at, i) => tone(o, t, { type: 'square', f: i % 3 ? 2350 : 1870, at, dur: 0.035, gain: 0.06, lp: 4000 }))),
  'radio.line': (o, t) => noise(o, t, { dur: 0.07, gain: 0.3, f: 1900, q: 1.5 }),

  // Strikes: a confirm, each asset's own engine on the way in, then the hit.
  'strike.order': (o, t) => Math.max(tone(o, t, { f: 110, f2: 70, dur: 0.12, gain: 0.25 }), tone(o, t, { type: 'square', f: 660, at: 0.08, dur: 0.06, gain: 0.07, lp: 2500 }), tone(o, t, { type: 'square', f: 990, at: 0.16, dur: 0.1, gain: 0.07, lp: 2500 })),
  'strike.drone': (o, t) => tone(o, t, { type: 'sawtooth', f: 96, f2: 132, at: 0.2, dur: 1.6, gain: 0.09, attack: 0.5, lp: 700 }),
  'strike.heli': (o, t) => Math.max(...Array.from({ length: 10 }, (_, i) => noise(o, t, { at: 0.2 + i * 0.11, dur: 0.09, gain: 0.2 + i * 0.04, type: 'lowpass', f: 260 }))),
  'strike.arrive': (o, t) => Math.max(tone(o, t, { type: 'square', f: 1568, dur: 0.05, gain: 0.07, lp: 3500 }), tone(o, t, { type: 'square', f: 1568, at: 0.1, dur: 0.05, gain: 0.07, lp: 3500 })),
  'strike.hit': (o, t) => Math.max(noise(o, t, { dur: 0.7, gain: 0.275, type: 'lowpass', f: 1800, f2: 120 }), tone(o, t, { f: 95, f2: 32, dur: 0.6, gain: 0.275 })),
  'sniper.shot': (o, t) => Math.max(noise(o, t, { dur: 0.05, gain: 0.22, type: 'highpass', f: 2200 }), tone(o, t, { f: 160, f2: 60, dur: 0.16, gain: 0.165 }), noise(o, t, { at: 0.04, dur: 0.5, gain: 0.044, type: 'lowpass', f: 900, f2: 200 })),
  'sniper.miss': (o, t) => Math.max(noise(o, t, { dur: 0.05, gain: 0.225, type: 'highpass', f: 2200 }), tone(o, t, { f: 2400, f2: 700, at: 0.06, dur: 0.3, gain: 0.053 })),
  'strike.done': (o, t) => Math.max(tone(o, t, { type: 'triangle', f: 587.33, dur: 0.14, gain: 0.11 }), tone(o, t, { type: 'triangle', f: 440, at: 0.14, dur: 0.14, gain: 0.11 }), tone(o, t, { type: 'triangle', f: 293.66, at: 0.28, dur: 0.4, gain: 0.12 })),

  // The team. Contact is a hit and a burst of fire; a man down is a flatline, alone at the top.
  'team.contact': (o, t) => Math.max(tone(o, t, { f: 120, f2: 36, dur: 0.7, gain: 0.275 }), noise(o, t, { dur: 0.3, gain: 0.165, type: 'lowpass', f: 1400, f2: 200 }), ...[0.32, 0.4, 0.48, 0.6, 0.68].map((at) => noise(o, t, { at, dur: 0.04, gain: 0.121, type: 'highpass', f: 1800 }))),
  'team.clear': (o, t) => Math.max(tone(o, t, { type: 'triangle', f: 220, dur: 0.5, gain: 0.12 }), tone(o, t, { type: 'triangle', f: 293.66, at: 0.05, dur: 0.7, gain: 0.12 })),
  'team.hit': (o, t) => Math.max(tone(o, t, { f: 140, f2: 60, dur: 0.14, gain: 0.262 }), tone(o, t, { f: 988, f2: 740, at: 0.1, dur: 0.22, gain: 0.09 })),
  'team.down': (o, t) => Math.max(tone(o, t, { f: 180, f2: 40, dur: 0.5, gain: 0.3 }), tone(o, t, { f: 880, at: 0.1, dur: 1.5, gain: 0.12, attack: 0.02 })),
  'team.heal': (o, t) => Math.max(tone(o, t, { f: 523.25, dur: 0.1, gain: 0.08 }), tone(o, t, { f: 659.25, at: 0.1, dur: 0.2, gain: 0.08 })),
  'support.arrive': (o, t) => Math.max(...Array.from({ length: 6 }, (_, i) => noise(o, t, { at: i * 0.1, dur: 0.08, gain: 0.07, type: 'lowpass', f: 300 })), tone(o, t, { type: 'triangle', f: 659.25, at: 0.6, dur: 0.3, gain: 0.09 })),

  // The intercept: a sweep in, a clean lock or a dead line out.
  'intercept.start': (o, t) => Math.max(noise(o, t, { dur: 0.5, gain: 0.3, f: 500, f2: 3200, q: 6 }), squelch(o, t, 0.5)),
  'intercept.won': (o, t) => Math.max(...[659.25, 880, 1318.5].map((f, i) => tone(o, t, { type: 'triangle', f, at: i * 0.09, dur: 0.25, gain: 0.1 }))),
  'intercept.lost': (o, t) => Math.max(tone(o, t, { type: 'sawtooth', f: 150, f2: 90, dur: 0.35, gain: 0.14, lp: 700 }), noise(o, t, { dur: 0.35, gain: 0.08, f: 1900, q: 1 })),

  // The mission: a low swell for a phase, a bright climb for the black box, a clock for the deadline.
  'mission.phase': (o, t) => Math.max(...[146.83, 220, 293.66].map((f) => tone(o, t, { type: 'sawtooth', f, dur: 1.1, gain: 0.07, attack: 0.25, lp: 1200 }))),
  'mission.blackbox': (o, t) => Math.max(...[293.66, 440, 587.33, 880].map((f, i) => tone(o, t, { type: 'triangle', f, at: i * 0.1, dur: 0.45, gain: 0.12 }))),
  'deadline.low': (o, t) => Math.max(...[0, 0.5, 1, 1.5].map((at) => Math.max(tone(o, t, { f: 1800, at, dur: 0.03, gain: 0.14 }), tone(o, t, { f: 1200, at: at + 0.25, dur: 0.03, gain: 0.09 })))),
  'deadline.final': (o, t) => Math.max(...Array.from({ length: 8 }, (_, i) => tone(o, t, { type: 'square', f: 1800, at: i * 0.25, dur: 0.05, gain: 0.1, lp: 3500 }))),
  'mission.win': (o, t) => Math.max(...[146.83, 220, 293.66, 369.99, 440, 587.33].map((f, i) => tone(o, t, { type: 'triangle', f, at: i * 0.12, dur: 2.2 - i * 0.12, gain: 0.11, attack: 0.02 }))),
  'mission.lose': (o, t) => Math.max(tone(o, t, { type: 'sawtooth', f: 146.83, f2: 69.3, dur: 2.4, gain: 0.14, attack: 0.05, lp: 500 }), tone(o, t, { type: 'sawtooth', f: 155.56, f2: 73.42, dur: 2.4, gain: 0.1, attack: 0.05, lp: 500 })),
};

// How loud a cue sits: what matters more is louder.
export const cueGain = (id: CueId) => 0.55 + CUES[id].priority * 0.05;

// Draw a cue into `dest` at `t`; returns how long it lasts, in seconds.
export const drawCue = (o: Out, id: CueId, t: number) => RECIPES[id](o, t);

// Voices (ILI-2389): only so many sounds at once. When they're all taken, the least important
// one sounding gives way to a cue that matters at least as much; a lesser cue is skipped.
export type Voice = { priority: number; end: number };
export const MAX_VOICES = 12;
export function admit(voices: Voice[], priority: number, max = MAX_VOICES): { play: boolean; drop: number | null } {
  if (voices.length < max) return { play: true, drop: null };
  let low = 0;
  for (let i = 1; i < voices.length; i++) if (voices[i].priority < voices[low].priority || (voices[i].priority === voices[low].priority && voices[i].end < voices[low].end)) low = i;
  return voices[low].priority <= priority ? { play: true, drop: low } : { play: false, drop: null };
}
