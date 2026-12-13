import { isTradeRequest, type Action, type PlayerId, type PlayerView } from '@catan-online/engine';
import { actingPlayer, formatResources } from './labels';

export type BuildMode = 'road' | 'settlement' | 'city' | null;

const MODE_NOUN = { road: 'weg', settlement: 'dorp', city: 'stad' } as const;

/** Wat de beurtbalk en de hoofdknop in het dock laten zien. */
export interface TurnStatus {
  /** Wiens kleur de beurtbalk krijgt. */
  actor: PlayerId;
  /** Moet de speler achter dit scherm nu iets doen? */
  mine: boolean;
  /** "Jij bent aan zet", "Bo is aan zet", "Jij moet afleggen"… */
  title: string;
  /** Wat er nu gebeurt of moet gebeuren. */
  detail: string;
  /** De hoofdknop in het dock; zonder hoofdknop staat er `waiting`. */
  /** `short` past in de beurtbalk op een telefoon. */
  primary: { label: string; short: string; action: Action } | null;
  /** Grijze tekst op de plek van de hoofdknop. */
  waiting: string;
}

const has = (legal: Action[], type: Action['type']) => legal.some((a) => a.type === type);

/**
 * Eén plek voor de tekst in de beurtbalk en de hoofdknop in het dock, afgeleid
 * van de fase, wie er aan zet is en de bouwmodus.
 */
export function turnStatus(view: PlayerView, me: PlayerId | null, legal: Action[], mode: BuildMode, names: string[]): TurnStatus {
  const name = (p: PlayerId) => names[p] ?? `Speler ${p + 1}`;
  const current = view.currentPlayer;
  const actor = actingPlayer(view);

  if (view.phase === 'gameOver') {
    const winner = view.winner ?? current;
    return {
      actor: winner,
      mine: false,
      title: winner === me ? 'Jij wint!' : `${name(winner)} wint!`,
      detail: 'Het spel is voorbij',
      primary: null,
      waiting: 'Spel voorbij',
    };
  }

  // Afleggen bij een 7: wie te veel kaarten heeft, is (ook buiten de beurt) aan zet.
  if (view.phase === 'discard') {
    const waiting = view.pendingDiscards.flatMap((n, p) => (n > 0 ? [p] : []));
    const need = me !== null ? (view.pendingDiscards[me] ?? 0) : 0;
    if (need > 0) {
      return {
        actor: me!,
        mine: true,
        title: 'Jij moet afleggen',
        detail: `Er is een 7 gegooid: leg ${need} ${need === 1 ? 'kaart' : 'kaarten'} af`,
        primary: null,
        waiting: 'Kies welke kaarten je aflegt',
      };
    }
    const who = waiting.map(name).join(', ');
    return {
      actor: waiting[0] ?? current,
      mine: false,
      title: 'Er is een 7 gegooid',
      detail: `Wachten tot ${who} ${waiting.length === 1 ? 'heeft' : 'hebben'} afgelegd…`,
      primary: null,
      waiting: `Wachten op ${who}…`,
    };
  }

  // Bouwronde (5–6 spelers): de bouwer is aan zet.
  if (view.phase === 'specialBuild') {
    if (actor === me) {
      return {
        actor,
        mine: true,
        title: 'Jij mag bouwen',
        detail: mode ? `Kies een plek voor je ${MODE_NOUN[mode]}` : `Bouwronde na de beurt van ${name(current)}`,
        primary: { label: 'Klaar met bouwen', short: 'Klaar', action: { type: 'endTurn' } },
        waiting: '',
      };
    }
    return {
      actor,
      mine: false,
      title: `${name(actor)} mag bouwen`,
      detail: `Bouwronde na de beurt van ${name(current)}`,
      primary: null,
      waiting: `Wachten op ${name(actor)}…`,
    };
  }

  if (current === me) {
    const status = (detail: string, primary: TurnStatus['primary'] = null): TurnStatus => ({
      actor: current,
      mine: true,
      title: 'Jij bent aan zet',
      detail,
      primary,
      waiting: detail,
    });
    switch (view.phase) {
      case 'setupSettlement':
        return status('Kies een plek voor je dorp');
      case 'setupRoad':
        return status('Kies een plek voor je weg');
      case 'roll':
        return status(
          'Gooi de dobbelstenen',
          has(legal, 'rollDice') ? { label: 'Gooi de dobbelstenen', short: 'Gooi', action: { type: 'rollDice' } } : null,
        );
      case 'moveRobber':
        return status('Zet de rover op een ander land');
      case 'steal':
        return status('Kies van wie je steelt');
      case 'roadBuilding': {
        const n = view.roadBuildingRemaining;
        return status(`Leg nog ${n} gratis ${n === 1 ? 'weg' : 'wegen'}`);
      }
      case 'main': {
        const offer = view.tradeOffer;
        const detail = mode
          ? `Kies een plek voor je ${MODE_NOUN[mode]}`
          : offer && offer.from === me && offer.responses.some((r) => r === 'pending')
            ? isTradeRequest(offer)
              ? 'Wacht op wat de anderen ervoor willen'
              : 'Wacht op antwoord op je ruilvoorstel'
            : 'Bouw, ruil of beëindig je beurt';
        return status(detail, has(legal, 'endTurn') ? { label: 'Beurt beëindigen', short: 'Klaar', action: { type: 'endTurn' } } : null);
      }
    }
  }

  const doing: Partial<Record<PlayerView['phase'], string>> = {
    setupSettlement: 'zet een dorp neer…',
    setupRoad: 'legt een weg…',
    roll: 'gooit de dobbelstenen…',
    moveRobber: 'verplaatst de rover…',
    steal: 'kiest van wie er gestolen wordt…',
    roadBuilding: 'legt gratis wegen…',
    main: 'is aan het bouwen en ruilen…',
  };
  const offer = view.tradeOffer;
  const askedMe = me !== null && offer && offer.from === current && offer.responses[me] === 'pending';
  return {
    actor: current,
    mine: Boolean(askedMe),
    title: `${name(current)} is aan zet`,
    detail: askedMe ? (isTradeRequest(offer) ? `vraagt ${formatResources(offer.receive)}: wat wil je ervoor?` : 'doet jou een ruilvoorstel') : (doing[view.phase] ?? ''),
    primary: null,
    waiting: `Wachten op ${name(current)}…`,
  };
}
