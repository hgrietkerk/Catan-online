import { createGame, graphForBoard, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board, type Highlights } from '../src/components/Board';
import { RESOURCE_FX_COLOR } from '../src/game/fx';

const none: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
const state: GameState = createGame({ playerCount: 4, seed: 'haven' });
const board = (scene?: 'tilt' | 'flat') =>
  renderToStaticMarkup(<Board state={state} highlights={none} scene={scene} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />);
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;
const numbered = state.board.hexes.filter((h) => h.number !== null);

describe('ronde getalfiches met stippen', () => {
  it('elk fiche is rond: een rand en een crèmekleurig vlak, met het getal', () => {
    const html = board();
    expect(count(html, 'token')).toBe(numbered.length);
    expect(count(html, 'token-rim')).toBe(numbered.length);
    expect(count(html, 'token-disc')).toBe(numbered.length);
    expect(html).not.toMatch(/<rect[^>]*class="token-disc"/);
    expect(html).toMatch(/<circle[^>]*class="token-disc"/);
  });

  it('stippen: hoe vaker het getal valt, hoe meer (2 en 12 één, 6 en 8 vijf, in het rood)', () => {
    const html = board();
    const pips = numbered.reduce((sum, h) => sum + (6 - Math.abs(7 - h.number!)), 0);
    const red = numbered.filter((h) => h.number === 6 || h.number === 8);
    expect(count(html, 'pip') + count(html, 'pip red')).toBe(pips);
    expect(count(html, 'pip red')).toBe(red.length * 5);
    expect(count(html, 'token-number red')).toBe(red.length);
  });

  it('gekanteld: het fiche heeft dikte', () => {
    expect(count(board('tilt'), 'token-side')).toBe(numbered.length);
    expect(count(board('flat'), 'token-side')).toBe(0);
  });
});

describe('havens op steigers met bootjes', () => {
  const ports = state.board.ports;

  it('per haven twee houten steigers vanaf de hoeken naar een rond dek met meerpalen', () => {
    const html = board();
    expect(count(html, 'pier-pair')).toBe(ports.length);
    expect(count(html, 'pier')).toBe(ports.length * 2);
    expect(count(html, 'pier-seams')).toBe(ports.length * 2);
    expect(count(html, 'pier-deck')).toBe(ports.length);
    expect(count(html, 'pier-post')).toBe(ports.length * 3);
    // Het bordje ligt nog steeds boven op het dek.
    expect(count(html, 'port')).toBe(ports.length);
  });

  it('bij elke haven een bootje, met een wimpel in de kleur van de grondstof (wit bij 3:1)', () => {
    const html = board();
    expect(count(html, 'boat')).toBe(ports.length);
    expect(count(html, 'boat-wake')).toBe(ports.length);
    for (const port of ports) {
      const flag = port.type === 'generic' ? '#ffffff' : RESOURCE_FX_COLOR[port.type];
      expect(html).toContain(`fill="${flag}"`);
    }
  });

  it('gekanteld staan de bootjes rechtop, als staand stuk', () => {
    const html = board('tilt');
    expect(count(html, 'stand stand-boat')).toBe(ports.length);
    expect(count(html, 'boat')).toBe(0);
    // Het kielzog blijft plat op het water.
    expect(count(html, 'boat-wake')).toBe(ports.length);
  });

  it('het bootje ligt naast het dek, niet erop of op het land', () => {
    const graph = graphForBoard(state.board);
    const html = board();
    const boats = [...html.matchAll(/class="boat-wake" cx="([-\d.]+)" cy="([-\d.]+)"|cx="([-\d.]+)" cy="([-\d.]+)"[^>]*class="boat-wake"/g)].map((m) => ({
      x: Number(m[1] ?? m[3]),
      y: Number(m[2] ?? m[4]),
    }));
    expect(boats).toHaveLength(ports.length);
    const centers = graph.hexes.map((h) => ({ x: h.center.x * 60, y: h.center.y * 60 }));
    for (const b of boats) {
      // Ver genoeg van elk tegelmidden: in zee.
      const nearest = Math.min(...centers.map((c) => Math.hypot(c.x - b.x, c.y - b.y)));
      expect(nearest).toBeGreaterThan(60 * 0.95);
    }
  });
});
