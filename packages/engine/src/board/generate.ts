import { shuffle, type RngState } from '../rng.js';
import type { BoardLayout, HexTile, PortType, Terrain } from '../types.js';
import { evenPortSlots, LARGE_GRAPH, STANDARD_GRAPH, STANDARD_PORT_SLOTS, type BoardGraph } from './graph.js';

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

/** Groot bord (5–6 spelers): dezelfde verhoudingen, ±1,5 keer zoveel. */
export const LARGE_TERRAINS: Terrain[] = [
  ...Array<Terrain>(6).fill('forest'),
  ...Array<Terrain>(6).fill('pasture'),
  ...Array<Terrain>(6).fill('fields'),
  ...Array<Terrain>(5).fill('hills'),
  ...Array<Terrain>(5).fill('mountains'),
  'desert',
  'desert',
];

export const LARGE_NUMBERS: number[] = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12];

export const LARGE_PORTS: PortType[] = [...STANDARD_PORTS, 'generic', 'wool'];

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
  const large = graph === LARGE_GRAPH;
  const terrains = shuffle(rng, [...(large ? LARGE_TERRAINS : STANDARD_TERRAINS)]);

  let hexes: HexTile[];
  let attempts = 0;
  do {
    if (++attempts > 10_000) throw new Error('Kon geen geldig bord genereren');
    const numbers = shuffle(rng, [...(large ? LARGE_NUMBERS : STANDARD_NUMBERS)]);
    let n = 0;
    hexes = terrains.map((terrain) => ({
      terrain,
      number: terrain === 'desert' ? null : numbers[n++]!,
    }));
  } while (hasAdjacentRedNumbers(hexes, graph));

  const portTypes = shuffle(rng, [...(large ? LARGE_PORTS : STANDARD_PORTS)]);
  const slots = large ? evenPortSlots(graph, LARGE_PORTS.length) : STANDARD_PORT_SLOTS;
  const ports = slots.map((slot, i) => ({
    edge: graph.coastalEdges[slot]!,
    type: portTypes[i]!,
  }));

  return { hexes, ports };
}
