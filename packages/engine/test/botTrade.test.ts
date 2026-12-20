import { describe, expect, it } from 'vitest';
import {
  applyAction,
  chooseBotAction,
  createRandom,
  judgeTrade,
  type Action,
  type BotLevel,
  type GameState,
  type ResourceCount,
} from '../src/index.js';
import { act, actWithEvents, give, hand, hexVertex, midGame } from './helpers.js';

const LEVELS: BotLevel[] = ['easy', 'normal', 'hard', 'ultra'];

/**
 * Anna (0) is aan zet en doet Bram (1) een aanbod. Bram heeft een dorp en `bram` in zijn hand. De stapel
 * ontwikkelingskaarten is op, zodat elk niveau voor een stad spaart (zonder weg is er geen plek voor een dorp).
 */
function offerTo(
  bram: Partial<ResourceCount>,
  anna: Partial<ResourceCount>,
  offer: { give: Partial<ResourceCount>; receive: Partial<ResourceCount> },
) {
  const s = midGame();
  s.devDeck = [];
  s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
  give(s, 0, anna);
  give(s, 1, bram);
  const st = act(s, 0, { type: 'offerTrade', ...offer, to: [1] });
  return { s: st, id: st.tradeOffer!.id };
}

const answer = (s: GameState, level: BotLevel) => chooseBotAction(s, 1, createRandom(1), level);

/** Het tegenbod is echt te doen, en Anna kan het aannemen als ze de kaarten heeft. */
function expectPlayableCounter(s: GameState, action: Action | null) {
  expect(action?.type).toBe('counterTrade');
  const countered = act(s, 1, action!);
  const { events } = actWithEvents(countered, 0, { type: 'confirmTrade', offerId: s.tradeOffer!.id, partner: 1 });
  expect(events[0]).toMatchObject({ type: 'tradeCompleted', partner: 1 });
}

describe('bots en ruilaanbiedingen', () => {
  it('zeggen op elk niveau ja op een gul aanbod: 2 hout voor 1 wol die ze over hebben', () => {
    // Bram kan al een stad betalen; hout heeft hij niet nodig, wol kan hij missen.
    const { s, id } = offerTo({ ore: 3, grain: 2, wool: 2 }, { wood: 2 }, { give: { wood: 2 }, receive: { wool: 1 } });
    for (const level of LEVELS) expect(answer(s, level), level).toEqual({ type: 'respondTrade', offerId: id, accept: true });
    // Hetzelfde voor 1 hout: niet gul, en hout helpt niet. Dan geen ja.
    const fair = offerTo({ ore: 3, grain: 2, wool: 2 }, { wood: 1 }, { give: { wood: 1 }, receive: { wool: 1 } });
    for (const level of ['normal', 'hard', 'ultra'] as const) {
      expect(answer(fair.s, level), level).not.toEqual({ type: 'respondTrade', offerId: fair.id, accept: true });
    }
  });

  it('doen een tegenbod als ze kunnen missen wat je vraagt maar iets anders nodig hebben: 1 wol voor 1 graan', () => {
    // Bram spaart voor een stad en mist 1 graan; Anna biedt hout voor zijn wol.
    const { s, id } = offerTo({ ore: 3, grain: 1, wool: 2 }, { wood: 1, grain: 1 }, { give: { wood: 1 }, receive: { wool: 1 } });
    for (const level of ['normal', 'hard', 'ultra'] as const) {
      const action = answer(s, level);
      expect(action, level).toEqual({ type: 'counterTrade', offerId: id, give: hand({ wool: 1 }), receive: hand({ grain: 1 }) });
      expectPlayableCounter(s, action);
    }
  });

  it('doen een tegenbod als ze nodig hebben wat jij geeft maar het gevraagde niet kunnen missen: wol in plaats van erts', () => {
    // Bram mist graan voor zijn stad en heeft zijn erts daar zelf voor nodig; wol heeft hij over.
    const { s, id } = offerTo({ ore: 3, grain: 1, wool: 2 }, { grain: 1 }, { give: { grain: 1 }, receive: { ore: 1 } });
    for (const level of ['normal', 'hard', 'ultra'] as const) {
      const action = answer(s, level);
      expect(action, level).toEqual({ type: 'counterTrade', offerId: id, give: hand({ wool: 1 }), receive: hand({ grain: 1 }) });
      expectPlayableCounter(s, action);
    }
  });

  it('vraag je meer dan je geeft, dan bieden ze evenveel kaarten: 1 wol voor je ene graan', () => {
    const { s, id } = offerTo({ ore: 3, grain: 1, wool: 2 }, { grain: 1 }, { give: { grain: 1 }, receive: { wool: 2 } });
    const action = answer(s, 'normal');
    expect(action).toEqual({ type: 'counterTrade', offerId: id, give: hand({ wool: 1 }), receive: hand({ grain: 1 }) });
    expectPlayableCounter(s, action);
  });

  it('ultra neemt ook een ruil aan die hem dichter bij een stad brengt, niet alleen een die hem afmaakt', () => {
    // Bram heeft 1 erts en 2 graan: met 1 erts erbij mist hij er nog maar één.
    const { s, id } = offerTo({ ore: 1, grain: 2, brick: 1 }, { ore: 1 }, { give: { ore: 1 }, receive: { brick: 1 } });
    expect(answer(s, 'ultra')).toEqual({ type: 'respondTrade', offerId: id, accept: true });
    expect(judgeTrade(s, 1, hand({ ore: 1 }), hand({ brick: 1 }), 0)).toEqual({ ok: true, why: 'closer' });
    // Wat hij zelf voor de stad nodig heeft, geeft hij niet weg.
    expect(judgeTrade(s, 1, hand({ ore: 1 }), hand({ grain: 1 }), 0)).toEqual({ ok: false, why: 'needed' });
    // Meer geven dan krijgen: alleen als het meteen een gebouw oplevert.
    expect(judgeTrade(s, 1, hand({ ore: 1 }), hand({ brick: 1, grain: 1 }), 0)).toEqual({ ok: false, why: 'unfair' });
  });

  it('helpen nooit wie bijna wint: geen ja en geen tegenbod (behalve makkelijk)', () => {
    const { s, id } = offerTo({ ore: 3, grain: 2, wool: 2 }, { wood: 2 }, { give: { wood: 2 }, receive: { wool: 1 } });
    // Anna krijgt 8 zichtbare punten (4 steden).
    for (const c of [0, 2, 4]) s.vertices[hexVertex(9, c)] = { owner: 0, kind: 'city' };
    s.vertices[hexVertex(0, 0)] = { owner: 0, kind: 'city' };
    for (const level of ['normal', 'hard', 'ultra'] as const) {
      expect(answer(s, level), level).toEqual({ type: 'respondTrade', offerId: id, accept: false });
    }
    expect(judgeTrade(s, 1, hand({ wood: 2 }), hand({ wool: 1 }), 0)).toEqual({ ok: false, why: 'nearWin' });
  });

  it('is hun tegenbod afgewezen, dan bieden ze niet nog eens hetzelfde maar zeggen ze nee (op elk niveau)', () => {
    let tried = 0;
    for (const level of LEVELS) {
      // Bram spaart voor een stad en heeft wol over: op 1 wol voor 1 baksteen doet hij een tegenbod (iets wat hij mist).
      const { s } = offerTo({ wool: 2, ore: 1 }, { brick: 1 }, { give: { brick: 1 }, receive: { wool: 1 } });
      const first = answer(s, level);
      if (first?.type !== 'counterTrade') continue;
      tried++;
      const countered = act(s, 1, first);
      const declined = act(countered, 0, { type: 'declineCounter', offerId: s.tradeOffer!.id, partner: 1 });
      const again = answer(declined, level);
      expect(again?.type, level).toBe('respondTrade');
      expect(again).not.toMatchObject({ type: 'counterTrade' });
    }
    expect(tried).toBeGreaterThan(1);
  });

  it('elk antwoord van elke bot is een geldige zet, ook in hele spellen', () => {
    // Steekproef: voor alle niveaus en een paar aanbiedingen is het antwoord toegestaan.
    const offers = [
      { give: { wood: 1 }, receive: { ore: 1 } },
      { give: { wood: 2 }, receive: { grain: 1 } },
      { give: { wool: 1 }, receive: { brick: 2 } },
      { give: {}, receive: { ore: 1 } },
    ];
    for (const offer of offers) {
      const { s } = offerTo({ ore: 2, grain: 1, brick: 2, wool: 1 }, { wood: 2, wool: 1 }, offer);
      for (const level of LEVELS) {
        const action = answer(s, level);
        expect(action, `${level} ${JSON.stringify(offer)}`).not.toBeNull();
        expect(applyAction(s, 1, action!).ok, `${level} ${JSON.stringify(action)}`).toBe(true);
      }
    }
  });
});
