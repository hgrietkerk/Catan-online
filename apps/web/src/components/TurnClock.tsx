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

/**
 * Toont de beurtbalk de stilstaande beurtklok van `actor` in plaats van de termijn die nu loopt? Zo is het als
 * de beurtbalk over de speler aan de beurt gaat terwijl die op de anderen wacht (ruilvoorstel, afleggen), en jij
 * zelf niets hoeft te doen. Moet jij antwoorden of afleggen, dan houdt de balk jouw termijn.
 */
export function showsPausedClock(timer: LocalTimer, actor: PlayerId | null | undefined, me: PlayerId | null): boolean {
  if (!timer.paused || actor === null || actor === undefined || timer.paused.player !== actor) return false;
  return !timer.waitingFor.includes(actor) && !(me !== null && timer.waitingFor.includes(me));
}

/**
 * Bij afleggen of een ruilvoorstel: de beurtklok van wie aan de beurt is staat stil. Staat die klok al in de
 * beurtbalk (`clock`), dan zegt de tekst in plaats van de resterende tijd hoe lang de anderen nog hebben.
 */
export function pausedText(
  timer: LocalTimer,
  names: string[],
  me: PlayerId | null,
  clock?: { total: number; now: number },
): string | null {
  if (!timer.paused) return null;
  const { player, left } = timer.paused;
  const whose = player === me ? 'Jouw beurtklok' : `De beurtklok van ${names[player] ?? 'de speler aan de beurt'}`;
  const discard = timer.kind === 'discard';
  const until = discard
    ? 'tot iedereen heeft afgelegd'
    : player === me
      ? 'tot er op je ruilvoorstel is geantwoord'
      : 'tot er op het ruilvoorstel is geantwoord';
  if (!clock) return `⏸ ${whose} staat stil (nog ${formatLeft(Math.ceil(left / 1000))}) ${until}.`;
  // De termijn van de anderen: op je gemak tot een tijdstip, anders hoeveel tijd er nog is.
  const async = clock.total >= ASYNC_TURN_SECONDS;
  const rest = formatLeft(countdown(timer, clock.total, me, clock.now).left);
  const them = discard
    ? async
      ? `Afleggen kan tot ${formatUntil(timer.deadline)}.`
      : `Nog ${rest} om af te leggen.`
    : player === me
      ? async
        ? `De anderen kunnen antwoorden tot ${formatUntil(timer.deadline)}.`
        : `De anderen hebben nog ${rest} om te antwoorden.`
      : async
        ? `Antwoorden kan tot ${formatUntil(timer.deadline)}.`
        : `Nog ${rest} om te antwoorden.`;
  return `⏸ ${whose} staat stil ${until}. ${them}`;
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
  /** Over wie de beurtbalk gaat. */
  actor?: PlayerId | null;
}

/**
 * De klok in de beurtbalk: tijd rechts en een balkje onderin. Wacht de speler aan de beurt op de anderen, dan
 * staat hier diens stilstaande beurtklok (⏸, "staat stil") en niet de termijn van de anderen.
 */
export function TurnClock({ timer, me, total, actor }: Props) {
  const now = useNow();
  if (showsPausedClock(timer, actor, me)) {
    const left = timer.paused!.left;
    const time = formatLeft(Math.ceil(left / 1000));
    return (
      <>
        <span className="tb-clock paused" role="timer" aria-label={`Beurtklok staat stil, nog ${time}`}>
          <span className="tb-time">
            <span aria-hidden>⏸ </span>
            {time}
          </span>
          <span className="tb-until">staat stil</span>
        </span>
        <span className="tb-bar paused" style={{ width: `${Math.min(1, left / (total * 1000)) * 100}%` }} aria-hidden />
      </>
    );
  }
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
export function ClockNotes({ timer, me, total, names, actor }: Props & { names: string[] }) {
  const now = useNow(1000);
  const c = countdown(timer, total, me, now);
  const paused = pausedText(timer, names, me, showsPausedClock(timer, actor, me) ? { total, now } : undefined);
  if (!paused && !(c.mine && c.urgent)) return null;
  return (
    <p className="clock-notes">
      {paused}
      {paused && c.mine && c.urgent && ' '}
      {c.mine && c.urgent && expiryHint(timer.kind)}
    </p>
  );
}
