import type { GameState } from '../sim/state';
import { alertSquares } from '../sim/strike';
import { promptQueue, trafficPrompts } from '../sim/prompts';
import { sniperActive } from '../sim/sniper';

// The music's level (ILI-2397): one track in three layers, and the game says which are up.
//   idle    nothing asks for HQ: the pad over the tactical beat.
//   active  something is going on: an alert, a question from ALPHA, radio traffic, ORION-3 at
//           work, a mini game, the exfil.
//   combat  ALPHA in a fight, or a strike under way.
export type Level = 'idle' | 'active' | 'combat';
export const LEVELS: Level[] = ['idle', 'active', 'combat'];

export function musicLevel(s: GameState): Level {
  if (s.phase === 'ended' || s.phase === 'exited') return 'idle';
  const striking = (!!s.drone && s.drone.doneMs === null) || (!!s.heli && s.heli.doneMs === null) || sniperActive(s);
  if (s.team.fight || striking) return 'combat';
  const busy =
    alertSquares(s).length > 0 ||
    promptQueue(s).length > 0 ||
    trafficPrompts(s).length > 0 ||
    s.satellite.state !== 'idle' ||
    s.minigame?.status === 'active' ||
    !!s.listen ||
    !!s.exfil ||
    s.mission.phase === 'exfil';
  return busy ? 'active' : 'idle';
}
