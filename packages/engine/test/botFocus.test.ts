import { describe, expect, it } from 'vitest';
import {
  chooseBotAction,
  createRandom,
  getGraph,
  nearWinCutoffFor,
  nearWinnerFree,
  publicPoints,
  type BotLevel,
  type GameState,
} from '../src/index.js';
import { act, give, hexVertex, midGame } from './helpers.js';

const SHARP: BotLevel[] = ['normal', 'hard', 'ultra'];

/** Raakt de rover op `hex` speler `q`? */
const hits = (s: GameState, hex: number, q: number) => getGraph(s).hexes[hex]!.vertices.some((v) => s.vertices[v]?.owner === q);

/**
 * Speler 0 (de bot) moet de rover verzetten. Speler 2 heeft twee steden aan de 6 van het gebergte (veel opbrengst);
 * speler 1 heeft `points` punten in steden aan de 2 van het bos linksonder (weinig opbrengst).
 */
function robberChoice(points: number) {
  const s = midGame();
  s.phase = 'moveRobber';
  s.vertices[hexVertex(4, 0)] = { owner: 2, kind: 'city' };
  s.vertices[hexVertex(4, 3)] = { owner: 2, kind: 'city' };
  give(s, 2, { wood: 2 });
  const corners = [3, 4, 2, 5].slice(0, Math.ceil(points / 2));
  corners.forEach(
    (c, i) => (s.vertices[hexVertex(16, c)] = { owner: 1, kind: i === corners.length - 1 && points % 2 ? 'settlement' : 'city' }),
  );
  give(s, 1, { wool: 1 });
  expect(publicPoints(s, 1)).toBe(points);
  return s;
}

describe('bots en wie bijna wint', () => {
  it('de grens: normaal vanaf 8 van de 10 punten, moeilijk en ultra vanaf 7, makkelijk let er niet op', () => {
    expect(nearWinCutoffFor('normal', 10)).toBe(8);
    expect(nearWinCutoffFor('hard', 10)).toBe(7);
    expect(nearWinCutoffFor('ultra', 10)).toBe(7);
    expect(nearWinCutoffFor('easy', 10)).toBeNull();
    expect(nearWinCutoffFor('hard', 12)).toBe(9);
  });

  it('wint niemand bijna, dan gaat de rover naar de tegel die het meest oplevert', () => {
    const s = robberChoice(2);
    for (const level of SHARP) {
      const action = chooseBotAction(s, 0, createRandom(1), level) as { type: string; hex: number };
      expect(action.type, level).toBe('moveRobber');
      expect(hits(s, action.hex, 2), level).toBe(true);
    }
  });

  it('wint iemand bijna, dan krijgt die de rover, ook op een slechte tegel', () => {
    const s = robberChoice(8);
    for (const level of SHARP) {
      const action = chooseBotAction(s, 0, createRandom(1), level) as { type: string; hex: number };
      expect(hits(s, action.hex, 1), level).toBe(true);
    }
  });

  it('en ze spelen er een ridder voor als de rover nog niet bij hem staat', () => {
    const s = robberChoice(8);
    s.phase = 'roll';
    s.hasRolled = false;
    s.dice = null;
    s.robber = 9; // de woestijn
    s.players[0]!.devCards.push({ type: 'knight', boughtOnTurn: 0 });
    expect(nearWinnerFree(s, 0, 'normal')).toBe(true);
    for (const level of SHARP) expect(chooseBotAction(s, 0, createRandom(1), level), level).toEqual({ type: 'playKnight' });
    // Staat hij er al: gewoon gooien (normaal: ridder alleen als het ook iets anders oplevert).
    const blocked = structuredClone(s);
    blocked.robber = 16;
    expect(nearWinnerFree(blocked, 0, 'normal')).toBe(false);
    expect(chooseBotAction(blocked, 0, createRandom(1), 'normal')).toEqual({ type: 'rollDice' });
  });

  it('stelen van wie bijna wint, ook als een ander meer kaarten heeft (ook ultra)', () => {
    const s = robberChoice(8);
    // Rover op de tegel waar speler 1 en een buurman met een volle hand allebei staan.
    s.robber = 16;
    const neighbour = getGraph(s).hexes[16]!.vertices.find((v) => s.vertices[v] === null)!;
    s.vertices[neighbour] = { owner: 3, kind: 'city' };
    s.vertices[hexVertex(0, 0)] = { owner: 3, kind: 'city' };
    s.vertices[hexVertex(1, 0)] = { owner: 3, kind: 'settlement' };
    give(s, 3, { wood: 4, brick: 4, ore: 3 });
    s.phase = 'steal';
    for (const level of SHARP) expect(chooseBotAction(s, 0, createRandom(1), level), level).toMatchObject({ type: 'steal', victim: 1 });
  });
});

describe('stelen', () => {
  /** Rover op de 6 van het gebergte, met Bram (1) en Cem (2) eraan; Cem heeft veel meer kaarten. */
  function stealChoice(bramPoints: number) {
    const s = midGame();
    s.phase = 'steal';
    s.robber = 4;
    s.vertices[hexVertex(4, 0)] = { owner: 1, kind: bramPoints >= 2 ? 'city' : 'settlement' };
    s.vertices[hexVertex(4, 3)] = { owner: 2, kind: 'settlement' };
    give(s, 1, { wood: 1 });
    give(s, 2, { wood: 3, brick: 3, ore: 3 });
    return s;
  }

  it('van wie de meeste punten heeft, ook als een ander meer kaarten heeft', () => {
    const s = stealChoice(2);
    for (const level of SHARP) {
      for (let seed = 1; seed <= 20; seed++) {
        expect(chooseBotAction(s, 0, createRandom(seed), level), level).toMatchObject({ type: 'steal', victim: 1 });
      }
    }
  });

  it('bij gelijke punten willekeurig, niet steeds van wie de meeste kaarten heeft', () => {
    const s = stealChoice(1);
    for (const level of SHARP) {
      const victims = new Set<number>();
      for (let seed = 1; seed <= 40; seed++) victims.add((chooseBotAction(s, 0, createRandom(seed), level) as { victim: number }).victim);
      expect([...victims].sort(), level).toEqual([1, 2]);
    }
  });
});

describe('ruimhartiger ruilen', () => {
  /** Bram (1) spaart voor een stad (2 erts en 1 graan, mist 1 erts) en heeft 2 baksteen over. Anna biedt wol voor baksteen. */
  function woolForBrick() {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    give(s, 1, { ore: 2, grain: 1, brick: 2 });
    give(s, 0, { wool: 1 });
    return act(s, 0, { type: 'offerTrade', give: { wool: 1 }, receive: { brick: 1 }, to: [1] });
  }

  it('zeggen ja op een eerlijke 1-op-1-ruil die helpt voor een ander gebouw (hier een ontwikkelingskaart)', () => {
    const s = woolForBrick();
    for (const level of SHARP) {
      expect(chooseBotAction(s, 1, createRandom(1), level), level).toMatchObject({ type: 'respondTrade', accept: true });
    }
  });

  it('maar niet als ze ervoor iets weggeven wat ze zelf nodig hebben', () => {
    const s = midGame();
    s.vertices[hexVertex(10, 0)] = { owner: 1, kind: 'settlement' };
    give(s, 1, { ore: 2, grain: 1 });
    give(s, 0, { wool: 1 });
    const offer = act(s, 0, { type: 'offerTrade', give: { wool: 1 }, receive: { grain: 1 }, to: [1] });
    for (const level of SHARP) {
      expect(chooseBotAction(offer, 1, createRandom(1), level), level).not.toMatchObject({ type: 'respondTrade', accept: true });
    }
  });
});
