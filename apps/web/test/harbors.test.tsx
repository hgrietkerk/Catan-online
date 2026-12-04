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

  /** Havenbordjes en bootjes (kielzog) uit de tekening, in pixels. */
  const discs = (html: string) =>
    [...html.matchAll(/<circle cx="([-\d.e]+)" cy="([-\d.e]+)" r="[\d.]+" class="port-disc"/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  /** Het kielzog van de havenbootjes (de zeilbootjes tekenen het hunne rond hun eigen midden). */
  const wakes = (html: string) =>
    [...html.matchAll(/<ellipse cx="([-\d.e]+)" cy="([-\d.e]+)" rx="18" ry="[\d.]+" class="boat-wake"/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  const sailing = (html: string) =>
    [...html.matchAll(/<g transform="translate\(([-\d.]+) ([-\d.]+)\)"><g class="sail"/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 60 * 0.8;
  const harborBoats = Math.floor(ports.length / 2);

  it('om en om ligt er bij een haven een bootje, rond het eiland geteld', () => {
    const html = board();
    const badges = discs(html);
    expect(badges).toHaveLength(ports.length);
    const boats = wakes(html).filter((w) => badges.some((d) => near(d, w)));
    expect(boats).toHaveLength(harborBoats);
    // Rond het eiland (vanaf boven, met de klok mee): niet, wel, niet, wel … nooit twee naast elkaar.
    const ring = [...badges].sort((p, q) => (Math.atan2(p.y, p.x) + Math.PI * 2.5) % (Math.PI * 2) - (Math.atan2(q.y, q.x) + Math.PI * 2.5) % (Math.PI * 2));
    expect(ring.map((d) => boats.some((b) => near(d, b)))).toEqual(ring.map((_, k) => k % 2 === 1));
  });

  it('het havenbootje heeft een wimpel in de kleur van de grondstof (wit bij 3:1); de zeilbootjes een rode', () => {
    const html = board();
    // Havenbootjes plus de twee zeilbootjes in open zee.
    expect(count(html, 'boat')).toBe(harborBoats + 2);
    expect(count(html, 'boat-wake')).toBe(harborBoats + 2);
    expect(html.match(/<path d="M 0\.3 -21\.6[^>]*fill="([^"]+)"/g)).toHaveLength(harborBoats + 2);
    const flags = new Set([...html.matchAll(/<path d="M 0\.3 -21\.6[^>]*fill="([^"]+)"/g)].map((m) => m[1]));
    const allowed = new Set(['#e04f3a', '#ffffff', ...Object.values(RESOURCE_FX_COLOR)]);
    for (const f of flags) expect(allowed.has(f!)).toBe(true);
    expect(flags.has('#e04f3a')).toBe(true);
  });

  it('gekanteld staan de bootjes rechtop, als staand stuk', () => {
    const html = board('tilt');
    expect(count(html, 'stand stand-boat')).toBe(harborBoats);
    expect(count(html, 'stand stand-boat sail')).toBe(2);
    expect(count(html, 'boat')).toBe(0);
    // Het kielzog van de havenbootjes blijft plat op het water.
    expect(count(html, 'boat-wake')).toBe(harborBoats);
  });

  it('alle bootjes liggen in zee, niet op het land', () => {
    const graph = graphForBoard(state.board);
    const html = board();
    const boats = [...wakes(html), ...sailing(html)];
    expect(boats).toHaveLength(harborBoats + 2);
    const centers = graph.hexes.map((h) => ({ x: h.center.x * 60, y: h.center.y * 60 }));
    for (const b of boats) {
      // Ver genoeg van elk tegelmidden: in zee.
      const nearest = Math.min(...centers.map((c) => Math.hypot(c.x - b.x, c.y - b.y)));
      expect(nearest).toBeGreaterThan(60 * 0.95);
    }
  });
});
