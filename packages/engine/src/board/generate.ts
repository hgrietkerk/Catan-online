import { shuffle, type RngState } from '../rng.js';
import type { BoardLayout, HexTile, PortType, Terrain } from '../types.js';
import { STANDARD_GRAPH, STANDARD_PORT_SLOTS, type BoardGraph } from './graph.js';

export const STANDARD_TERRAINS: Terrain[] = [
  ...Array<Terrain>(4).fill('forest'),
  ...Array<Terrain>(4).fill('pasture'),
  ...Array<Terrain>(4).fill('fields'),
  ...Array<Terrain>(3).fill('hills'),
  ...Array<Terrain>(3).fill('mountains'),
  'desert',
];

export const STANDARD_NUMBERS: number[] = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

export const STANDARD_PORTS: PortType[] = [
  'generic',
  'generic',
  'generic',
  'generic',
  'wood',
  'brick',
  'wool',
  'grain',
  'ore',
];

const isRed = (n: number | null) => n === 6 || n === 8;

/** Liggen er ergens twee "rode" getallen (6 of 8) naast elkaar? */
export function hasAdjacentRedNumbers(hexes: HexTile[], graph: BoardGraph = STANDARD_GRAPH): boolean {
  return graph.hexes.some(
    (h) => isRed(hexes[h.id]!.number) && h.neighbors.some((n) => isRed(hexes[n]!.number)),
  );
}

/**
 * Genereert een willekeurig basisbord: geschudde terreinen, nummerfiches
 * (nooit 6/8 naast elkaar) en geschudde havens op vaste kustposities.
 */
export function generateBoard(rng: RngState, graph: BoardGraph = STANDARD_GRAPH): BoardLayout {
  const terrains = shuffle(rng, [...STANDARD_TERRAINS]);

  let hexes: HexTile[];
  let attempts = 0;
  do {
    if (++attempts > 10_000) throw new Error('Kon geen geldig bord genereren');
    const numbers = shuffle(rng, [...STANDARD_NUMBERS]);
    let n = 0;
    hexes = terrains.map((terrain) => ({
      terrain,
      number: terrain === 'desert' ? null : numbers[n++]!,
    }));
  } while (hasAdjacentRedNumbers(hexes, graph));

  const portTypes = shuffle(rng, [...STANDARD_PORTS]);
  const ports = STANDARD_PORT_SLOTS.map((slot, i) => ({
    edge: graph.coastalEdges[slot]!,
    type: portTypes[i]!,
  }));

  return { hexes, ports };
}
