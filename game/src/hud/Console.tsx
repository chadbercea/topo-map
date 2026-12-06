import { useEffect, useState, type ReactNode } from 'react';
import { game, useGame } from '../sim/store';
import { lockedOn, satName, satelliteBusy, slewMs } from '../sim/satellite';
import { analyzable, reopened, settled } from '../sim/intel';
import { alertSquares, strikeState } from '../sim/strike';
import { promptQueue, trafficPrompts } from '../sim/prompts';
import { countdown } from '../sim/gameTime';
import { bus, EV, getMapRect } from '../game/events';
import { squareBox } from './overlays';
import { Threat } from './StrikeAlert';
import { TrafficActions } from './PromptLayer';
import { Report } from './SquareCard';
import './console.css';

type Slot = 'orion' | 'analyze' | 'signal' | 'strike' | 'alpha';
// lit: can be used. on: in use or done. run: under way, counting. ask: waiting on HQ. off: not now, and why.
type Tone = 'lit' | 'on' | 'run' | 'ask' | 'off';
type Cell = { id: Slot; label: string; status: string; tone: Tone };

// The console (ILI-2386): the square HQ is working, then the same five slots in the same order
// every time, then the open slot's controls, then the square's intel. The square is the one picked
// on the map, or the one ORION-3 is over when none is. A slot that can't be used stays where it
// is, dimmed, and says why when it's opened.
export function Console() {
  const s = useGame((x) => x);
  const sat = s.satellite;
  const name = satName(s);
  const team = s.team.callsign;
  const square = s.minigame?.status === 'active' ? s.minigame.square : (s.map.selected ?? sat.aim);
  const now = s.elapsedMs;
  const tied = s.minigame?.status === 'active';

  // ORION-3: over this square, on its way, or a move away.
  const locked = lockedOn(s, square);
  const coming = sat.state === 'slewing' && sat.aim === square;
  const away = slewMs(s, square);
  const canMove = !tied && sat.state === 'idle' && !satelliteBusy(s) && away > 0;
  // Analyze and Video, as ORION-3's own buttons had them (OrionPanel).
  const busy = sat.state === 'capturing';
  const ready = locked && !tied;
  const done = !analyzable(s, square);
  const analyzed = settled(s, square);
  const again = reopened(s, square);
  const onVideo = (s.intel.live ?? []).includes(square);
  // Radio traffic on this square.
  const traffic = trafficPrompts(s).find((p) => p.square === square);
  const listening = traffic && s.listen?.eventId === traffic.id;
  // A threat HQ can hit here, or a strike under way.
  const st = strikeState(s, square);
  const threat = alertSquares(s).includes(square) && (st.strikes.length > 0 || st.running);
  // ALPHA's question, whichever square it's about: it's waiting on HQ.
  const call = promptQueue(s).find((p) => p.kind !== 'intel-needed');
  // Or its ask for imagery (the tag on the map): the slot says so, and where.
  const ask = promptQueue(s).find((p) => p.kind === 'intel-needed');

  const cells: Cell[] = [
    { id: 'orion', label: name, status: locked ? 'Locked' : coming ? countdown(sat.arriveMs - now) : canMove ? `Go ${countdown(away)}` : 'Busy', tone: locked ? 'on' : coming ? 'run' : canMove ? 'lit' : 'off' },
    { id: 'analyze', label: 'Analyze', status: busy && locked ? 'Imaging' : !ready ? 'No lock' : done ? (onVideo ? 'Live' : 'Done') : 'Ready', tone: busy && locked ? 'run' : !ready ? 'off' : done ? 'on' : 'lit' },
    { id: 'signal', label: 'Signal', status: tied ? 'Tuning' : listening ? 'Moving' : traffic ? 'Traffic' : 'Quiet', tone: tied || listening ? 'run' : traffic ? 'lit' : 'off' },
    { id: 'strike', label: 'Strike', status: st.running ? 'Inbound' : threat ? (st.strikes.length === 1 ? 'Target' : 'Targets') : 'None', tone: st.running ? 'run' : threat ? 'lit' : 'off' },
    { id: 'alpha', label: team, status: call ? 'Asking' : ask ? 'Imagery' : 'No call', tone: call || ask ? 'ask' : 'off' },
  ];
  // The slot that opens by itself is the next thing to do here: ALPHA waiting, then a strike,
  // then traffic, then the satellite's own steps. HQ's own pick holds until that changes.
  const next: Slot = call ? 'alpha' : threat ? 'strike' : traffic && !tied ? 'signal' : locked ? 'analyze' : 'orion';
  const key = `${square}|${next}`;
  const [picked, setPicked] = useState<{ key: string; slot: Slot } | null>(null);
  const open = picked?.key === key ? picked.slot : next;

  // The square HQ is working stays in the open map, clear of the panels (ILI-2386): if any of it
  // is outside, the camera brings it in. HQ can still pan anywhere afterwards.
  useEffect(() => {
    const check = () => {
      const area = getMapRect();
      const box = squareBox(square);
      if (!area || !box) return;
      const top = Math.max(area.y, area.coverTop ?? area.y);
      const bottom = Math.min(area.y + area.height, area.coverBottom ?? Infinity);
      const right = Math.min(area.x + area.width, area.coverRight ?? Infinity);
      if (box.x < area.x || box.x + box.w > right || box.y < top || box.y + box.h > bottom) bus.emit(EV.panTo, square);
    };
    if (!game.get().map.selected) return; // nothing picked: the camera is ALPHA's
    const t = setTimeout(check, 320); // after a phone's sheet has slid up and the open map has shrunk
    return () => clearTimeout(t);
  }, [square]);

  let body: ReactNode;
  if (open === 'orion')
    body = locked ? (
      <Why>{name} is locked on {square}.</Why>
    ) : coming ? (
      <Why>{name} is slewing to {square} · {countdown(sat.arriveMs - now)}</Why>
    ) : (
      <>
        <button className="cs-go" disabled={!canMove} onClick={() => game.lookAt(square)} data-testid="console-move">
          Move {name} to {square}
          <small>{countdown(away)}</small>
        </button>
        {!canMove && <Why>{tied ? `${name} is tied up by the intercept.` : `${name} is busy over ${sat.aim}.`}</Why>}
      </>
    );
  else if (open === 'analyze')
    body = (
      <>
        <div className="cs-pair">
          <button className="cs-go" disabled={!ready || busy || done} onClick={() => game.scan(square)} data-testid="console-analyze">
            Analyze {square}
            <small>{done ? 'Intel received ✓' : again ? `re-image, send to ${team}` : `image, report, send to ${team}`}</small>
          </button>
          <button className="cs-go" data-quiet disabled={!ready || busy || !analyzed || onVideo} onClick={() => game.capture('video')} data-testid="console-video">
            Video
            <small>{onVideo ? 'live' : !analyzed ? 'after Analyze' : 'live while on station'}</small>
          </button>
        </div>
        {!ready && <Why>Analyze needs {name} locked on {square}. Move it here first.</Why>}
      </>
    );
  else if (open === 'signal')
    body = traffic ? <TrafficActions id={traffic.id} /> : <Why>{tied ? `${name} is listening.` : `No radio traffic on ${square}.`}</Why>;
  else if (open === 'strike') body = threat ? <Threat s={s} square={square} /> : <Why>No target on {square}. Analyze a square to find one.</Why>;
  else
    body = call ? (
      <div className="cs-call" data-testid="console-call">
        <p>
          <b>{call.square}</b> {call.text}
        </p>
        <div className="cs-replies">
          {call.responses.map((r) => (
            <button key={r.id} className="cs-go" data-quiet disabled={r.disabled} onClick={() => game.answerPrompt(call.id, r.id)} data-response={r.id} data-testid="console-reply">
              {r.label}
            </button>
          ))}
        </div>
      </div>
    ) : ask ? (
      <div className="cs-call" data-testid="console-ask">
        <p>
          <b>{ask.square}</b> {ask.text}
        </p>
        {ask.square === square ? (
          <Why>{ask.hint}</Why>
        ) : (
          <button className="cs-go" data-quiet onClick={() => game.selectSquare(ask.square)} data-testid="console-goto">
            Go to {ask.square}
          </button>
        )}
      </div>
    ) : (
      <Why>{team} has no question for HQ.</Why>
    );

  return (
    <section className="console" data-testid="console" data-square={square} aria-label={`Console for ${square}`}>
      <header className="cs-title">
        <b>{square}</b>
        <span>{locked ? `${name} locked on` : coming ? `${name} on its way` : `${name} over ${sat.aim}`}</span>
        {s.map.selected && (
          <button className="cs-close" onClick={() => game.closeSquare()} aria-label={`Let go of ${square}`} data-testid="console-close">
            ×
          </button>
        )}
      </header>
      <nav className="cs-slots" aria-label={`Actions on ${square}`}>
        {cells.map((c) => (
          <button key={c.id} data-tone={c.tone} aria-pressed={open === c.id} onClick={() => setPicked({ key, slot: c.id })} data-testid={`slot-${c.id}`}>
            <b>{c.label}</b>
            <small>{c.status}</small>
          </button>
        ))}
      </nav>
      <div className="cs-detail" data-slot={open} data-testid="console-detail">
        {body}
      </div>
      <div className="cs-intel square-card">
        <Report s={s} square={square} />
      </div>
    </section>
  );
}

const Why = ({ children }: { children: ReactNode }) => (
  <p className="cs-why" data-testid="console-why">
    {children}
  </p>
);
