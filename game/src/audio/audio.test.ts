import { describe, expect, it } from 'vitest';
import { initialState, type GameState } from '../sim/state';
import { CUES, cuesFor } from './cues';
import { musicLevel } from './level';
import { admit, MAX_VOICES } from './synth';

const base = () => initialState();
const later = (s: GameState, patch: Partial<GameState>): GameState => ({ ...s, elapsedMs: s.elapsedMs + 100, ...patch });
const fight = { contactId: 'c', eventId: 'e', square: 'F4', enemy: 100, full: 100, units: 5, startedMs: 0 };

describe('the music level (ILI-2397)', () => {
  it('is idle when nothing asks for HQ', () => expect(musicLevel(base())).toBe('idle'));
  it('is active while ORION-3 works', () => {
    const s = base();
    expect(musicLevel({ ...s, satellite: { ...s.satellite, state: 'slewing' } })).toBe('active');
  });
  it('is combat while ALPHA is in a fight, over anything else', () => {
    const s = base();
    expect(musicLevel({ ...s, satellite: { ...s.satellite, state: 'slewing' }, team: { ...s.team, fight } })).toBe('combat');
  });
  it('is combat while a strike is under way, and not once it is done', () => {
    const s = base();
    const run = { weapon: 'heli' as const, square: 'E3', launchedMs: 0, arriveMs: 5000, passes: null, kills: null, doneMs: null };
    expect(musicLevel({ ...s, heli: run })).toBe('combat');
    expect(musicLevel({ ...s, elapsedMs: 9100, heli: { ...run, doneMs: 9000 } })).toBe('active'); // its mark is still on the map
    expect(musicLevel({ ...s, elapsedMs: 600_000, heli: { ...run, doneMs: 9000 } })).toBe('idle');
  });
});

describe('the cue map (ILI-2390)', () => {
  it('gives every cue a bus, a priority and something on screen that says the same', () => {
    for (const c of Object.values(CUES)) {
      expect(['effects', 'radio']).toContain(c.bus);
      expect(c.priority).toBeGreaterThan(0);
      expect(c.seen.length).toBeGreaterThan(3);
    }
  });
  it('puts an operator down above everything but the end of the mission', () => {
    const top = Math.max(...Object.entries(CUES).filter(([id]) => !id.startsWith('mission.')).map(([, c]) => c.priority));
    expect(CUES['team.down'].priority).toBe(top);
    expect(CUES['ui.tap'].priority).toBeLessThan(CUES['alert.raise'].priority);
  });
  it('hears nothing when nothing changed, or when the mission restarted', () => {
    const s = base();
    expect(cuesFor(s, later(s, {}))).toEqual([]);
    expect(cuesFor({ ...s, elapsedMs: 5000, map: { ...s.map, selected: 'F4' } }, s)).toEqual([]);
  });
  it('hears a square picked and let go', () => {
    const s = base();
    const picked = later(s, { map: { ...s.map, selected: 'F4' } });
    expect(cuesFor(s, picked)).toEqual(['map.select']);
    expect(cuesFor(picked, later(picked, { map: { ...s.map, selected: null } }))).toEqual(['map.release']);
  });
  it('hears ORION-3 set off and lock on', () => {
    const s = base();
    const moving = later(s, { satellite: { ...s.satellite, state: 'slewing', aim: 'F4' } });
    expect(cuesFor(s, moving)).toContain('orion.slew');
    expect(cuesFor(moving, later(moving, { satellite: { ...moving.satellite, state: 'idle' } }))).toContain('orion.lock');
  });
  it('hears a fight start and end, and an operator hit then down', () => {
    const s = base();
    const inFight = later(s, { team: { ...s.team, fight } });
    expect(cuesFor(s, inFight)).toContain('team.contact');
    expect(cuesFor(inFight, later(inFight, { team: { ...s.team, fight: null } }))).toContain('team.clear');
    const hurt = (h: number) => later(s, { team: { ...s.team, operators: s.team.operators.map((o, i) => (i ? o : { ...o, health: h })) } });
    expect(cuesFor(s, hurt(98))).not.toContain('team.hit'); // a graze inside the same quarter
    expect(cuesFor(s, hurt(70))).toContain('team.hit');
    expect(cuesFor(hurt(20), { ...hurt(0), elapsedMs: 9000 })).toEqual(['team.down']);
  });
  it('hears a strike ordered, then its hits as they land', () => {
    const s = base();
    const run = { weapon: 'heli' as const, square: 'E3', launchedMs: 100, arriveMs: 5000, passes: null, kills: null, doneMs: null };
    const ordered = later(s, { heli: run });
    expect(cuesFor(s, ordered)).toEqual(expect.arrayContaining(['strike.order', 'strike.heli']));
    const kill = { contactId: 'c', unit: 0, x: 0, y: 0, atMs: 6000, seen: true };
    const over = { ...ordered, elapsedMs: 5900, heli: { ...run, kills: [kill] } };
    expect(cuesFor(over, { ...over, elapsedMs: 6000 })).toContain('strike.hit');
    expect(cuesFor({ ...over, elapsedMs: 6000 }, { ...over, elapsedMs: 6100 })).not.toContain('strike.hit');
  });
  it('hears the deadline at two minutes, one minute and thirty seconds', () => {
    const s = base();
    const at = (ms: number) => ({ ...s, elapsedMs: 600_000 - ms, timer: { ...s.timer, remainingMs: ms } });
    expect(cuesFor(at(120_100), at(120_000))).toContain('deadline.low');
    expect(cuesFor(at(60_100), at(60_000))).toContain('deadline.low');
    expect(cuesFor(at(30_100), at(30_000))).toContain('deadline.final');
    expect(cuesFor(at(90_100), at(90_000))).toEqual([]);
  });
  it('hears the end of the mission and nothing else with it', () => {
    const s = base();
    const ended = later(s, { phase: 'ended', map: { ...s.map, selected: 'F4' } });
    expect(cuesFor(s, ended)).toHaveLength(1);
    expect(cuesFor(s, ended)[0]).toMatch(/^mission\.(win|lose)$/);
  });
});

describe('voices (ILI-2389)', () => {
  const full = (p: number) => Array.from({ length: MAX_VOICES }, (_, i) => ({ priority: p, end: i }));
  it('plays while there is room', () => expect(admit([], 1)).toEqual({ play: true, drop: null }));
  it('drops the least important, oldest sound for one that matters as much', () => {
    const v = full(5);
    v[3].priority = 2;
    expect(admit(v, 9)).toEqual({ play: true, drop: 3 });
    expect(admit(full(5), 5)).toEqual({ play: true, drop: 0 });
  });
  it('skips a lesser cue when every voice matters more', () => expect(admit(full(5), 1)).toEqual({ play: false, drop: null }));
});
