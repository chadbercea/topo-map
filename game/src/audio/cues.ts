import type { GameState } from '../sim/state';
import { alertSquares } from '../sim/strike';
import { promptQueue, trafficPrompts } from '../sim/prompts';
import { wrapUp } from '../sim/wrapup';

// The cue map (ILI-2390): every sound the game makes, by ID. Each is one moment the game's state
// changes, so the sim stays free of audio: cuesFor reads two states and names what happened.
// bus: which volume it sits on. priority: higher wins when voices run out, and is louder in the
// mix. seen: what on screen says the same thing, so no cue is the only signal of anything.
export type Bus = 'effects' | 'radio';
export type Cue = { bus: Bus; priority: number; seen: string };

export const CUES = {
  'ui.tap': { bus: 'effects', priority: 1, seen: 'the control lights' },
  'ui.deny': { bus: 'effects', priority: 1, seen: 'the dimmed control and its reason' },
  'map.select': { bus: 'effects', priority: 2, seen: "the square's outline" },
  'map.release': { bus: 'effects', priority: 1, seen: 'the outline clears' },
  'orion.slew': { bus: 'effects', priority: 3, seen: "ORION-3's reticle moving; SLEWING in its panel" },
  'orion.lock': { bus: 'effects', priority: 4, seen: 'ON STATION in its panel' },
  'orion.imaging': { bus: 'effects', priority: 3, seen: 'COLLECTING in its panel' },
  'orion.clear': { bus: 'effects', priority: 4, seen: "the square's stamp and report" },
  'orion.contact': { bus: 'effects', priority: 6, seen: 'the contact on the map and in the report' },
  'alert.raise': { bus: 'effects', priority: 9, seen: 'the ALERT flag on its square' },
  'alpha.call': { bus: 'radio', priority: 8, seen: "ALPHA's question and its replies" },
  'alpha.imagery': { bus: 'radio', priority: 6, seen: 'the imagery tag on its square' },
  'traffic.up': { bus: 'radio', priority: 6, seen: 'the TRAFFIC flag on its square' },
  'radio.line': { bus: 'radio', priority: 2, seen: 'the line in the comms log' },
  'strike.order': { bus: 'effects', priority: 5, seen: 'the asset in the strike panel' },
  'strike.drone': { bus: 'effects', priority: 5, seen: 'REAPER-1 on the map' },
  'strike.heli': { bus: 'effects', priority: 5, seen: 'HAMMER-2 on the map' },
  'strike.arrive': { bus: 'effects', priority: 6, seen: 'OVER TARGET in ORION-3' },
  'strike.hit': { bus: 'effects', priority: 7, seen: 'the hit on the map' },
  'sniper.shot': { bus: 'effects', priority: 7, seen: 'the round on the map' },
  'sniper.miss': { bus: 'effects', priority: 6, seen: 'the miss on the map' },
  'strike.done': { bus: 'effects', priority: 5, seen: 'the battle damage line' },
  'team.contact': { bus: 'effects', priority: 9, seen: 'ALPHA IN CONTACT on its marker and the ALERT' },
  'team.clear': { bus: 'effects', priority: 6, seen: "ALPHA's status" },
  'team.hit': { bus: 'effects', priority: 8, seen: "the operator's heartbeat" },
  'team.down': { bus: 'effects', priority: 10, seen: 'DOWN on the operator' },
  'team.heal': { bus: 'effects', priority: 3, seen: "the operator's heartbeat" },
  'support.arrive': { bus: 'effects', priority: 4, seen: 'the resupply on the map' },
  'intercept.start': { bus: 'radio', priority: 5, seen: 'the intercept panel' },
  'intercept.won': { bus: 'radio', priority: 6, seen: 'the decode' },
  'intercept.lost': { bus: 'radio', priority: 6, seen: "the intercept's result" },
  'mission.phase': { bus: 'effects', priority: 7, seen: 'PHASE in the mission bar' },
  'mission.blackbox': { bus: 'effects', priority: 8, seen: 'the black box objective' },
  'deadline.low': { bus: 'effects', priority: 8, seen: 'the client deadline' },
  'deadline.final': { bus: 'effects', priority: 9, seen: 'the client deadline' },
  'mission.win': { bus: 'effects', priority: 10, seen: 'the after action report' },
  'mission.lose': { bus: 'effects', priority: 10, seen: 'the after action report' },
} as const satisfies Record<string, Cue>;
export type CueId = keyof typeof CUES;

const DEADLINE_LOW = [120_000, 60_000];
const DEADLINE_FINAL = 30_000;
const BAND = 25; // an operator's health is heard each time it drops a quarter

const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
const fresh = <T extends { id: string }>(was: T[], now: T[]) => {
  const old = ids(was);
  return now.filter((x) => !old.has(x.id));
};

// What happened between two states, as cues. Nothing for a restart (time went back).
export function cuesFor(a: GameState, b: GameState): CueId[] {
  if (b.elapsedMs < a.elapsedMs || a === b) return [];
  const out: CueId[] = [];
  const now = b.elapsedMs;

  if (a.phase !== 'ended' && b.phase === 'ended') {
    const o = wrapUp(b).outcome;
    return [o === 'win' || o === 'casualties' ? 'mission.win' : 'mission.lose'];
  }

  // The map.
  if (b.map.selected !== a.map.selected) out.push(b.map.selected ? 'map.select' : 'map.release');

  // ORION-3.
  const sa = a.satellite;
  const sb = b.satellite;
  if (sb.state === 'slewing' && (sa.state !== 'slewing' || sa.aim !== sb.aim)) out.push('orion.slew');
  if (sa.state === 'slewing' && sb.state !== 'slewing') out.push('orion.lock');
  if (sb.state === 'capturing' && sa.state !== 'capturing') out.push('orion.imaging');
  const contactsWas = a.events.filter((e) => e.kind === 'contact').length;
  const contactsNow = b.events.filter((e) => e.kind === 'contact').length;
  const looked = Object.entries(b.imagery).some(([sq, snap]) => snap.mode !== 'eyes' && a.imagery[sq]?.atMs !== snap.atMs);
  if (contactsNow > contactsWas) out.push('orion.contact');
  else if (looked) out.push('orion.clear');

  // Warnings and the radio.
  const alertsWas = new Set(alertSquares(a));
  if (alertSquares(b).some((sq) => !alertsWas.has(sq))) out.push('alert.raise');
  const asked = fresh(promptQueue(a), promptQueue(b));
  const called = asked.some((p) => p.kind !== 'intel-needed');
  if (called) out.push('alpha.call');
  else if (asked.length) out.push('alpha.imagery');
  if (fresh(trafficPrompts(a), trafficPrompts(b)).length) out.push('traffic.up');
  if (b.comms.messages.length > a.comms.messages.length && !called) out.push('radio.line');

  // Strikes.
  for (const w of ['drone', 'heli'] as const) {
    const ra = a[w];
    const rb = b[w];
    if (!rb) continue;
    if (!ra || ra.launchedMs !== rb.launchedMs) {
      out.push('strike.order', w === 'drone' ? 'strike.drone' : 'strike.heli');
      continue;
    }
    if (a.elapsedMs < rb.arriveMs && now >= rb.arriveMs) out.push('strike.arrive');
    const landed = (t: number) => (rb.kills ?? []).filter((k) => k.atMs <= t).length;
    if (landed(now) > landed(a.elapsedMs)) out.push('strike.hit');
    if (ra.doneMs === null && rb.doneMs !== null) out.push('strike.done');
  }
  if (b.sniper) {
    if (!a.sniper || a.sniper.startedMs !== b.sniper.startedMs) out.push('strike.order');
    else {
      if (b.sniper.fired > a.sniper.fired) out.push(b.sniper.shots[b.sniper.fired - 1]?.hit ? 'sniper.shot' : 'sniper.miss');
      if (!a.sniper.done && b.sniper.done) out.push('strike.done');
    }
  }

  // The team.
  if (!a.team.fight && b.team.fight) out.push('team.contact');
  if (a.team.fight && !b.team.fight) out.push('team.clear');
  const before = new Map(a.team.operators.map((o) => [o.id, o.health]));
  let hit = false;
  let down = false;
  let healed = false;
  for (const o of b.team.operators) {
    const was = before.get(o.id);
    if (was === undefined) continue;
    if (was > 0 && o.health <= 0) down = true;
    else if (Math.ceil(o.health / BAND) < Math.ceil(was / BAND)) hit = true;
    else if (o.health > was + 5) healed = true;
  }
  if (down) out.push('team.down');
  else if (hit) out.push('team.hit');
  if (healed) out.push('team.heal');
  if (b.inbound.length < a.inbound.length) out.push('support.arrive');

  // The intercept.
  const ma = a.minigame?.status;
  const mb = b.minigame?.status;
  if (mb === 'active' && ma !== 'active') out.push('intercept.start');
  if (ma === 'active' && mb === 'won') out.push('intercept.won');
  if (ma === 'active' && mb === 'lost') out.push('intercept.lost');

  // The mission.
  if (b.mission.blackBox && !a.mission.blackBox) out.push('mission.blackbox');
  else if (b.mission.phase !== a.mission.phase) out.push('mission.phase');
  const left = b.timer.remainingMs;
  const leftWas = a.timer.remainingMs;
  if (leftWas > DEADLINE_FINAL && left <= DEADLINE_FINAL) out.push('deadline.final');
  else if (DEADLINE_LOW.some((t) => leftWas > t && left <= t)) out.push('deadline.low');

  return out;
}
