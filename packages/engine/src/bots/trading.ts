/**
 * Hoe bots antwoorden op een ruilaanbod van een ander (alle niveaus): ja, een tegenbod of nee.
 *
 * Elk niveau beslist zelf of een ruil hem bevalt (`TradeJudge`); hier staat alleen hoe je met dat oordeel
 * antwoordt. Bevalt het aanbod niet, dan zoekt de bot een tegenbod dat hem wél bevalt en zo dicht mogelijk
 * bij het aanbod blijft. Eerst wat de aanbieder zeker kan betalen (de kaarten die hij zelf bood):
 *
 * 1. minder geven: evenveel kaarten als er geboden worden (als er meer gevraagd dan geboden wordt);
 * 2. geven wat gevraagd wordt, maar iets anders terugvragen (wat de bot zelf mist);
 * 3. aannemen wat geboden wordt, maar iets anders teruggeven (wat hij kan missen).
 *
 * Op een vraag ("ik wil een steen", niets geboden) is alleen 2 mogelijk: zeggen wat je ervoor wilt.
 * Wie bijna wint, krijgt nergens hulp: dat zit in het oordeel van elk niveau.
 */
import { emptyResources, hasResources, totalResources } from '../resources.js';
import { isTradeRequest } from '../rules.js';
import {
  RESOURCES,
  type Action,
  type GameState,
  type PlayerId,
  type Resource,
  type ResourceCount,
  type TradeOffer,
  type TradeTerms,
} from '../types.js';

/** Zou de bot deze ruil doen? `gets` krijgt hij, `gives` geeft hij. */
export type TradeJudge = (gets: ResourceCount, gives: ResourceCount) => boolean;

/** Waar een tegenbod uit kan bestaan. */
export interface TradeNeeds {
  /** Wat de bot mist voor zijn doel, het meest gemiste eerst. */
  wants: Resource[];
  /** Wat hij kan missen (meer dan zijn doel vraagt), het grootste overschot eerst. */
  spares: Resource[];
}

/** Wat ontbreekt voor `cost` en wat er boven `cost` over is, gesorteerd voor een tegenbod. */
export function tradeNeeds(hand: ResourceCount, cost: Partial<ResourceCount>): TradeNeeds {
  const need = (r: Resource) => (cost[r] ?? 0) - hand[r];
  return {
    wants: RESOURCES.filter((r) => need(r) > 0).sort((a, b) => need(b) - need(a)),
    spares: RESOURCES.filter((r) => need(r) <= -1).sort((a, b) => need(a) - need(b)),
  };
}

/** Het antwoord op het open aanbod: ja, een tegenbod of nee (`null` als de bot niet hoeft te antwoorden). */
export function answerOffer(s: GameState, p: PlayerId, legal: Action[], judge: TradeJudge, needs: TradeNeeds): Action | null {
  const offer = s.tradeOffer;
  const reject = legal.find((a) => a.type === 'respondTrade' && !a.accept) ?? null;
  if (!offer || !reject) return reject;
  const accept = legal.find((a) => a.type === 'respondTrade' && a.accept);
  if (accept && !isTradeRequest(offer) && judge(offer.give, offer.receive)) return accept;
  // Is ons tegenbod al afgewezen, dan niet nog eens hetzelfde voorstellen: het voorstel zelf wilden we niet, dus nee.
  if (offer.declined?.[p]) return reject;
  const terms = counterTerms(s, p, offer, judge, needs);
  return terms ? { type: 'counterTrade', offerId: offer.id, ...terms } : reject;
}

/**
 * Een tegenbod dat de bot zelf zou doen (`give`: wat hij geeft, `receive`: wat hij wil), of `null`.
 * Wat de aanbieder heeft, weet hij niet: die beslist zelf of het bod te betalen en de moeite waard is.
 */
export function counterTerms(s: GameState, p: PlayerId, offer: TradeOffer, judge: TradeJudge, needs: TradeNeeds): TradeTerms | null {
  const hand = s.players[p]!.hand;
  const asked = totalResources(offer.receive);
  const offered = totalResources(offer.give);
  const canGiveAsked = hasResources(hand, offer.receive);

  // 1. Minder geven: evenveel kaarten als er geboden worden.
  if (canGiveAsked && offered > 0 && asked > offered) {
    const fewer = trim(offer.receive, offered);
    if (judge(offer.give, fewer)) return { give: fewer, receive: { ...offer.give } };
  }

  // 2. Geven wat gevraagd wordt, voor evenveel van iets wat de bot mist.
  if (canGiveAsked) {
    for (const r of needs.wants) {
      if (offer.receive[r] > 0) continue;
      const gets = only(r, asked);
      if (!same(gets, offer.give) && judge(gets, offer.receive)) return { give: { ...offer.receive }, receive: gets };
    }
  }
  if (isTradeRequest(offer)) return null;

  // 3. Aannemen wat geboden wordt, en iets teruggeven wat de bot kan missen (evenveel kaarten).
  const n = Math.min(asked, offered);
  for (const r of needs.spares) {
    if (offer.give[r] > 0 || offer.receive[r] > 0 || hand[r] < n) continue;
    const gives = only(r, n);
    if (judge(offer.give, gives)) return { give: gives, receive: { ...offer.give } };
  }
  return null;
}

function only(r: Resource, n: number): ResourceCount {
  return { ...emptyResources(), [r]: n };
}

function same(a: ResourceCount, b: ResourceCount): boolean {
  return RESOURCES.every((r) => a[r] === b[r]);
}

/** Dezelfde soorten, maar `n` kaarten in totaal (van de grootste stapel eerst minder). */
function trim(cards: ResourceCount, n: number): ResourceCount {
  const result = { ...cards };
  let extra = totalResources(result) - n;
  while (extra > 0) {
    const r = RESOURCES.filter((x) => result[x] > 0).sort((a, b) => result[b] - result[a])[0]!;
    result[r]--;
    extra--;
  }
  return result;
}
