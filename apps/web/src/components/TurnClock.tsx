import { ASYNC_TURN_SECONDS, type TimerKind } from '@catan-online/protocol';
import type { PlayerId } from '@catan-online/engine';
import { useEffect, useState } from 'react';
import type { LocalTimer } from '../online/client';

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
export function formatUntil(deadline: number): string {
  const d = new Date(deadline);
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('nl-NL', { weekday: 'short' })} ${time}`;
}

export interface Countdown {
  /** Hele seconden over. */
  left: number;
  /** Deel van deze termijn dat over is (0–1), voor de balk. */
  fraction: number;
  urgent: boolean;
  /** Moet de speler achter dit scherm nu iets doen voor deze klok? */
  mine: boolean;
}

/** Aftellen naar de deadline van de klok, vier keer per seconde. */
export function countdown(timer: LocalTimer, total: number, me: PlayerId | null, now: number): Countdown {
  // Lengte van deze termijn: de beurt, of de eigen termijn van afleggen, ruilen of bouwen.
  const span = timer.span ?? total * 1000;
  // Begrensd op die lengte: `now` kan tot 250 ms achterlopen op een net ontvangen deadline.
  const remaining = Math.min(span, timer.deadline - now);
  const left = Math.max(0, Math.ceil(remaining / 1000));
  return {
    left,
    fraction: Math.min(1, Math.max(0, remaining / span)),
    urgent: left <= 15,
    mine: me !== null && timer.waitingFor.includes(me),
  };
}

export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

interface Props {
  timer: LocalTimer;
  me: PlayerId | null;
  /** Ingestelde tijd per beurt in seconden. */
  total: number;
}

/** De klok in de beurtbalk: tijd rechts en een balkje onderin. */
export function TurnClock({ timer, me, total }: Props) {
  const now = useNow();
  const c = countdown(timer, total, me, now);
  return (
    <>
      <span className={`tb-clock${c.urgent ? ' urgent' : ''}`} role="timer" aria-live={c.urgent && c.mine ? 'polite' : 'off'}>
        <span className="tb-time">{formatLeft(c.left)}</span>
        {total >= ASYNC_TURN_SECONDS && <span className="tb-until">tot {formatUntil(timer.deadline)}</span>}
      </span>
      <span className="tb-bar" style={{ width: `${c.fraction * 100}%` }} aria-hidden />
    </>
  );
}

/** Onder de beurtbalk: een stilstaande beurtklok, en (als je bijna geen tijd meer hebt) wat er dan gebeurt. */
export function ClockNotes({ timer, me, total, names }: Props & { names: string[] }) {
  const now = useNow(1000);
  const c = countdown(timer, total, me, now);
  const paused = pausedText(timer, names, me);
  if (!paused && !(c.mine && c.urgent)) return null;
  return (
    <p className="clock-notes">
      {paused}
      {paused && c.mine && c.urgent && ' '}
      {c.mine && c.urgent && expiryHint(timer.kind)}
    </p>
  );
}
