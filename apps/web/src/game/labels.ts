import type { DevCardType, GameEvent, Phase, Resource, ResourceCount, Terrain } from '@catan-online/engine';
import { RESOURCES } from '@catan-online/engine';

export const RESOURCE_LABEL: Record<Resource, string> = {
  wood: 'hout',
  brick: 'baksteen',
  wool: 'wol',
  grain: 'graan',
  ore: 'erts',
};

export const RESOURCE_ICON: Record<Resource, string> = {
  wood: '🌲',
  brick: '🧱',
  wool: '🐑',
  grain: '🌾',
  ore: '⛰️',
};

export const TERRAIN_LABEL: Record<Terrain, string> = {
  forest: 'Bos',
  hills: 'Heuvels',
  pasture: 'Weiland',
  fields: 'Akker',
  mountains: 'Gebergte',
  desert: 'Woestijn',
};

export const DEV_CARD_LABEL: Record<DevCardType, string> = {
  knight: 'Ridder',
  victoryPoint: 'Overwinningspunt',
  roadBuilding: 'Stratenbouw',
  yearOfPlenty: 'Uitvinding',
  monopoly: 'Monopolie',
};

export const DEV_CARD_HELP: Record<DevCardType, string> = {
  knight: 'Verplaats de rover en steel een kaart.',
  victoryPoint: 'Telt als 1 punt (blijft verborgen tot je wint).',
  roadBuilding: 'Bouw gratis 2 wegen.',
  yearOfPlenty: 'Neem 2 grondstoffen naar keuze uit de bank.',
  monopoly: 'Alle andere spelers geven je al hun kaarten van één soort.',
};

export const PHASE_LABEL: Record<Phase, string> = {
  setupSettlement: 'Opbouw: plaats een dorp',
  setupRoad: 'Opbouw: plaats een weg',
  roll: 'Gooi de dobbelstenen',
  discard: 'Kaarten afleggen',
  moveRobber: 'Verplaats de rover',
  steal: 'Kies van wie je steelt',
  main: 'Handelen en bouwen',
  roadBuilding: 'Stratenbouw: plaats gratis wegen',
  specialBuild: 'Bouwronde',
  gameOver: 'Spel voorbij',
};

/** Rood, blauw, oranje, groenblauw, paars en roze (5–6 spelers). */
/** Wie moet er nu iets doen? In de bouwronde de bouwer, anders de speler aan de beurt. */
export function actingPlayer(view: { phase: Phase; currentPlayer: number; buildQueue?: number[] }): number {
  return view.phase === 'specialBuild' ? (view.buildQueue?.[0] ?? view.currentPlayer) : view.currentPlayer;
}

export const PLAYER_COLORS = ['#d23f3f', '#2f66d0', '#e0861a', '#2a9d8f', '#8e5bd0', '#d8559b'];

/** Tekstkleur op de spelerskleur (donker op oranje, anders wit). */
export const PLAYER_INK = ['#fff', '#fff', '#2a2418', '#fff', '#fff', '#fff'];

/** "2 hout, 1 erts" — of "niets". */
export function formatResources(count: Partial<ResourceCount>): string {
  const parts = RESOURCES.filter((r) => (count[r] ?? 0) > 0).map((r) => `${count[r]} ${RESOURCE_LABEL[r]}`);
  return parts.length > 0 ? parts.join(', ') : 'niets';
}

/** Tekst voor het logboek; `null` als het event niet getoond hoeft te worden. */
export function describeEvent(e: GameEvent, names: string[]): string | null {
  const n = (p: number) => names[p] ?? `Speler ${p + 1}`;
  switch (e.type) {
    case 'settlementPlaced':
      return `${n(e.player)} bouwde een dorp.`;
    case 'roadPlaced':
      return `${n(e.player)} bouwde een weg.`;
    case 'cityBuilt':
      return `${n(e.player)} bouwde een stad.`;
    case 'setupResources':
      return `${n(e.player)} kreeg ${formatResources(e.resources)}.`;
    case 'diceRolled':
      return `${n(e.player)} gooide ${e.dice[0]} + ${e.dice[1]} = ${e.dice[0] + e.dice[1]}.`;
    case 'resourcesProduced': {
      const parts = e.gains.flatMap((g, p) => {
        const text = formatResources(g);
        return text === 'niets' ? [] : [`${n(p)}: ${text}`];
      });
      return parts.length > 0 ? `Opbrengst — ${parts.join('; ')}.` : 'Niemand kreeg grondstoffen.';
    }
    case 'discarded':
      return `${n(e.player)} legde ${formatResources(e.resources)} af.`;
    case 'robberMoved':
      return `${n(e.player)} verplaatste de rover.`;
    case 'stolen':
      return e.resource
        ? `${n(e.thief)} stal 1 ${RESOURCE_LABEL[e.resource]} van ${n(e.victim)}.`
        : `${n(e.thief)} stal een kaart van ${n(e.victim)}.`;
    case 'devCardBought':
      return `${n(e.player)} kocht een ontwikkelingskaart.`;
    case 'devCardPlayed':
      return `${n(e.player)} speelde ${DEV_CARD_LABEL[e.card]}.`;
    case 'monopolyResolved':
      return `${n(e.player)} nam ${e.taken.reduce((a, b) => a + b, 0)} ${RESOURCE_LABEL[e.resource]} van de anderen.`;
    case 'yearOfPlentyResolved':
      return `${n(e.player)} nam ${e.resources.map((r) => RESOURCE_LABEL[r]).join(' en ')} uit de bank.`;
    case 'bankTraded':
      return `${n(e.player)} ruilde ${e.giveCount} ${RESOURCE_LABEL[e.give]} met de bank voor 1 ${RESOURCE_LABEL[e.receive]}.`;
    case 'tradeOffered':
      return `${n(e.offer.from)} biedt ${formatResources(e.offer.give)} voor ${formatResources(e.offer.receive)}.`;
    case 'tradeResponded':
      return `${n(e.player)} ${e.accept ? 'accepteert' : 'weigert'} het aanbod.`;
    case 'tradeCountered':
      return `${n(e.player)} doet een tegenbod: geeft ${formatResources(e.give)} en wil ${formatResources(e.receive)}.`;
    case 'tradeCompleted':
      return `${n(e.from)} en ${n(e.partner)} ruilden ${formatResources(e.give)} tegen ${formatResources(e.receive)}.`;
    case 'tradeCancelled':
      return null;
    case 'longestRoadChanged':
      return e.player === null
        ? 'Niemand heeft nu de langste handelsroute.'
        : `${n(e.player)} heeft de langste handelsroute (${e.length}).`;
    case 'largestArmyChanged':
      return `${n(e.player!)} heeft de grootste riddermacht (${e.knights} ridders).`;
    case 'buildPhase':
      return `Bouwronde: ${e.builders.map(n).join(', ')} ${e.builders.length === 1 ? 'mag' : 'mogen'} nog bouwen.`;
    case 'turnEnded':
      return `— ${n(e.next)} is aan de beurt.`;
    case 'gameWon':
      return `🏆 ${n(e.player)} wint met ${e.points} punten!`;
  }
}
