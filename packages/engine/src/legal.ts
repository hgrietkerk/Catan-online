import { COSTS, hasResources } from './resources.js';
import {
  canMoveRobberTo,
  canPlayDevCard,
  legalRoadEdges,
  legalSettlementVertices,
  legalSetupRoadEdges,
  isTradeRequest,
  stealCandidates,
  tradeRatio,
} from './rules.js';
import { RESOURCES, type Action, type GameState, type PlayerId, type Resource } from './types.js';

/** Moet deze speler nu kaarten afleggen (fase `discard`)? Zo ja: hoeveel. */
export function mustDiscard(s: GameState, p: PlayerId): number {
  return s.phase === 'discard' ? (s.pendingDiscards[p] ?? 0) : 0;
}

/**
 * Alle legale acties met eindige parameters voor speler `p`.
 *
 * Niet opgenomen, omdat de keuzeruimte vrij is: `discard` (zie `mustDiscard`),
 * `offerTrade` en `counterTrade`. Elke actie in deze lijst slaagt gegarandeerd met `applyAction`.
 */
export function legalActions(s: GameState, p: PlayerId): Action[] {
  if (s.phase === 'gameOver' || s.phase === 'discard') return [];

  // Bouwronde: alleen wie nu aan de beurt is om te bouwen (bouwen, kaart kopen of "klaar").
  if (s.phase === 'specialBuild') {
    if (s.buildQueue?.[0] !== p) return [];
    const actions: Action[] = [];
    pushBuildActions(s, p, actions);
    actions.push({ type: 'endTurn' });
    return actions;
  }

  // Buiten de eigen beurt: alleen reageren op een ruilaanbod.
  if (s.currentPlayer !== p) {
    const offer = s.tradeOffer;
    if (s.phase !== 'main' || !offer || offer.responses[p] !== 'pending') return [];
    const actions: Action[] = [{ type: 'respondTrade', offerId: offer.id, accept: false }];
    // Op een vraag ("ik wil een steen") antwoord je met wat je ervoor wilt (`counterTrade`), niet met ja.
    if (!isTradeRequest(offer) && hasResources(s.players[p]!.hand, offer.receive)) {
      actions.push({ type: 'respondTrade', offerId: offer.id, accept: true });
    }
    return actions;
  }

  const me = s.players[p]!;
  const actions: Action[] = [];

  switch (s.phase) {
    case 'setupSettlement':
      for (const vertex of legalSettlementVertices(s, p, true)) actions.push({ type: 'placeSettlement', vertex });
      return actions;

    case 'setupRoad':
      for (const edge of legalSetupRoadEdges(s)) actions.push({ type: 'placeRoad', edge });
      return actions;

    case 'roll':
      actions.push({ type: 'rollDice' });
      pushDevCardActions(s, p, actions);
      return actions;

    case 'moveRobber':
      for (let hex = 0; hex < s.board.hexes.length; hex++) {
        if (canMoveRobberTo(s, hex)) actions.push({ type: 'moveRobber', hex });
      }
      return actions;

    case 'steal':
      for (const victim of stealCandidates(s, s.robber, p)) actions.push({ type: 'steal', victim });
      return actions;

    case 'roadBuilding':
      for (const edge of legalRoadEdges(s, p)) actions.push({ type: 'placeRoad', edge });
      return actions;

    case 'main': {
      pushBuildActions(s, p, actions);
      pushDevCardActions(s, p, actions);

      for (const give of RESOURCES) {
        if (me.hand[give] < tradeRatio(s, p, give)) continue;
        for (const receive of RESOURCES) {
          if (receive !== give && s.bank[receive] > 0) actions.push({ type: 'bankTrade', give, receive });
        }
      }

      const offer = s.tradeOffer;
      if (offer) {
        offer.responses.forEach((r, partner) => {
          const counter = r === 'countered' ? offer.counters?.[partner] : null;
          const give = counter ? counter.receive : offer.give;
          const receive = counter ? counter.give : offer.receive;
          if ((r === 'accepted' || counter) && hasResources(me.hand, give) && hasResources(s.players[partner]!.hand, receive)) {
            actions.push({ type: 'confirmTrade', offerId: offer.id, partner });
          }
          if (r === 'countered') actions.push({ type: 'declineCounter', offerId: offer.id, partner });
        });
        actions.push({ type: 'cancelTrade' });
      }

      actions.push({ type: 'endTurn' });
      return actions;
    }
  }
}

/** Dorp, stad, weg en ontwikkelingskaart: wat speler `p` nu kan betalen en kwijt kan. */
function pushBuildActions(s: GameState, p: PlayerId, actions: Action[]) {
  const me = s.players[p]!;
  if (me.pieces.settlements > 0 && hasResources(me.hand, COSTS.settlement)) {
    for (const vertex of legalSettlementVertices(s, p, false)) actions.push({ type: 'placeSettlement', vertex });
  }
  if (me.pieces.cities > 0 && hasResources(me.hand, COSTS.city)) {
    s.vertices.forEach((b, vertex) => {
      if (b?.owner === p && b.kind === 'settlement') actions.push({ type: 'buildCity', vertex });
    });
  }
  if (me.pieces.roads > 0 && hasResources(me.hand, COSTS.road)) {
    for (const edge of legalRoadEdges(s, p)) actions.push({ type: 'placeRoad', edge });
  }
  if (s.devDeck.length > 0 && hasResources(me.hand, COSTS.devCard)) actions.push({ type: 'buyDevCard' });
}

function pushDevCardActions(s: GameState, p: PlayerId, actions: Action[]) {
  if (canPlayDevCard(s, p, 'knight')) actions.push({ type: 'playKnight' });
  if (canPlayDevCard(s, p, 'roadBuilding') && s.players[p]!.pieces.roads > 0 && legalRoadEdges(s, p).length > 0) {
    actions.push({ type: 'playRoadBuilding' });
  }
  if (canPlayDevCard(s, p, 'monopoly')) {
    for (const resource of RESOURCES) actions.push({ type: 'playMonopoly', resource });
  }
  if (canPlayDevCard(s, p, 'yearOfPlenty')) {
    for (let i = 0; i < RESOURCES.length; i++) {
      for (let j = i; j < RESOURCES.length; j++) {
        const a = RESOURCES[i]!;
        const b = RESOURCES[j]!;
        const ok = a === b ? s.bank[a] >= 2 : s.bank[a] >= 1 && s.bank[b] >= 1;
        if (ok) actions.push({ type: 'playYearOfPlenty', resources: [a, b] as [Resource, Resource] });
      }
    }
  }
}
