import type { GameState } from '@catan-online/engine';
import { BUILD_ROUND_SECONDS, type TimerKind } from '@catan-online/protocol';

/** Bedenktijd per speler in de bouwronde (als er een beurttijd is). */
export const BUILD_PHASE_SECONDS = BUILD_ROUND_SECONDS;

/**
 * Beurtklok per beurt, als een schaakklok: de ingestelde tijd geldt voor je hele beurt
 * (dobbelen, rover, ruilen, bouwen, beëindigen) en loopt alleen als jij zelf aan zet bent.
 *
 * Wacht het spel op anderen, dan staat de beurtklok stil en krijgen zij een eigen termijn:
 * - `discard`: afleggen bij een 7 (dezelfde tijd als een beurt);
 * - `trade`: antwoorden op een ruilvoorstel. Hooguit één beurttijd per beurt in totaal,
 *   zodat niemand het spel kan ophouden met steeds nieuwe voorstellen;
 * - `build`: de bouwronde bij 5–6 spelers (kort, per bouwer).
 */
export interface TurnClock {
  /** De beurt waar deze klok bij hoort (`beurt|opbouwstap|speler`). */
  turnKey: string;
  /** Wat er nu loopt: de beurt zelf, of een wachtstap voor anderen. */
  kind: TimerKind;
  /** Sleutel van de wachtstap (bijv. `ruil|3`); leeg als de beurtklok loopt. */
  waitKey: string;
  /** Einde van wat er nu loopt (ms sinds 1970). */
  deadline: number;
  /** Lengte van deze termijn (ms), voor de voortgangsbalk. */
  span: number;
  /** Begin van de huidige wachtstap. */
  since: number;
  /** Resterende beurttijd (ms) terwijl de beurtklok stilstaat. */
  left: number;
  /** Wachttijd voor ruilvoorstellen die deze beurt nog over is (ms). */
  tradeLeft: number;
}

/** Eén beurt: in de opbouwronde per dorp-en-weg, daarna per beurt van een speler. */
export function turnKeyOf(game: GameState): string {
  return `${game.turn}|${game.setupIndex}|${game.currentPlayer}`;
}

/** Wacht het spel nu op anderen dan de speler aan de beurt? */
export function waitOf(game: GameState, tradeLeft: number): { kind: Exclude<TimerKind, 'turn'>; key: string } | null {
  if (game.phase === 'specialBuild') return { kind: 'build', key: `bouw|${game.buildQueue?.[0] ?? ''}` };
  if (game.phase === 'discard') return { kind: 'discard', key: 'afleggen' };
  const offer = game.tradeOffer;
  if (game.phase === 'main' && offer && tradeLeft > 0) {
    // Pas als niemand nog heeft geantwoord met "ja" of een tegenbod: dan kan de aanbieder zelf verder.
    const answered = offer.responses.some((r) => r === 'accepted' || r === 'countered');
    if (!answered && offer.responses.some((r) => r === 'pending')) return { kind: 'trade', key: `ruil|${offer.id}` };
  }
  return null;
}

/**
 * De klok na een wijziging in het spel: een nieuwe beurt begint met de volle tijd, een
 * wachtstap zet de beurtklok stil en een afgelopen wachtstap laat hem verder lopen.
 * `null` zonder tijdslimiet of na afloop.
 */
export function advanceClock(prev: TurnClock | null, game: GameState, turnSeconds: number | null, now: number): TurnClock | null {
  if (!turnSeconds || game.phase === 'gameOver') return null;
  const total = turnSeconds * 1000;
  const turnKey = turnKeyOf(game);
  let c: TurnClock =
    prev && prev.turnKey === turnKey
      ? { ...prev }
      : { turnKey, kind: 'turn', waitKey: '', deadline: now + total, span: total, since: now, left: total, tradeLeft: total };

  const wait = waitOf(game, c.tradeLeft);
  const waitKey = wait?.key ?? '';
  if (c.kind === 'turn' && wait) {
    c.left = Math.max(0, c.deadline - now); // beurtklok stilzetten
  } else if (c.kind === 'trade' && c.waitKey !== waitKey) {
    c.tradeLeft = Math.max(0, c.tradeLeft - (now - c.since));
  }

  if (wait) {
    if (c.kind === 'turn' || c.waitKey !== waitKey) {
      const span = wait.kind === 'build' ? Math.min(total, BUILD_PHASE_SECONDS * 1000) : wait.kind === 'trade' ? c.tradeLeft : total;
      c = { ...c, kind: wait.kind, waitKey, since: now, deadline: now + span, span };
    }
  } else if (c.kind !== 'turn') {
    c = { ...c, kind: 'turn', waitKey: '', since: now, deadline: now + c.left, span: total };
  }
  return c;
}

/** Het spel heeft stilgestaan (niemand online): alles schuift op, er gaat geen tijd verloren. */
export function shiftClock(clock: TurnClock, ms: number): TurnClock {
  return { ...clock, deadline: clock.deadline + ms, since: clock.since + ms };
}
