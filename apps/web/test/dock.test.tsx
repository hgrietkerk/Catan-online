import { createGame, legalActions, viewFor, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiceTray } from '../src/components/DiceTray';
import { PlayerDock } from '../src/components/PlayerDock';

const names = ['Anna', 'Bram', 'Cem'];

function mainPhase(): GameState {
  const s = createGame({ playerCount: 3, seed: 'balk' });
  s.phase = 'main';
  s.turn = 5;
  s.currentPlayer = 0;
  s.hasRolled = true;
  const me = s.players[0]!;
  me.hand = { wood: 0, brick: 2, wool: 1, grain: 1, ore: 3 };
  me.devCards = [
    { type: 'knight', boughtOnTurn: 2 },
    { type: 'knight', boughtOnTurn: 5 },
    { type: 'monopoly', boughtOnTurn: 5 },
  ];
  me.pieces = { roads: 9, settlements: 2, cities: 3 };
  return s;
}

function dock(s: GameState, me: number) {
  return renderToStaticMarkup(
    <PlayerDock
      view={viewFor(s, me)}
      me={me}
      names={names}
      legal={legalActions(s, me)}
      mode={null}
      setMode={() => {}}
      dispatch={() => true}
    />,
  );
}

describe('PlayerDock', () => {
  it('toont je kaarten per soort met aantallen', () => {
    const html = dock(mainPhase(), 0);
    expect(html).toContain('aria-label="2× baksteen"');
    expect(html).toContain('aria-label="3× erts"');
    expect(html).not.toContain('× hout'); // geen lege stapels
    expect(html).toContain('2× Ridder (1 nieuw');
    // Alleen nieuw gekochte kaarten: gemarkeerd als nog niet speelbaar.
    expect(html).toMatch(/class="card card-dev fresh"[^>]*aria-label="1× Monopolie/);
    expect(html).toContain('Hand: 7 grondstofkaarten');
  });

  it('toont hoeveel wegen, dorpen en steden je nog hebt', () => {
    const html = dock(mainPhase(), 0);
    expect(html).toContain('nog 9 over');
    expect(html).toContain('Dorp bouwen — kost 1 hout, 1 baksteen, 1 wol, 1 graan, nog 2 over');
    expect(html).toContain('nog 3 over');
    expect(html).toMatch(/<button[^>]*aria-label="Ontwikkelingskaart kopen[^"]*nog \d+ op de stapel"/);
  });

  it('bouwknoppen werken alleen in je eigen beurt', () => {
    const s = mainPhase();
    const mine = dock(s, 0);
    // Wol + graan + erts: ontwikkelingskaart kopen mag.
    expect(mine).toMatch(/<button type="button" class="build-btn" aria-label="Ontwikkelingskaart kopen/);
    expect(mine).toMatch(/<button type="button" class="primary dock-end">/);
    s.players[1]!.hand = { wood: 0, brick: 0, wool: 1, grain: 1, ore: 1 };
    const other = dock(s, 1);
    expect(other).toMatch(/<button type="button" class="build-btn" disabled="" aria-label="Ontwikkelingskaart kopen/);
    expect(other).toMatch(/<button type="button" class="primary dock-end" disabled="">/);
  });

  it('meldt een lege hand', () => {
    const s = mainPhase();
    s.players[2]!.hand = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
    expect(dock(s, 2)).toContain('Nog geen kaarten');
  });
});

describe('PlayerDock in de bouwronde (5–6 spelers)', () => {
  it('wie aan de beurt is om te bouwen, kan bouwen en "Klaar met bouwen" klikken', () => {
    const s = createGame({ playerCount: 5, seed: 'bouw' });
    Object.assign(s, { phase: 'specialBuild', turn: 4, currentPlayer: 0, hasRolled: true, buildQueue: [2, 3] });
    s.players[2]!.hand = { wood: 0, brick: 0, wool: 1, grain: 1, ore: 1 };
    const builder = renderToStaticMarkup(
      <PlayerDock view={viewFor(s, 2)} me={2} names={['A', 'B', 'C', 'D', 'E']} legal={legalActions(s, 2)} mode={null} setMode={() => {}} dispatch={() => true} />,
    );
    expect(builder).toMatch(/<button type="button" class="build-btn" aria-label="Ontwikkelingskaart kopen/);
    expect(builder).toContain('Klaar met bouwen');
    expect(builder).toMatch(/<button type="button" class="primary dock-end">/);
    const waiting = renderToStaticMarkup(
      <PlayerDock view={viewFor(s, 3)} me={3} names={['A', 'B', 'C', 'D', 'E']} legal={legalActions(s, 3)} mode={null} setMode={() => {}} dispatch={() => true} />,
    );
    expect(waiting).toMatch(/<button type="button" class="primary dock-end" disabled="">Beurt beëindigen/);
  });
});

describe('DiceTray', () => {
  it('is alleen klikbaar als je mag gooien en toont de som', () => {
    const idle = renderToStaticMarkup(<DiceTray dice={[3, 4]} rollId={2} canRoll={false} onRoll={() => {}} stale={false} />);
    expect(idle).toContain('disabled=""');
    expect(idle).toContain('aria-label="Laatste worp: 3 en 4 (7)"');
    expect(idle).toContain('dice-total seven');
    expect(idle.match(/class="die-pip"/g)).toHaveLength(7);

    const ready = renderToStaticMarkup(<DiceTray dice={[3, 4]} rollId={2} canRoll onRoll={() => {}} stale />);
    expect(ready).not.toContain('disabled=""');
    expect(ready).toContain('Gooi!');
    expect(ready).not.toContain('dice-total');
  });
});
