import { createGame, legalActions, viewFor, type GameState, type Resource } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiceTray, lastRoll } from '../src/components/DiceTray';
import { PlayerDock } from '../src/components/PlayerDock';
import { turnStatus } from '../src/game/turnStatus';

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

function dock(s: GameState, me: number, playerNames = names, arriving?: Partial<Record<Resource, number>>) {
  const view = viewFor(s, me);
  const legal = legalActions(s, me);
  return renderToStaticMarkup(
    <PlayerDock
      arriving={arriving}
      view={view}
      me={me}
      names={playerNames}
      legal={legal}
      mode={null}
      setMode={() => {}}
      dispatch={() => true}
      status={turnStatus(view, me, legal, null, playerNames)}
      onTrade={null}
      onPickDev={() => {}}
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

  it('een nieuwe grondstof die nog naar je hand vliegt: alvast een lege plek, nog niet als kaart', () => {
    // De hand in de stand telt de vliegende kaart nog niet mee (zie withIncoming): hout staat op 0.
    const html = dock(mainPhase(), 0, names, { wood: 1, brick: 1 });
    expect(html).toMatch(/class="card card-wood arriving"[^>]*aria-label="0× hout"/);
    expect(html).toMatch(/class="card card-brick"[^>]*aria-label="2× baksteen"/);
    expect(html).toContain('Hand: 7 grondstofkaarten');
    // Zonder kaarten onderweg: geen lege plek.
    expect(dock(mainPhase(), 0)).not.toContain('arriving');
  });

  it('laat zien hoeveel punten je hebt van hoeveel', () => {
    expect(dock(mainPhase(), 0)).toMatch(/\d+ van 10 punten/);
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
    expect(mine).toMatch(/<button type="button" class="primary dock-main">Beurt beëindigen<\/button>/);
    // Een ridder van een eerdere beurt kun je spelen; de nieuwe monopolie nog niet.
    expect(mine).toMatch(/<button type="button" class="card card-dev playable"[^>]*aria-label="2× Ridder/);
    s.players[1]!.hand = { wood: 0, brick: 0, wool: 1, grain: 1, ore: 1 };
    const other = dock(s, 1);
    expect(other).toMatch(/<button type="button" class="build-btn" disabled="" aria-label="Ontwikkelingskaart kopen/);
    expect(other).not.toContain('dock-main');
    expect(other).toContain('<span class="dock-waiting">Wachten op Anna…</span>');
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
    const five = ['A', 'B', 'C', 'D', 'E'];
    const builder = dock(s, 2, five);
    expect(builder).toMatch(/<button type="button" class="build-btn" aria-label="Ontwikkelingskaart kopen/);
    expect(builder).toContain('Klaar met bouwen');
    expect(builder).toMatch(/<button type="button" class="primary dock-main">Klaar met bouwen<\/button>/);
    const waiting = dock(s, 3, five);
    expect(waiting).toContain('<span class="dock-waiting">Wachten op C…</span>');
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

  it('wacht de volgende op zijn worp, dan blijven de stenen op de vorige uitkomst liggen', () => {
    expect(lastRoll([])).toBeNull();
    expect(
      lastRoll([
        { type: 'diceRolled', player: 0, dice: [2, 6] },
        { type: 'turnEnded', player: 0, next: 1 },
        { type: 'diceRolled', player: 1, dice: [4, 1] },
        { type: 'turnEnded', player: 1, next: 2 },
      ]),
    ).toEqual([4, 1]);
    // Dezelfde stand als na de worp, gedimd: 4 en 1 (samen 5), niet de versiering 3 en 5.
    const waiting = renderToStaticMarkup(<DiceTray dice={[4, 1]} rollId={2} canRoll={false} onRoll={() => {}} stale />);
    expect(waiting).toContain('aria-label="Laatste worp: 4 en 1 (5)"');
    expect(waiting.match(/class="die-pip"/g)).toHaveLength(5);
    expect(waiting).toContain('dice-total');
  });
});
