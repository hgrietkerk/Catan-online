import { describe, expect, it } from 'vitest';
import {
  applyAction,
  CARDS_PER_RESOURCE,
  createGame,
  createRandom,
  DEV_CARD_DECK,
  LARGE_DEV_CARD_DECK,
  legalActions,
  PIECES_PER_PLAYER,
  publicPoints,
  RESOURCES,
  satisfiesDistanceRule,
  simulateGame,
  totalPoints,
  viewFor,
  type GameState,
} from '../src/index.js';

/** Invarianten die na elke actie moeten gelden. */
function checkInvariants(s: GameState) {
  // Grondstoffen worden nooit gemaakt of vernietigd: bank + handen = 19 (of 24) per soort.
  for (const r of RESOURCES) {
    const inHands = s.players.reduce((n, p) => n + p.hand[r], 0);
    expect(s.bank[r] + inHands, r).toBe(s.config.cardsPerResource ?? CARDS_PER_RESOURCE);
    for (const p of s.players) expect(p.hand[r]).toBeGreaterThanOrEqual(0);
  }

  // Ontwikkelingskaarten: stapel + in handen + gespeeld = 25.
  const devTotal = s.devDeck.length + s.players.reduce((n, p) => n + p.devCards.length + p.playedDevCards.length, 0);
  expect(devTotal).toBe(s.config.playerCount >= 5 ? LARGE_DEV_CARD_DECK.length : DEV_CARD_DECK.length);

  for (const p of s.players) {
    const settlements = s.vertices.filter((b) => b?.owner === p.id && b.kind === 'settlement').length;
    const cities = s.vertices.filter((b) => b?.owner === p.id && b.kind === 'city').length;
    const roads = s.edges.filter((e) => e === p.id).length;
    expect(roads + p.pieces.roads).toBe(PIECES_PER_PLAYER.roads);
    expect(cities + p.pieces.cities).toBe(PIECES_PER_PLAYER.cities);
    // Een stad geeft het dorp terug aan de voorraad.
    expect(settlements + p.pieces.settlements + cities).toBe(PIECES_PER_PLAYER.settlements + cities);
    expect(p.pieces.settlements).toBeGreaterThanOrEqual(0);
  }

  // Afstandsregel geldt overal.
  s.vertices.forEach((b, v) => {
    if (!b) return;
    const copy = structuredClone(s);
    copy.vertices[v] = null;
    expect(satisfiesDistanceRule(copy, v)).toBe(true);
  });

  // Alleen de winnaar heeft het puntendoel gehaald; anderen kunnen het niet "missen".
  if (s.phase === 'gameOver') {
    expect(s.winner).toBe(s.currentPlayer);
    expect(totalPoints(s, s.winner!)).toBeGreaterThanOrEqual(s.config.victoryPointsToWin);
  }
  for (const p of s.players) expect(publicPoints(s, p.id)).toBeLessThanOrEqual(totalPoints(s, p.id));
}

describe('simulatie met random-bots', () => {
  it.each([3, 4, 5, 6])('%i spelers: 60 volledige spellen eindigen met een winnaar en houden invarianten', (players) => {
    for (let game = 0; game < 60; game++) {
      const initial = createGame({ playerCount: players, seed: `sim-${players}-${game}` });
      let step = 0;
      const { state, steps } = simulateGame(initial, createRandom(game), {
        onStep: ({ state }) => {
          // Volledige invariant-controle op een deel van de stappen (snelheid).
          if (step++ % 7 === 0 || state.phase === 'gameOver') checkInvariants(state);
        },
      });
      expect(state.phase, `spel ${game} na ${steps} stappen`).toBe('gameOver');
      expect(state.winner).not.toBeNull();
    }
  });

  it('elke actie uit legalActions wordt door applyAction geaccepteerd', () => {
    let checked = 0;
    for (let game = 0; game < 8; game++) {
      const initial = createGame({ playerCount: 4, seed: `legal-${game}` });
      let step = 0;
      simulateGame(initial, createRandom(1000 + game), {
        onStep: ({ state }) => {
          if (step++ % 5 !== 0) return;
          for (const p of state.players) {
            for (const action of legalActions(state, p.id)) {
              const result = applyAction(state, p.id, action);
              if (!result.ok) throw new Error(`${JSON.stringify(action)} → ${result.error.code}`);
              checked++;
            }
          }
        },
      });
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('is volledig deterministisch: zelfde seed, zelfde spel (replay)', () => {
    const run = () => {
      const actions: unknown[] = [];
      const { state } = simulateGame(createGame({ playerCount: 4, seed: 'replay' }), createRandom(42), {
        onStep: ({ player, action }) => actions.push([player, action]),
      });
      return { state, actions };
    };
    const a = run();
    const b = run();
    expect(b.actions).toEqual(a.actions);
    expect(b.state).toEqual(a.state);

    // Replay: de actielog opnieuw toepassen op de beginstatus geeft dezelfde eindstatus.
    let replay = createGame({ playerCount: 4, seed: 'replay' });
    for (const [player, action] of a.actions as [number, never][]) {
      const result = applyAction(replay, player, action);
      expect(result.ok).toBe(true);
      if (result.ok) replay = result.state;
    }
    expect(replay).toEqual(a.state);
  });

  it('weergaven zijn JSON-serialiseerbaar gedurende het hele spel', () => {
    simulateGame(createGame({ playerCount: 3, seed: 'json' }), createRandom(7), {
      onStep: ({ state }) => {
        const view = viewFor(state, state.currentPlayer);
        expect(JSON.parse(JSON.stringify(view))).toEqual(view);
      },
    });
  });
});
