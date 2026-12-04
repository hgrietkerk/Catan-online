import type { DevCardType, Phase, Resource, Terrain } from '@catan-online/engine';

// Gedeeld met de server (die er de spelsituatie voor pratende bots mee beschrijft).
export { DEV_CARD_LABEL, describeEvent, formatResources, RESOURCE_LABEL } from '@catan-online/protocol';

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
