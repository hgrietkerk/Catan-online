import { applyAction, createGame, legalActions, viewFor, type Action, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionSheet } from '../src/components/ActionPanel';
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

const panel = (s: GameState, me: number, responders = [] as { player: number; canAccept: boolean }[], floating = false) =>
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
