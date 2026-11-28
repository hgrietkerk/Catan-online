import { describe, expect, it } from 'vitest';
import { longestRoadLength, resolveLongestRoad, totalPoints } from '../src/index.js';
import { act, actWithEvents, CENTER_HEX, give, graph, hexEdge, hexVertex, midGame } from './helpers.js';

const C = CENTER_HEX;
/** De rand die vanaf hoekpunt `corner` van de middelste tegel naar buiten loopt. */
const spoke = (corner: number) => {
  const v = hexVertex(C, corner);
  return graph.vertices[v]!.edges.find((e) => !graph.hexes[C]!.edges.includes(e))!;
};

describe('lengte langste route', () => {
  it('telt een rechte route', () => {
    const s = midGame();
    [0, 1, 2].forEach((i) => (s.edges[hexEdge(C, i)] = 0));
    expect(longestRoadLength(s, 0)).toBe(3);
    expect(longestRoadLength(s, 1)).toBe(0);
  });

  it('telt een gesloten ring van 6 volledig', () => {
    const s = midGame();
    for (let i = 0; i < 6; i++) s.edges[hexEdge(C, i)] = 0;
    expect(longestRoadLength(s, 0)).toBe(6);
  });

  it('kiest bij een vertakking de langste tak', () => {
    const s = midGame();
    [0, 1, 2, 3].forEach((i) => (s.edges[hexEdge(C, i)] = 0)); // pad van 4
    s.edges[spoke(1)] = 0; // zijtak aan hoekpunt 1
    expect(longestRoadLength(s, 0)).toBe(4);
    s.edges[spoke(3)] = 0; // zijtak aan hoekpunt 3: spoke1 → 1..3 → spoke3 = 4, of 0..4 = 4
    expect(longestRoadLength(s, 0)).toBe(4);
    s.edges[spoke(0)] = 0; // spoke0 + 0..4 = 5
    expect(longestRoadLength(s, 0)).toBe(5);
  });

  it('ring plus uitloper: 7', () => {
    const s = midGame();
    for (let i = 0; i < 6; i++) s.edges[hexEdge(C, i)] = 0;
    s.edges[spoke(0)] = 0;
    expect(longestRoadLength(s, 0)).toBe(7);
  });

  it('wordt onderbroken door een gebouw van een tegenstander, niet door een eigen gebouw', () => {
    const s = midGame();
    [0, 1, 2, 3, 4].forEach((i) => (s.edges[hexEdge(C, i)] = 0)); // hoekpunten 0..5
    s.vertices[hexVertex(C, 2)] = { owner: 0, kind: 'settlement' };
    expect(longestRoadLength(s, 0)).toBe(5);
    s.vertices[hexVertex(C, 2)] = { owner: 1, kind: 'settlement' };
    expect(longestRoadLength(s, 0)).toBe(3);
  });
});

describe('houder van de langste route', () => {
  it.each([
    { lengths: [4, 3, 0, 0], holder: null, expected: null, why: 'minder dan 5' },
    { lengths: [5, 3, 0, 0], holder: null, expected: 0, why: 'eerste met 5' },
    { lengths: [5, 5, 0, 0], holder: 0, expected: 0, why: 'gelijkspel: houder blijft' },
    { lengths: [5, 6, 0, 0], holder: 0, expected: 1, why: 'strikt langer neemt over' },
    { lengths: [4, 6, 6, 0], holder: 0, expected: null, why: 'houder doorbroken, gelijkspel anderen' },
    { lengths: [3, 4, 0, 0], holder: 0, expected: null, why: 'niemand meer ≥ 5' },
    { lengths: [4, 6, 5, 0], holder: 0, expected: 1, why: 'houder doorbroken, één duidelijke leider' },
  ])('$why', ({ lengths, holder, expected }) => {
    expect(resolveLongestRoad(lengths, holder)).toBe(expected);
  });

  it('wordt toegekend bij de 5e weg en verloren als een tegenstander de route doorbreekt', () => {
    let s = midGame();
    s.vertices[hexVertex(C, 0)] = { owner: 0, kind: 'settlement' };
    [0, 1, 2, 3].forEach((i) => (s.edges[hexEdge(C, i)] = 0));
    give(s, 0, { wood: 1, brick: 1 });
    const fifth = actWithEvents(s, 0, { type: 'placeRoad', edge: hexEdge(C, 4) });
    expect(fifth.state.longestRoadHolder).toBe(0);
    expect(fifth.events).toContainEqual({ type: 'longestRoadChanged', player: 0, length: 5 });
    expect(totalPoints(fifth.state, 0)).toBe(3);

    // Speler 1 komt via een zijweg bij hoekpunt 3 en bouwt daar een dorp.
    s = act(fifth.state, 0, { type: 'endTurn' });
    s.phase = 'main';
    s.hasRolled = true;
    s.edges[spoke(3)] = 1;
    give(s, 1, { wood: 1, brick: 1, wool: 1, grain: 1 });
    const broken = actWithEvents(s, 1, { type: 'placeSettlement', vertex: hexVertex(C, 3) });
    expect(longestRoadLength(broken.state, 0)).toBe(3);
    expect(broken.state.longestRoadHolder).toBeNull();
    expect(broken.events).toContainEqual({ type: 'longestRoadChanged', player: null, length: 0 });
  });
});
