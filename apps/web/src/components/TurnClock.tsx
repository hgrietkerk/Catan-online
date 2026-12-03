import { ASYNC_TURN_SECONDS, type TimerKind } from '@catan-online/protocol';
import type { PlayerId } from '@catan-online/engine';
import { useEffect, useState } from 'react';
import type { LocalTimer } from '../online/client';
import { PlayerDot } from './Panels';

interface Props {
  timer: LocalTimer;
  names: string[];
  me: PlayerId | null;
  /** Ingestelde tijd per beurt in seconden. */
  total: number;
}

/** Wat jij nu moet doen, naast de klok. */
const MINE_LABEL: Record<TimerKind, string> = {
  turn: 'jij bent aan zet',
  discard: 'jij moet afleggen',
  trade: 'jouw antwoord',
  build: 'jij mag bouwen',
};

/** Wat er gebeurt als jouw tijd op is. */
export function expiryHint(kind: TimerKind = 'turn'): string {
  switch (kind) {
    case 'discard':
      return 'Is de tijd op, dan legt een bot kaarten voor je af.';
    case 'trade':
      return 'Is de tijd op, dan geldt je antwoord als nee.';
    case 'build':
      return 'Is de tijd op, dan ben je klaar met bouwen.';
    default:
      return 'Is je tijd op, dan maakt een bot je beurt af (bouwen doet hij niet).';
  }
}

/** Bij afleggen of een ruilvoorstel: de beurtklok van wie aan de beurt is staat stil. */
export function pausedText(timer: LocalTimer, names: string[], me: PlayerId | null): string | null {
  if (!timer.paused) return null;
  const { player, left } = timer.paused;
  const whose = player === me ? 'Jouw beurtklok' : `De beurtklok van ${names[player] ?? 'de speler aan de beurt'}`;
  const until =
    timer.kind === 'discard'
      ? 'tot iedereen heeft afgelegd'
      : player === me
        ? 'tot er op je ruilvoorstel is geantwoord'
        : 'tot er op het ruilvoorstel is geantwoord';
  return `⏸ ${whose} staat stil (nog ${formatLeft(Math.ceil(left / 1000))}) ${until}.`;
}

/** Aftelklok voor de spelers die nu aan zet zijn. */
/** "1:45" bij minuten, "23 u 59 m" bij uren (op je gemak). */
export function formatLeft(seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h} u ${String(m).padStart(2, '0')} m`;
  }
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** "14:32" vandaag, anders "do 14:32". */
function formatUntil(deadline: number): string {
  const d = new Date(deadline);
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('nl-NL', { weekday: 'short' })} ${time}`;
}

export function TurnClock({ timer, names, me, total }: Props) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Lengte van deze termijn: de beurt, of de eigen termijn van afleggen, ruilen of bouwen.
  const span = timer.span ?? total * 1000;
  // Begrensd op die lengte: `now` kan tot 250 ms achterlopen op een net ontvangen deadline.
  const remaining = Math.min(span, timer.deadline - now);
  const left = Math.max(0, Math.ceil(remaining / 1000));
  const mine = me !== null && timer.waitingFor.includes(me);
  const urgent = left <= 15;
  const fraction = Math.min(1, Math.max(0, remaining / span));
  const others = timer.waitingFor.filter((p) => p !== me);
  const paused = pausedText(timer, names, me);

  return (
    <div className={`turn-clock${urgent ? ' urgent' : ''}${mine ? ' mine' : ''}`} role="timer" aria-live={urgent ? 'polite' : 'off'}>
      <div className="turn-clock-row">
        <span aria-hidden>⏱</span>
        <strong className="turn-clock-time">{formatLeft(left)}</strong>
        {total >= ASYNC_TURN_SECONDS && <span className="small muted">tot {formatUntil(timer.deadline)}</span>}
        <span className="small">
          {mine ? MINE_LABEL[timer.kind ?? 'turn'] : ''}
          {mine && others.length > 0 ? ' · ' : ''}
          {others.map((p, i) => (
            <span key={p}>
              {i > 0 && ', '}
              <PlayerDot player={p} /> {names[p]}
            </span>
          ))}
        </span>
      </div>
      <div className="turn-clock-bar" aria-hidden>
        <div style={{ width: `${fraction * 100}%` }} />
      </div>
      {paused && <p className="small muted turn-clock-paused">{paused}</p>}
      {mine && urgent && <p className="small muted">{expiryHint(timer.kind)}</p>}
    </div>
  );
}
