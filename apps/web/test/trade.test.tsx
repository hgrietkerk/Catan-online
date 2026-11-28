import { applyAction, createGame, legalActions, viewFor, type Action, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionPanel } from '../src/components/ActionPanel';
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

const panel = (s: GameState, me: number, responders = [] as { player: number; canAccept: boolean }[]) =>
  renderToStaticMarkup(
    <ActionPanel
      view={viewFor(s, me)}
      me={me}
      names={names}
      legal={legalActions(s, me)}
      dispatch={() => true}
      mode={null}
      setMode={() => {}}
      responders={responders}
      online
    />,
  );

describe('tegenbod in het actiepaneel', () => {
  it('de aanbieder ziet het tegenbod en kan akkoord gaan', () => {
    const html = panel(withOffer(), 0);
    expect(html).toContain('tegenbod: geeft <strong>1 erts</strong>, wil <strong>2 hout</strong>');
    expect(html).toMatch(/<button type="button" class="primary">Akkoord: ruil met Bram<\/button>/);
  });

  it('wie nog moet reageren kan ook een tegenbod doen', () => {
    const html = panel(withOffer(), 2, [{ player: 2, canAccept: false }]);
    expect(html).toContain('Tegenbod…');
    expect(html).toContain('tegenbod: geeft');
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
