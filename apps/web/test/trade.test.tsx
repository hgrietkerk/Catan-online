import { applyAction, createGame, graphForBoard, legalActions, viewFor, type Action, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionSheet, declinedNote, missingCards, refusalNote, resourceList, type BotRefusal, type Responder } from '../src/components/ActionPanel';
import { TradeDialog } from '../src/components/TradeDialog';
import { describeEvent } from '../src/game/labels';

const names = ['Anna', 'Bram', 'Cem'];

function withOffer(): GameState {
  let s = createGame({ playerCount: 3, seed: 'ruil' });
  s.phase = 'main';
  s.turn = 3;
  s.currentPlayer = 0;
  s.hasRolled = true;
  s.players[0]!.hand = { wood: 2, brick: 0, wool: 0, grain: 0, ore: 0 };
  s.players[1]!.hand = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 };
  s.players[2]!.hand = { wood: 0, brick: 0, wool: 1, grain: 0, ore: 0 };
  const step = (p: number, a: Action) => {
    const r = applyAction(s, p, a);
    if (!r.ok) throw new Error(r.error.message);
    s = r.state;
  };
  step(0, { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } });
  step(1, { type: 'counterTrade', offerId: s.tradeOffer!.id, give: { ore: 1 }, receive: { wood: 2 } });
  return s;
}

const panel = (s: GameState, me: number, responders = [] as Responder[], floating = false, botRefusal?: BotRefusal) =>
  renderToStaticMarkup(
    <ActionSheet
      view={viewFor(s, me)}
      me={me}
      names={names}
      legal={legalActions(s, me)}
      dispatch={() => true}
      responders={responders}
      devPick={null}
      setDevPick={() => {}}
      tradeOpen={false}
      floating={floating}
      botRefusal={botRefusal}
    />,
  );

describe('tegenbod boven het dock', () => {
  it('de aanbieder ziet het tegenbod en kan akkoord gaan', () => {
    const html = panel(withOffer(), 0);
    expect(html).toContain('Tegenbod: geeft <strong>1 erts</strong>, wil <strong>2 hout</strong>');
    expect(html).toMatch(/<button type="button" class="confirm"[^>]*>Akkoord: ruil met Bram<\/button>/);
    expect(html).toContain('Aanbod intrekken');
  });

  it('wie nog moet reageren kan ook een tegenbod doen', () => {
    const html = panel(withOffer(), 2, [{ player: 2, canAccept: false }]);
    expect(html).toContain('Ruilvoorstel van Anna');
    expect(html).toContain('Tegenbod…');
    expect(html).toContain('Tegenbod: geeft');
  });

  it('kan je niet accepteren, dan staat eronder wat je mist', () => {
    const html = panel(withOffer(), 2, [{ player: 2, canAccept: false, missing: { ore: 1 } }]);
    expect(html).toMatch(/<button type="button" class="confirm" disabled=""[^>]*>Accepteren<\/button>/);
    expect(html).toContain('<p class="trade-missing">Je mist 1 erts</p>');
    // Kan het wel, dan geen zinnetje.
    expect(panel(withOffer(), 2, [{ player: 2, canAccept: true, missing: {} }])).not.toContain('trade-missing');
  });

  it('aan één scherm: met de naam van wie de kaarten mist', () => {
    const html = panel(withOffer(), 0, [{ player: 2, canAccept: false, missing: { ore: 1 } }]);
    expect(html).toContain('<p class="trade-missing">Cem mist 1 erts</p>');
  });

  it('een tegenbod dat je niet kunt betalen: grijs, met wat je mist', () => {
    const s = withOffer();
    s.players[0]!.hand.wood = 1;
    const html = panel(s, 0);
    expect(html).toMatch(/<button type="button" class="confirm" disabled=""[^>]*>Akkoord: ruil met Bram<\/button>/);
    expect(html).toContain('<p class="trade-missing">Je mist 1 hout</p>');
  });

  it('wat je mist: alleen wat echt ontbreekt, netjes opgesomd', () => {
    const hand = { wood: 1, brick: 0, wool: 2, grain: 0, ore: 0 };
    expect(missingCards(hand, { wood: 1, grain: 1, wool: 3 })).toEqual({ grain: 1, wool: 1 });
    expect(missingCards(hand, { wood: 1 })).toEqual({});
    expect(resourceList({ grain: 1 })).toBe('1 graan');
    expect(resourceList({ wood: 2, grain: 1 })).toBe('2 hout en 1 graan');
    expect(resourceList({ wood: 1, wool: 1, ore: 2 })).toBe('1 hout, 1 wol en 2 erts');
  });

  it('de aanbieder kan ook nee zeggen tegen een tegenbod; het voorstel blijft dan staan', () => {
    const html = panel(withOffer(), 0);
    expect(html).toMatch(/<div class="counter-actions"><button type="button" class="confirm"[^>]*>Akkoord: ruil met Bram<\/button><button type="button" aria-label="Nee tegen het tegenbod van Bram"[^>]*>Nee<\/button>/);
    expect(html).toContain('title="Je voorstel blijft staan; Bram kan er alsnog op ingaan."');
    // Wie alleen meekijkt of zelf reageert, ziet die knop niet.
    expect(panel(withOffer(), 2, [{ player: 2, canAccept: false }])).not.toContain('Nee tegen het tegenbod');
  });

  it('na een nee: wie het tegenbod deed, ziet dat het voorstel nog staat en kan opnieuw kiezen', () => {
    const s = withOffer();
    const r = applyAction(s, 0, { type: 'declineCounter', offerId: s.tradeOffer!.id, partner: 1 });
    if (!r.ok) throw new Error(r.error.message);
    const html = panel(r.state, 1, [{ player: 1, canAccept: false, missing: { wood: 0 } }]);
    expect(html).toContain('<p class="trade-declined">Anna wil je tegenbod niet. Het voorstel staat nog: accepteer het, weiger, of doe een ander tegenbod.</p>');
    expect(html).toContain('Weigeren');
    expect(html).toContain('Tegenbod…');
    expect(declinedNote({ ...r.state.tradeOffer!, give: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 } }, names)).toBe(
      'Anna wil je bod niet. De vraag staat nog: doe een ander bod of zeg nee.',
    );
    expect(describeEvent({ type: 'counterDeclined', offerId: 1, from: 0, partner: 1 }, names)).toBe('Anna wil het tegenbod van Bram niet; het voorstel staat nog.');
  });

  it('wie er niet bij betrokken is, ziet niets', () => {
    const s = withOffer();
    s.tradeOffer!.responses[2] = null;
    expect(panel(s, 2)).toBe('');
  });
});

describe('keuzes zwevend naast het bord (groot scherm)', () => {
  it('een smal paneel met een greep om te verslepen en een hoek om breder te maken', () => {
    const html = panel(withOffer(), 0, [], true);
    expect(html).toMatch(/^<section class="sheet panel floating" aria-label="Keuzes" id="acties">/);
    expect(html).toContain('aria-label="Keuzes verplaatsen"');
    expect(html).toContain('aria-label="Keuzes breder of smaller maken"');
    expect(html).toContain('Jouw ruilvoorstel');
    expect(html).toContain('Aanbod intrekken');
    // Nog niet versleept: geen knop om terug te zetten.
    expect(html).not.toContain('Keuzes terug op hun plek');
  });

  it('op tablet en telefoon blijft het een strook onder het bord, zonder greep', () => {
    const html = panel(withOffer(), 0);
    expect(html).toMatch(/^<section class="sheet panel" aria-label="Keuzes" id="acties">/);
    expect(html).not.toContain('Keuzes verplaatsen');
    expect(html).not.toContain('breder of smaller');
  });

  it('niets te kiezen: ook zwevend geen leeg paneel', () => {
    const s = withOffer();
    s.tradeOffer!.responses[2] = null;
    expect(panel(s, 2, [], true)).toBe('');
  });
});

describe('ruilvenster', () => {
  const dialog = (s: GameState, me = 0) =>
    renderToStaticMarkup(
      <TradeDialog view={viewFor(s, me)} me={me} names={names} legal={legalActions(s, me)} dispatch={() => true} responders={[]} onClose={() => {}} />,
    );

  it('begint met spelers, met de bank als tweede keuze', () => {
    const s = withOffer();
    s.tradeOffer = null;
    const html = dialog(s);
    expect(html).toContain('<button type="button" aria-pressed="true">Met spelers</button>');
    expect(html).toContain('Met de bank (4:1)');
    expect(html).toContain('Jij geeft');
    expect(html).toContain('Jij vraagt');
    // Aanbieden kan pas als beide kanten iets bevatten.
    expect(html).toMatch(/<button type="button" class="primary big" disabled="">Aanbieden<\/button>/);
  });

  it('toont na het aanbieden wie wat antwoordt', () => {
    const html = dialog(withOffer());
    expect(html).toContain('Jouw ruilvoorstel');
    expect(html).toContain('doet een tegenbod');
    expect(html).toContain('Aanbod intrekken');
    expect(html).not.toContain('Met spelers');
  });

  it('het logboek beschrijft het tegenbod', () => {
    expect(
      describeEvent(
        { type: 'tradeCountered', offerId: 1, player: 1, give: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 }, receive: { wood: 2, brick: 0, wool: 0, grain: 0, ore: 0 } },
        names,
      ),
    ).toBe('Bram doet een tegenbod: geeft 1 erts en wil 2 hout.');
  });
});

describe('waarom een bot nee zegt', () => {
  /** Anna (0) heeft `points` punten in steden en doet een aanbod; Bram (1, een bot) zegt nee. */
  function refused(points: number) {
    const s = withOffer();
    const g = graphForBoard(s.board);
    g.hexes[16]!.vertices.slice(0, Math.ceil(points / 2)).forEach((v, i, all) => {
      s.vertices[v] = { owner: 0, kind: i === all.length - 1 && points % 2 ? 'settlement' : 'city' };
    });
    s.tradeOffer!.responses[1] = 'rejected';
    return s;
  }
  const bots = [false, true, false];

  it('staat de aanbieder bijna te winnen, dan staat dat bij het nee van de bot', () => {
    const s = refused(8);
    expect(refusalNote(viewFor(s, 0), s.tradeOffer!, 1, 0, names, { bots, level: 'normal' })).toBe('Nee: je staat bijna te winnen');
    expect(refusalNote(viewFor(s, 2), s.tradeOffer!, 1, 2, names, { bots, level: 'normal' })).toBe('Nee: Anna staat bijna te winnen');
    expect(panel(s, 0, [], false, { bots, level: 'normal' }).replace(/<[^>]+>/g, ' ')).toContain('Nee: je staat bijna te winnen');
    expect(panel(s, 0).replace(/<[^>]+>/g, ' ')).not.toContain('bijna te winnen');
  });

  it('alleen bij een bot, alleen vanaf de grens van zijn niveau, en niet bij makkelijk', () => {
    const s = refused(7);
    const view = viewFor(s, 0);
    expect(refusalNote(view, s.tradeOffer!, 1, 0, names, { bots, level: 'normal' })).toBeNull();
    expect(refusalNote(view, s.tradeOffer!, 1, 0, names, { bots, level: 'hard' })).toBe('Nee: je staat bijna te winnen');
    expect(refusalNote(view, s.tradeOffer!, 1, 0, names, { bots, level: 'easy' })).toBeNull();
    expect(refusalNote(view, s.tradeOffer!, 1, 0, names, { bots: [false, false, false], level: 'hard' })).toBeNull();
    expect(refusalNote(view, s.tradeOffer!, 1, 0, names)).toBeNull();
  });
});
