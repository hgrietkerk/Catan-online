import { describe, expect, it } from 'vitest';
import {
  generateBoard,
  hasAdjacentRedNumbers,
  seedRng,
  STANDARD_GRAPH as g,
  STANDARD_NUMBERS,
  STANDARD_TERRAINS,
} from '../src/index.js';
import { CENTER_HEX, fixedBoard } from './helpers.js';

describe('bordgraaf', () => {
  it('heeft 19 tegels, 54 hoekpunten, 72 randen en 30 kustranden', () => {
    expect(g.hexes).toHaveLength(19);
    expect(g.vertices).toHaveLength(54);
    expect(g.edges).toHaveLength(72);
    expect(g.coastalEdges).toHaveLength(30);
  });

  it('elk hoekpunt grenst aan 1-3 tegels en heeft 2-3 buren', () => {
    for (const v of g.vertices) {
      expect(v.hexes.length).toBeGreaterThanOrEqual(1);
      expect(v.hexes.length).toBeLessThanOrEqual(3);
      expect(v.neighbors.length).toBe(v.edges.length);
      expect([2, 3]).toContain(v.neighbors.length);
    }
  });

  it('elke tegel heeft 6 unieke hoekpunten en randen; de middelste tegel heeft 6 buren', () => {
    for (const h of g.hexes) {
      expect(new Set(h.vertices).size).toBe(6);
      expect(new Set(h.edges).size).toBe(6);
      h.edges.forEach((e, i) => {
        expect([...g.edges[e]!.vertices].sort()).toEqual([h.vertices[i]!, h.vertices[(i + 1) % 6]!].sort());
      });
    }
    expect(g.hexes[CENTER_HEX]!.neighbors).toHaveLength(6);
    expect(g.hexes[CENTER_HEX]!.coord).toEqual({ q: 0, r: 0 });
  });

  it('buurrelaties zijn symmetrisch', () => {
    for (const v of g.vertices) for (const n of v.neighbors) expect(g.vertices[n]!.neighbors).toContain(v.id);
    for (const h of g.hexes) for (const n of h.neighbors) expect(g.hexes[n]!.neighbors).toContain(h.id);
  });
});

describe('bordgenerator', () => {
  it('gebruikt precies de standaardterreinen en -nummers', () => {
    const board = generateBoard(seedRng(1));
    expect(board.hexes.map((h) => h.terrain).sort()).toEqual([...STANDARD_TERRAINS].sort());
    const numbers = board.hexes.map((h) => h.number).filter((n): n is number => n !== null);
    expect(numbers.sort((a, b) => a - b)).toEqual([...STANDARD_NUMBERS].sort((a, b) => a - b));
    const desert = board.hexes.find((h) => h.terrain === 'desert')!;
    expect(desert.number).toBeNull();
  });

  it('legt nooit 6 en 8 naast elkaar', () => {
    for (let seed = 0; seed < 300; seed++) {
      expect(hasAdjacentRedNumbers(generateBoard(seedRng(seed)).hexes)).toBe(false);
    }
  });

  it('plaatst 9 havens die geen hoekpunt delen', () => {
    const board = generateBoard(seedRng('havens'));
    expect(board.ports).toHaveLength(9);
    expect(board.ports.filter((p) => p.type === 'generic')).toHaveLength(4);
    const vertices = board.ports.flatMap((p) => g.edges[p.edge]!.vertices);
    expect(new Set(vertices).size).toBe(18);
    for (const p of board.ports) expect(g.coastalEdges).toContain(p.edge);
  });

  it('is deterministisch per seed', () => {
    expect(generateBoard(seedRng('a'))).toEqual(generateBoard(seedRng('a')));
    expect(generateBoard(seedRng('a'))).not.toEqual(generateBoard(seedRng('b')));
  });

  it('het testbord is zelf ook geldig', () => {
    expect(hasAdjacentRedNumbers(fixedBoard().hexes)).toBe(false);
  });
});
