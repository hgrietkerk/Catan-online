import { addResources, COSTS, emptyResources, hasResources, subtractResources, totalResources } from '../resources.js';
import { isTradeRequest, legalSettlementVertices } from '../rules.js';
import { RESOURCES, type GameState, type PlayerId, type ResourceCount, type TradeTerms } from '../types.js';

/** Wat een ruil kan opleveren: een dorp of een stad. */
export type TradeGain = 'settlement' | 'city';

/** Wat speler `p` met deze hand kan bouwen: een dorp (vrije plek aan een eigen weg, stuk in voorraad) en/of een stad. */
function buildable(s: GameState, p: PlayerId, hand: ResourceCount): Set<TradeGain> {
  const me = s.players[p]!;
  const can = new Set<TradeGain>();
  if (me.pieces.settlements > 0 && hasResources(hand, COSTS.settlement) && legalSettlementVertices(s, p, false).length > 0) {
    can.add('settlement');
  }
  if (me.pieces.cities > 0 && hasResources(hand, COSTS.city) && s.vertices.some((b) => b?.owner === p && b.kind === 'settlement')) {
    can.add('city');
  }
  return can;
}

/**
 * Levert deze ruil speler `p` een dorp of stad op die hij nu nog niet kan bouwen? `gets` krijgt p, `gives`
 * geeft p. Niet als p er iets voor inlevert wat hij al kon bouwen (een stad ruilen voor een dorp).
 */
export function tradeGain(s: GameState, p: PlayerId, gets: ResourceCount, gives: ResourceCount): TradeGain | null {
  const hand = s.players[p]!.hand;
  if (!hasResources(hand, gives)) return null;
  const after = { ...hand };
  subtractResources(after, gives);
  addResources(after, gets);
  const before = buildable(s, p, hand);
  const now = buildable(s, p, after);
  if ([...before].some((b) => !now.has(b))) return null;
  if (now.has('city') && !before.has('city')) return 'city';
  if (now.has('settlement') && !before.has('settlement')) return 'settlement';
  return null;
}

/**
 * "Bot voor mij" bij ruilen: het antwoord op het open ruilvoorstel aan `p`. Ja (`true`) als het een dorp of
 * stad oplevert, anders nee (`false`); `null` als er voor `p` niets te beantwoorden is. Bij een vraag ("ik wil
 * een steen") betekent ja: een bod doen met `tradeHelperCounter`; is dat bod al afgewezen, dan nee.
 */
export function tradeHelperAnswer(s: GameState, p: PlayerId): boolean | null {
  const offer = s.tradeOffer;
  if (s.phase !== 'main' || !offer || offer.responses[p] !== 'pending') return null;
  // Is het bod al afgewezen, dan niet nog eens hetzelfde bieden: nee.
  if (isTradeRequest(offer)) return !offer.declined?.[p] && tradeHelperCounter(s, p) !== null;
  // Het aanbod is gezien vanuit wie het doet: p krijgt wat die geeft.
  return tradeGain(s, p, offer.give, offer.receive) !== null;
}

/**
 * Op een vraag aan `p` ("ik wil een steen"): wat de bot voor `p` ervoor terugvraagt. Evenveel kaarten van één
 * soort, en alleen als `p` daarmee een dorp of stad kan bouwen die nu nog niet lukt; anders `null`.
 */
export function tradeHelperCounter(s: GameState, p: PlayerId): TradeTerms | null {
  const offer = s.tradeOffer;
  if (s.phase !== 'main' || !offer || offer.responses[p] !== 'pending' || !isTradeRequest(offer)) return null;
  const n = totalResources(offer.receive);
  for (const r of RESOURCES) {
    if (offer.receive[r] > 0) continue;
    const gets = { ...emptyResources(), [r]: n };
    if (tradeGain(s, p, gets, offer.receive)) return { give: { ...offer.receive }, receive: gets };
  }
  return null;
}
