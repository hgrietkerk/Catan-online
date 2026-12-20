/**
 * Nederlandse namen en logboekteksten, gedeeld door de web-app (logboek, schermen) en de server
 * (wat een pratende bot over het spel weet).
 */
import { RESOURCES, type DevCardType, type GameEvent, type Resource, type ResourceCount } from '@catan-online/engine';
import type { BotLevelSetting } from './index.js';

/** Niveau van de bots, zoals in de wachtkamer en op de ranglijst. */
export const BOT_LEVEL_LABEL: Record<BotLevelSetting, string> = {
  easy: 'Makkelijk',
  normal: 'Normaal',
  hard: 'Moeilijk',
  ultra: 'Ultra',
};

export const RESOURCE_LABEL: Record<Resource, string> = {
  wood: 'hout',
  brick: 'baksteen',
  wool: 'wol',
  grain: 'graan',
  ore: 'erts',
};

export const DEV_CARD_LABEL: Record<DevCardType, string> = {
  knight: 'Ridder',
  victoryPoint: 'Overwinningspunt',
  roadBuilding: 'Stratenbouw',
  yearOfPlenty: 'Uitvinding',
  monopoly: 'Monopolie',
};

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
      // Zonder iets te geven is het een vraag: de anderen zeggen wat ze ervoor willen.
      return RESOURCES.every((r) => e.offer.give[r] === 0)
        ? `${n(e.offer.from)} vraagt ${formatResources(e.offer.receive)}. Wat wil je ervoor?`
        : `${n(e.offer.from)} biedt ${formatResources(e.offer.give)} voor ${formatResources(e.offer.receive)}.`;
    case 'tradeResponded':
      return `${n(e.player)} ${e.accept ? 'accepteert' : 'weigert'} het aanbod.`;
    case 'tradeCountered':
      return `${n(e.player)} doet een tegenbod: geeft ${formatResources(e.give)} en wil ${formatResources(e.receive)}.`;
    case 'tradeCompleted':
      return `${n(e.from)} en ${n(e.partner)} ruilden ${formatResources(e.give)} tegen ${formatResources(e.receive)}.`;
    case 'counterDeclined':
      return `${n(e.from)} wil het tegenbod van ${n(e.partner)} niet; het voorstel staat nog.`;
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
