import { createGame, STANDARD_GRAPH, type PlayerId } from '@catan-online/engine';
import { useMemo } from 'react';
import { useMood } from '../game/dayPart';
import { Board, type Highlights } from './Board';

const NONE: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
const noop = () => undefined;

/** Een paar dorpen, steden en wegen, zodat het eiland "bewoond" oogt. */
const DECOR: { edge: number; owner: PlayerId; city?: boolean; roads?: number }[] = [
  { edge: 3, owner: 0, roads: 2 },
  { edge: 17, owner: 1, city: true, roads: 1 },
  { edge: 30, owner: 2, roads: 2 },
  { edge: 44, owner: 3, city: true, roads: 1 },
  { edge: 58, owner: 0, roads: 1 },
  { edge: 66, owner: 2, city: true },
];

/** Achtergrond van het begin-, uitnodigings- en wachtkamerscherm: het eiland rechts op tafel, half buiten beeld. */
export function StartBackdrop() {
  // Ook het eiland op het beginscherm volgt de klok (of de vaste keuze uit het menu).
  const { part } = useMood();
  const state = useMemo(() => {
    const game = createGame({ playerCount: 4, seed: 'supermannen' });
    for (const d of DECOR) {
      const [a, b] = STANDARD_GRAPH.edges[d.edge]!.vertices;
      game.vertices[a] = { owner: d.owner, kind: d.city ? 'city' : 'settlement' };
      game.edges[d.edge] = d.owner;
      // Wegen verder vanaf het andere uiteinde.
      let at = b;
      for (let i = 1; i < (d.roads ?? 0) + 1; i++) {
        const next = STANDARD_GRAPH.vertices[at]!.edges.find((e) => game.edges[e] === null);
        if (next === undefined) break;
        game.edges[next] = d.owner;
        const [x, y] = STANDARD_GRAPH.edges[next]!.vertices;
        at = x === at ? y : x;
      }
    }
    return game;
  }, []);
  return (
    <div className="backdrop" aria-hidden>
      <div className="backdrop-island">
        <Board state={state} highlights={NONE} mood={part} onVertex={noop} onEdge={noop} onHex={noop} />
      </div>
    </div>
  );
}
