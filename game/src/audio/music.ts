import { noise, tone, type Out } from './synth';
import type { Level } from './level';

// The track (ILI-2397): a low ambient pad held over a tactical beat, in D minor at 100 BPM. One
// clock and one bar count run all of it; the game's level only moves the layers' volumes, so the
// track never stops, restarts or jumps as the mission changes.
//   pad     always: a low drone through a slow filter, moving chord every four bars.
//   pulse   always: the tactical beat. A soft low hit, a tick, a sonar ping.
//   active  something is going on: a bass line, hats, a rim, a short figure.
//   combat  a fight: kick on every beat, snare, driving bass, stabs, a riser.
export const BPM = 100;
export const STEP = 60 / BPM / 4; // a sixteenth
export const BAR = STEP * 16;

// The pad's chord by four-bar phrase: root, middle, top (Hz). Dm, Bb, Gm, A.
const CHORDS = [
  [73.42, 110.0, 174.61],
  [58.27, 116.54, 174.61],
  [49.0, 116.54, 146.83],
  [55.0, 110.0, 164.81],
];
const SCALE = [293.66, 349.23, 440.0, 523.25, 587.33]; // D minor pentatonic, for the figures
const BASS = [0, 0, 12, 0, 7, 0, 12, 10]; // semitones over the root, an eighth each
const semis = (f: number, n: number) => f * 2 ** (n / 12);

// Where each layer sits at each level.
const MIX: Record<Level, { pulse: number; active: number; combat: number; cut: number }> = {
  idle: { pulse: 1, active: 0, combat: 0, cut: 380 },
  active: { pulse: 1, active: 1, combat: 0, cut: 720 },
  combat: { pulse: 0.6, active: 0.85, combat: 1, cut: 1400 },
};
// How long a move takes: into a fight within a beat, up a level over a bar, down over two.
const RAMP = { combat: STEP * 4, up: BAR, down: BAR * 2 };

export function createMusic(ctx: BaseAudioContext, dest: AudioNode, startAt = ctx.currentTime + 0.1) {
  const bus = ctx.createGain();
  bus.gain.value = 1;
  bus.connect(dest);
  const layer = (v: number) => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(bus);
    return g;
  };
  const pulse = layer(1);
  const active = layer(0);
  const combat = layer(0);

  // The pad: three low voices and a sub through one filter, breathing on a slow LFO.
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.Q.value = 0.8;
  padFilter.frequency.value = MIX.idle.cut;
  const padGain = ctx.createGain();
  padGain.gain.setValueAtTime(0, startAt);
  padGain.gain.linearRampToValueAtTime(0.5, startAt + BAR); // it rises out of silence
  padFilter.connect(padGain).connect(bus);
  const voices = [0, 1, 2].map((i) => {
    const o = ctx.createOscillator();
    o.type = i === 2 ? 'triangle' : 'sawtooth';
    o.detune.value = [-6, 7, 0][i];
    o.frequency.value = CHORDS[0][i];
    const g = ctx.createGain();
    g.gain.value = [0.3, 0.22, 0.2][i];
    o.connect(g).connect(padFilter);
    o.start(startAt);
    return o;
  });
  const sub = ctx.createOscillator();
  sub.frequency.value = CHORDS[0][0];
  const subGain = ctx.createGain();
  subGain.gain.value = 0.35;
  sub.connect(subGain).connect(padGain);
  sub.start(startAt);
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 90;
  lfo.connect(lfoDepth).connect(padFilter.frequency);
  lfo.start(startAt);

  let step = 0; // sixteenths scheduled so far
  let level: Level = 'idle';
  let stopped = false;

  function draw(n: number, t: number) {
    const bar = Math.floor(n / 16);
    const s = n % 16;
    const chord = CHORDS[Math.floor(bar / 4) % CHORDS.length];
    const root = chord[0] * 2;
    if (s === 0 && bar % 4 === 0) {
      voices.forEach((o, i) => o.frequency.setTargetAtTime(chord[i], t, 0.25));
      sub.frequency.setTargetAtTime(chord[0], t, 0.25);
    }
    // The tactical beat.
    const p: Out = { ctx, dest: pulse };
    if (s === 0 || s === 10) tone(p, t, { f: 92, f2: 44, dur: 0.2, gain: 0.5 });
    if (s === 4 || s === 12) noise(p, t, { dur: 0.025, gain: 0.07, type: 'highpass', f: 6000 });
    if (s === 0 && bar % 4 === 2) tone(p, t, { f: 880, dur: 1.4, gain: 0.045, attack: 0.01 });
    // Something is going on.
    const a: Out = { ctx, dest: active };
    if (s % 2 === 0) tone(a, t, { type: 'sawtooth', f: semis(root, BASS[s / 2]), dur: 0.13, gain: 0.2, lp: 520 });
    noise(a, t, { dur: 0.025, gain: s % 4 === 2 ? 0.09 : 0.045, type: 'highpass', f: 8000 });
    if (s === 4 || s === 12) {
      noise(a, t, { dur: 0.04, gain: 0.12, f: 1800, q: 2 });
      tone(a, t, { f: 400, dur: 0.03, gain: 0.1 });
    }
    if (bar % 2 === 1 && [0, 3, 6, 9, 12].includes(s)) tone(a, t, { type: 'triangle', f: SCALE[(bar * 3 + s) % SCALE.length], dur: 0.22, gain: 0.07 });
    // A fight.
    const c: Out = { ctx, dest: combat };
    if (s % 4 === 0 || (s === 14 && bar % 2 === 1)) {
      tone(c, t, { f: 150, f2: 40, dur: 0.22, gain: 0.75 });
      noise(c, t, { dur: 0.01, gain: 0.15, type: 'highpass', f: 3000 });
    }
    if (s === 4 || s === 12) {
      noise(c, t, { dur: 0.14, gain: 0.32, f: 1500, q: 0.8 });
      tone(c, t, { f: 190, f2: 150, dur: 0.08, gain: 0.2 });
    }
    tone(c, t, { type: 'sawtooth', f: s % 2 ? root * 2 : root, dur: 0.1, gain: 0.17, lp: 900 });
    if ([3, 6, 11, 14].includes(s)) for (const f of chord) tone(c, t, { type: 'sawtooth', f: f * 4, dur: 0.12, gain: 0.05, lp: 1800 });
    tone(c, t, { type: 'square', f: SCALE[(s * 2 + bar) % SCALE.length] * (s % 4 === 0 ? 2 : 1), dur: 0.09, gain: 0.035, lp: 2600 });
    if (s === 0 && bar % 4 === 3) noise(c, t, { dur: BAR, gain: 0.12, f: 400, f2: 6000, q: 3, attack: BAR * 0.9 });
  }

  return {
    get level() {
      return level;
    },
    // Schedule every sixteenth that starts before `until` (context time).
    advance(until: number) {
      if (stopped) return;
      for (let t = startAt + step * STEP; t < until; t = startAt + ++step * STEP) draw(step, t);
    },
    // Move to a level at `at`: the layers ease to their places from wherever they are.
    setLevel(next: Level, at = ctx.currentTime) {
      if (next === level || stopped) return;
      const order: Level[] = ['idle', 'active', 'combat'];
      const dur = next === 'combat' ? RAMP.combat : order.indexOf(next) > order.indexOf(level) ? RAMP.up : RAMP.down;
      const m = MIX[next];
      const to = (p: AudioParam, v: number) => {
        p.cancelScheduledValues(at);
        p.setTargetAtTime(v, at, dur / 3);
      };
      to(pulse.gain, m.pulse);
      to(active.gain, m.active);
      to(combat.gain, m.combat);
      to(padFilter.frequency, m.cut);
      level = next;
    },
    // The mission is over: the track fades out and nothing more is scheduled.
    stop(at = ctx.currentTime) {
      if (stopped) return;
      stopped = true;
      bus.gain.cancelScheduledValues(at);
      bus.gain.setTargetAtTime(0, at, 0.5);
      for (const o of [...voices, sub, lfo]) o.stop(at + 4);
    },
  };
}
export type Music = ReturnType<typeof createMusic>;
