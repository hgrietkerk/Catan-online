import { applyAction, createGame, legalActions, viewFor, type Action, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionSheet } from '../src/components/ActionPanel';
import { TradeDialog } from '../src/components/TradeDialog';
import { describeEvent } from '../src/game/labels';
import { turnStatus } from '../src/game/turnStatus';

const names = ['Anna', 'Bram', 'Cem'];

/** Anna is aan zet en vraagt 1 baksteen ("ik wil een steen"). Bram heeft er een, Cem niet. */
function asked(): GameState {
  const s = createGame({ playerCount: 3, seed: 'vraag' });
  s.phase = 'main';
  s.turn = 3;
  s.currentPlayer = 0;
  s.hasRolled = true;
  s.players[0]!.hand = { wood: 2, brick: 0, wool: 0, grain: 0, ore: 0 };
  s.players[1]!.hand = { wood: 0, brick: 1, wool: 0, grain: 0, ore: 0 };
  s.players[2]!.hand = { wood: 0, brick: 0, wool: 1, grain: 0, ore: 0 };
  return step(s, 0, { type: 'offerTrade', give: {}, receive: { brick: 1 } });
}

function step(s: GameState, p: number, a: Action): GameState {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error.message);
  return r.state;
}

const panel = (s: GameState, me: number, responders = [] as { player: number; canAccept: boolean }[]) =>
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
    />,
  );

describe('een vraag beantwoorden', () => {
  it('Bram ziet de vraag en zegt wat hij ervoor wil, of nee; zomaar accepteren kan niet', () => {
    const html = panel(asked(), 1, [{ player: 1, canAccept: false }]);
    expect(html).toContain('Vraag van Anna');
    expect(html).toContain('Anna vraagt <strong>1 baksteen</strong>. Wat wil je ervoor?');
    expect(html).toContain('Jij wilt ervoor:');
    expect(html).toContain('aria-label="Jij geeft"');
    // Nog niets gekozen: de knop zegt wat er moet gebeuren.
    expect(html).toMatch(/<button type="button" class="primary" disabled="">Kies wat je ervoor wilt<\/button>/);
    expect(html).toContain('Nee, ruil niet');
    expect(html).not.toContain('Accepteren');
    expect(html).not.toContain('Tegenbod…');
    expect(html).not.toContain('je hebt geen');
  });

  it('Cem heeft geen baksteen: dat staat erbij, maar iets anders bieden mag', () => {
    const html = panel(asked(), 2, [{ player: 2, canAccept: false }]);
    expect(html).toContain('Jij geeft (je hebt geen 1 baksteen, maar je kunt iets anders bieden):');
    expect(html).toContain('Nee, ruil niet');
  });

  it('de beurtbalk zegt wat Anna vraagt', () => {
    const s = asked();
    expect(turnStatus(viewFor(s, 1), 1, legalActions(s, 1), null, names).detail).toBe('vraagt 1 baksteen: wat wil je ervoor?');
    expect(turnStatus(viewFor(s, 0), 0, legalActions(s, 0), null, names).detail).toBe('Wacht op wat de anderen ervoor willen');
  });
});

describe('de vrager kiest', () => {
  it('Anna ziet per speler wat die ervoor wil en ruilt met één tik', () => {
    let s = asked();
    const id = s.tradeOffer!.id;
    s = step(s, 1, { type: 'counterTrade', offerId: id, give: { brick: 1 }, receive: { wood: 1 } });
    s = step(s, 2, { type: 'respondTrade', offerId: id, accept: false });
    const html = panel(s, 0);
    expect(html).toContain('Jouw vraag');
    expect(html).toContain('Jij vraagt <strong>1 baksteen</strong>. Wie het heeft, zegt wat die ervoor wil; daarna kies jij.');
    expect(html).toContain('doet een bod');
    expect(html).toContain('Wil <strong>1 hout</strong> voor <strong>1 baksteen</strong>.');
    expect(html).toMatch(/<button type="button" class="confirm">Ruil met Bram<\/button>/);
    expect(html).toContain('ruilt niet');
    expect(html).toContain('Vraag intrekken');
    expect(html).not.toContain('Tegenbod:');
  });

  it('een bod dat ze niet kan betalen, staat er grijs bij', () => {
    let s = asked();
    s = step(s, 1, { type: 'counterTrade', offerId: s.tradeOffer!.id, give: { brick: 1 }, receive: { ore: 1 } });
    expect(panel(s, 0)).toMatch(
      /<button type="button" class="confirm" disabled="" title="Je hebt de gevraagde kaarten niet">Ruil met Bram<\/button>/,
    );
  });

  it('in het ruilvenster staat de vraag met de biedingen', () => {
    const html = renderToStaticMarkup(
      <TradeDialog
        view={viewFor(asked(), 0)}
        me={0}
        names={names}
        legal={legalActions(asked(), 0)}
        dispatch={() => true}
        responders={[]}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('Jouw vraag');
    expect(html).toContain('Vraag intrekken');
  });

  it('nog niets gekozen: het ruilvenster legt uit dat je ook alleen kunt vragen', () => {
    const s = asked();
    s.tradeOffer = null;
    const html = renderToStaticMarkup(
      <TradeDialog
        view={viewFor(s, 0)}
        me={0}
        names={names}
        legal={legalActions(s, 0)}
        dispatch={() => true}
        responders={[]}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('Geef je niets op, dan vraag je het rond en zeggen de anderen wat ze ervoor willen.');
  });

  it('het logboek beschrijft de vraag', () => {
    const s = asked();
    expect(describeEvent({ type: 'tradeOffered', offer: s.tradeOffer! }, names)).toBe('Anna vraagt 1 baksteen. Wat wil je ervoor?');
  });
});
