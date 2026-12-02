import { describe, expect, it } from 'vitest';
import {
  applyAction,
  BOT_LEVELS,
  chooseBotAction,
  createGame,
  createRandom,
  hasAdjacentRedNumbers,
  LARGE_GRAPH,
  LARGE_NUMBERS,
  legalActions,
  simulateGame,
  STANDARD_GRAPH,
  viewFor,
  type Action,
  type GameEvent,
  type GameState,
  type PlayerId,
  type ResourceCount,
} from '../src/index.js';

const hand = (r: Partial<ResourceCount>): ResourceCount => ({ wood: 0, brick: 0, wool: 0, grain: 0, ore: 0, ...r });

function act(s: GameState, p: PlayerId, a: Action): { state: GameState; events: GameEvent[] } {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error.code} ${r.error.message}`);
  return { state: r.state, events: r.events };
}

describe('groot bord voor 5–6 spelers', () => {
  it.each([5, 6])('%i spelers: 30 tegels, 2 woestijnen, 28 fiches, 11 havens, 24 kaarten per grondstof, 34 ontwikkelingskaarten', (players) => {
    for (let seed = 0; seed < 20; seed++) {
      const s = createGame({ playerCount: players, seed });
      expect(s.board.hexes).toHaveLength(30);
      const count = (t: string) => s.board.hexes.filter((h) => h.terrain === t).length;
      expect([count('forest'), count('pasture'), count('fields'), count('hills'), count('mountains'), count('desert')]).toEqual([6, 6, 6, 5, 5, 2]);
      const numbers = s.board.hexes.flatMap((h) => (h.number === null ? [] : [h.number])).sort((a, b) => a - b);
      expect(numbers).toEqual([...LARGE_NUMBERS].sort((a, b) => a - b));
      expect(hasAdjacentRedNumbers(s.board.hexes, LARGE_GRAPH)).toBe(false);
      expect(s.board.hexes[s.robber]!.terrain).toBe('desert');

      // Havens: op de kust, verschillend en nooit op aangrenzende randen.
      expect(s.board.ports).toHaveLength(11);
      const portVertices = s.board.ports.flatMap((p) => LARGE_GRAPH.edges[p.edge]!.vertices);
      expect(new Set(portVertices).size).toBe(22);
      for (const p of s.board.ports) expect(LARGE_GRAPH.coastalEdges).toContain(p.edge);

      expect(s.bank).toEqual(hand({ wood: 24, brick: 24, wool: 24, grain: 24, ore: 24 }));
      expect(s.devDeck).toHaveLength(34);
      expect(s.config.buildPhase).toBe(true);
      expect(s.vertices).toHaveLength(LARGE_GRAPH.vertices.length);
      expect(s.setupOrder).toEqual([...Array(players).keys(), ...[...Array(players).keys()].reverse()]);
    }
  });

  it('tot 4 spelers blijft alles bij het basisspel', () => {
    const s = createGame({ playerCount: 4, seed: 1 });
    expect(s.board.hexes).toHaveLength(STANDARD_GRAPH.hexes.length);
    expect(s.bank.wood).toBe(19);
    expect(s.devDeck).toHaveLength(25);
    expect(s.config.buildPhase).toBe(false);
  });
});

/** 5 spelers, hoofdfase van beurt 3, speler 0 aan zet; iedereen één dorp met een weg. */
function fiveInMain(): GameState {
  const s = createGame({ playerCount: 5, seed: 'bouwronde' });
  const g = LARGE_GRAPH;
  // Eén dorp per speler, ver uit elkaar, elk met een weg eraan.
  const spots: number[] = [];
  for (const v of g.vertices) {
    if (spots.length === 5) break;
    if (spots.every((u) => !g.vertices[u]!.neighbors.includes(v.id) && u !== v.id && !g.vertices[u]!.neighbors.some((n) => g.vertices[n]!.neighbors.includes(v.id)))) {
      spots.push(v.id);
    }
  }
  spots.forEach((v, p) => {
    s.vertices[v] = { owner: p, kind: 'settlement' };
    s.edges[g.vertices[v]!.edges[0]!] = p;
    s.players[p]!.pieces.settlements--;
    s.players[p]!.pieces.roads--;
  });
  Object.assign(s, { phase: 'main', turn: 3, currentPlayer: 0, hasRolled: true, setupIndex: s.setupOrder.length });
  return s;
}

function give(s: GameState, p: PlayerId, r: Partial<ResourceCount>) {
  for (const [k, n] of Object.entries(r) as [keyof ResourceCount, number][]) {
    s.bank[k] -= n;
    s.players[p]!.hand[k] += n;
  }
}

describe('bouwronde', () => {
  it('na de beurt mogen de anderen om de beurt bouwen; wie niets kan, wordt overgeslagen', () => {
    let s = fiveInMain();
    give(s, 2, { wood: 1, brick: 1 }); // een weg
    give(s, 3, { grain: 2, ore: 3 }); // een stad
    const ended = act(s, 0, { type: 'endTurn' });
    s = ended.state;
    expect(s.phase).toBe('specialBuild');
    expect(s.currentPlayer).toBe(0); // de beurt is nog niet doorgegeven
    expect(s.buildQueue).toEqual([2, 3]); // 1 en 4 kunnen niets bouwen
    expect(ended.events).toContainEqual({ type: 'buildPhase', player: 0, builders: [2, 3] });
    expect(viewFor(s, 1).buildQueue).toEqual([2, 3]);

    // Alleen wie aan de beurt is om te bouwen, mag iets; geen ruilen of kaarten spelen.
    expect(legalActions(s, 3)).toEqual([]);
    expect(legalActions(s, 0)).toEqual([]);
    const legal2 = legalActions(s, 2);
    expect(legal2.some((a) => a.type === 'placeRoad')).toBe(true);
    expect(legal2.at(-1)).toEqual({ type: 'endTurn' });
    expect(legal2.every((a) => a.type === 'placeRoad' || a.type === 'endTurn')).toBe(true);
    const city3 = s.vertices.findIndex((b) => b?.owner === 3);
    expect(applyAction(s, 3, { type: 'buildCity', vertex: city3 })).toMatchObject({ ok: false, error: { code: 'NOT_YOUR_TURN' } });
    expect(applyAction(s, 2, { type: 'bankTrade', give: 'wood', receive: 'ore' })).toMatchObject({ ok: false });
    expect(applyAction(s, 0, { type: 'endTurn' })).toMatchObject({ ok: false, error: { code: 'NOT_YOUR_TURN' } });

    const road = legal2.find((a) => a.type === 'placeRoad')!;
    s = act(s, 2, road).state;
    expect(s.players[2]!.hand).toEqual(hand({}));
    s = act(s, 2, { type: 'endTurn' }).state;
    expect(s.buildQueue).toEqual([3]);

    s = act(s, 3, { type: 'buildCity', vertex: city3 }).state;
    expect(s.vertices[city3]).toEqual({ owner: 3, kind: 'city' });
    const done = act(s, 3, { type: 'endTurn' });
    s = done.state;
    expect(done.events).toContainEqual({ type: 'turnEnded', player: 0, next: 1 });
    expect(s.phase).toBe('roll');
    expect(s.currentPlayer).toBe(1);
    expect(s.turn).toBe(4);
    expect(s.buildQueue).toEqual([]);
  });

  it('kan niemand iets bouwen, dan gaat de beurt meteen door', () => {
    const { state, events } = act(fiveInMain(), 0, { type: 'endTurn' });
    expect(state.phase).toBe('roll');
    expect(state.currentPlayer).toBe(1);
    expect(events.some((e) => e.type === 'buildPhase')).toBe(false);
  });

  it('wie in de bouwronde het puntendoel haalt, wint pas aan het begin van de eigen beurt', () => {
    let s = fiveInMain();
    s.config.victoryPointsToWin = 2;
    give(s, 1, { grain: 2, ore: 3 });
    s = act(s, 0, { type: 'endTurn' }).state;
    const city = s.vertices.findIndex((b) => b?.owner === 1);
    s = act(s, 1, { type: 'buildCity', vertex: city }).state;
    expect(s.phase).toBe('specialBuild'); // nog niet gewonnen
    const { state, events } = act(s, 1, { type: 'endTurn' });
    expect(state.phase).toBe('gameOver');
    expect(state.winner).toBe(1);
    expect(events.at(-1)).toMatchObject({ type: 'gameWon', player: 1 });
  });

  it('kan uit (buildPhase: false), ook bij 5 spelers', () => {
    const s = createGame({ playerCount: 5, seed: 1, buildPhase: false });
    expect(s.config.buildPhase).toBe(false);
  });
});

describe('volledige spellen met 5 en 6 bots', () => {
  it.each([5, 6])('%i spelers: elk botniveau speelt complete spellen met alleen legale acties', (players) => {
    for (const level of BOT_LEVELS) {
      for (let game = 0; game < 3; game++) {
        let buildPhases = 0;
        const { state } = simulateGame(createGame({ playerCount: players, seed: `groot-${level}-${game}` }), createRandom(game + 1), {
          bots: (s, p, r) => chooseBotAction(s, p, r, level),
          onStep: ({ events }) => (buildPhases += events.filter((e) => e.type === 'buildPhase').length),
        });
        expect(state.phase, `${level} spel ${game}`).toBe('gameOver');
        expect(buildPhases).toBeGreaterThan(0);
      }
    }
  }, 120_000);
});
