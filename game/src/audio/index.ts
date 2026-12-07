import { game } from '../sim/store';
import type { GameState } from '../sim/state';
import { CUES, cuesFor, type CueId } from './cues';
import { musicLevel, type Level } from './level';
import { createMusic, type Music } from './music';
import { admit, cueGain, drawCue, type Voice } from './synth';

// The game's sound (ILI-2389): one audio context, a master, and a bus each for effects, the radio
// and the music. It listens to the game (cues.ts names what happened between two states) and to
// the HUD's own buttons; nothing in the sim knows it exists.
// The music sits under everything: a sound effect has to be heard through a fight.
const BUS = { effects: 2, radio: 2, music: 0.32 };
const DROP_HOLD_MS = 4000; // the music follows the game up at once, and down only once it's stayed down
const SAME_CUE_MS = 80; // a cue already sounding isn't stacked on itself
const LOOKAHEAD = 0.3; // seconds of music scheduled ahead of the clock

export function createMixer(ctx: BaseAudioContext) {
  const master = ctx.createGain();
  const limit = ctx.createDynamicsCompressor(); // keeps a crowded moment from clipping
  limit.threshold.value = -10;
  limit.ratio.value = 8;
  const trim = ctx.createGain(); // headroom after the compressor, which lets fast peaks through
  trim.gain.value = 0.75;
  master.connect(limit).connect(trim).connect(ctx.destination);
  const bus = (v: number) => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(master);
    return g;
  };
  return { ctx, master, effects: bus(BUS.effects), radio: bus(BUS.radio), music: bus(BUS.music) };
}
export type Mixer = ReturnType<typeof createMixer>;

// Draw a cue on its bus at `t`; returns its voice.
export function playCue(m: Mixer, id: CueId, t = m.ctx.currentTime) {
  const g = m.ctx.createGain();
  g.gain.value = cueGain(id);
  g.connect(m[CUES[id].bus]);
  const dur = drawCue({ ctx: m.ctx, dest: g }, id, t);
  return { gain: g, priority: CUES[id].priority, end: t + dur };
}

type Live = Voice & { gain: GainNode };

export function startAudio() {
  let ctx: AudioContext | null = null;
  let mixer: Mixer | null = null;
  let music: Music | null = null;
  let voices: Live[] = [];
  let last: GameState = game.get();
  let wantLower: { level: Level; since: number } | null = null;
  const lastPlayed = new Map<CueId, number>();
  const played: CueId[] = []; // for tests (?debug)

  const volume = (s: GameState) => (s.settings.sound ? s.settings.volume : 0);

  // Browsers only let sound start from a tap, click or key press (ILI-2389): the first one opens it.
  const unlock = () => {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      mixer = createMixer(ctx);
      mixer.master.gain.value = volume(game.get());
    }
    if (game.get().phase === 'running' || game.get().phase === 'ended') void ctx.resume();
  };
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(ev, unlock, { capture: true, passive: true });

  function play(id: CueId) {
    played.push(id);
    if (played.length > 200) played.shift();
    if (!ctx || !mixer || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now * 1000 - (lastPlayed.get(id) ?? -1e9) < SAME_CUE_MS) return;
    voices = voices.filter((v) => v.end > now);
    const { play: ok, drop } = admit(voices, CUES[id].priority);
    if (!ok) return;
    if (drop !== null) {
      const [v] = voices.splice(drop, 1);
      v.gain.gain.setTargetAtTime(0, now, 0.01);
    }
    lastPlayed.set(id, now * 1000);
    voices.push(playCue(mixer, id, now));
  }

  // The HUD's own controls answer a touch (ILI-2392). A dimmed console slot answers duller.
  document.addEventListener(
    'click',
    (e) => {
      const b = (e.target as Element | null)?.closest?.('button, [role="button"], input[type="range"]');
      if (b) play(b.matches('[data-tone="off"]') ? 'ui.deny' : 'ui.tap');
    },
    true,
  );

  // Once a frame: what changed in the game, the music's level, the volume, and whether sound runs.
  const frame = () => {
    requestAnimationFrame(frame);
    const s = game.get();
    if (s !== last) {
      const restarted = s.elapsedMs < last.elapsedMs;
      for (const id of cuesFor(last, s)) play(id);
      if (restarted && music) {
        music.stop();
        music = null;
      }
      last = s;
    }
    if (!ctx || !mixer) return;
    mixer.master.gain.setTargetAtTime(volume(s), ctx.currentTime, 0.03);
    // Paused, exited or in the background: silent, and nothing queues up to replay on the way back.
    const live = (s.phase === 'running' || s.phase === 'ended') && !document.hidden;
    if (!live && ctx.state === 'running') void ctx.suspend();
    if (live && ctx.state === 'suspended' && navigator.userActivation?.hasBeenActive !== false) void ctx.resume();
    if (ctx.state !== 'running') return;
    if (s.phase === 'running') {
      if (!music) {
        music = createMusic(ctx, mixer.music);
        wantLower = null;
      }
      const want = musicLevel(s);
      const order: Level[] = ['idle', 'active', 'combat'];
      if (order.indexOf(want) >= order.indexOf(music.level)) {
        wantLower = null;
        music.setLevel(want);
      } else if (wantLower?.level !== want) wantLower = { level: want, since: performance.now() };
      else if (performance.now() - wantLower.since > DROP_HOLD_MS) {
        music.setLevel(want);
        wantLower = null;
      }
      music.advance(ctx.currentTime + LOOKAHEAD);
    } else music?.stop();
  };
  requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => document.hidden && ctx?.state === 'running' && void ctx.suspend());

  return {
    state: () => ctx?.state ?? 'locked',
    level: () => music?.level ?? null,
    played: () => [...played],
    voices: () => voices.length,
  };
}
