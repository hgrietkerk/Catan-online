import { createGame, graphForBoard, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board, ROBBER_AT, TOKEN_R, TOKEN_Y, type Highlights } from '../src/components/Board';
import { castPoints, PIECE_SCALE, RobberArt } from '../src/components/TiltPieces';

const S = 60;
const none: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
const base: GameState = createGame({ playerCount: 4, seed: 'struikrover' });
// De rover op een tegel met een getal, zodat het fiche er ook ligt.
const numbered = base.board.hexes.findIndex((h) => h.number !== null);
const state: GameState = { ...base, robber: numbered };
const board = (scene?: 'tilt' | 'flat') =>
  renderToStaticMarkup(<Board state={state} highlights={none} scene={scene} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />);
const art = renderToStaticMarkup(
  <svg>
    <RobberArt />
  </svg>,
);

/** Alle getallen (x, y) uit de paden, lijnen en cirkels van de tekening. */
function extents(html: string) {
  const nums = (re: RegExp) => [...html.matchAll(re)].map((m) => Number(m[1]));
  const xs = [...nums(/\b(?:cx|x1|x2)="([-\d.]+)"/g)];
  const ys = [...nums(/\b(?:cy|y1|y2)="([-\d.]+)"/g)];
  for (const d of html.matchAll(/ d="([^"]+)"/g)) {
    const n = d[1]!.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    for (let i = 0; i + 1 < n.length; i += 2) {
      xs.push(n[i]!);
      ys.push(n[i + 1]!);
    }
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe('de rover als struikrover', () => {
  it('een eigen tekening: steek, kraag, lange jas met knopen en een houten staf', () => {
    expect(art).toContain('class="robber-art"');
    // Een rij knopen op de jas.
    expect(art.split('fill="#a3a3ad"').length - 1).toBe(5);
    // De staf: hout met een donkere rand.
    expect(art).toContain('stroke="#c08f55"');
    expect(art).toContain('stroke="#5b3a1a"');
    // Een witte rand, zodat hij op elk land te zien is.
    expect(art).toContain('fill="#f5f5f5" stroke="#f5f5f5"');
  });

  it('iets groter dan de oude pion (die was 0,54 tegel hoog)', () => {
    const { top, bottom } = extents(art);
    const height = ((bottom - top) * PIECE_SCALE) / S;
    expect(height).toBeGreaterThan(0.54 * 1.2);
    expect(height).toBeLessThan(0.54 * 1.5);
    // De voeten staan op y = 0.
    expect(bottom).toBeLessThan(1);
  });

  it('plat: dezelfde tekening, op het getalfiche en iets naar rechts (zoals de pion in het echt)', () => {
    const html = board('flat');
    expect(html).toContain('aria-label="Rover"');
    expect(html).toContain(`transform="translate(${S * ROBBER_AT.x} ${S * ROBBER_AT.y}) scale(${PIECE_SCALE})"`);
    expect(html.split('class="robber-art"').length - 1).toBe(1);
    // Hij staat over het fiche heen: zijn voeten bij de onderrand, zijn lijf ter hoogte van het cijfer op het fiche …
    expect(ROBBER_AT.y).toBeGreaterThan(TOKEN_Y);
    expect(ROBBER_AT.y).toBeLessThan(TOKEN_Y + TOKEN_R);
    expect(ROBBER_AT.x).toBeLessThan(TOKEN_R);
    // … rechts van het midden, zodat het cijfer leesbaar blijft: de jas begint pas rechts van het midden.
    const { left } = extents(art.slice(art.indexOf('fill="#1d1d23"')));
    expect(ROBBER_AT.x + (left * PIECE_SCALE) / S).toBeGreaterThan(0);
  });

  it('gekanteld: staat rechtop met dezelfde tekening en een schaduw die bij het silhouet past', () => {
    const html = board('tilt');
    expect(html).not.toContain('class="robber"');
    expect(html).toMatch(/class="stand stand-robber robber-stand"[^]*?class="robber-art"/);
    // De schaduw valt naar rechtsvoor en is zo hoog als de figuur met steek en staf.
    const pts = castPoints('robber', 0, 0)
      .split(' ')
      .map((p) => p.split(',').map(Number) as [number, number]);
    expect(Math.max(...pts.map(([, y]) => y))).toBeCloseTo(34 * 0.5 * PIECE_SCALE, 0);
    expect(Math.min(...pts.map(([x]) => x))).toBeLessThan(0);
  });

  it('de rover verplaatst zich als één geheel (er staat er altijd maar één)', () => {
    const graph = graphForBoard(state.board);
    expect(graph.hexes[state.robber]).toBeDefined();
    expect(board('flat').split('aria-label="Rover"').length - 1).toBe(1);
    expect(board('tilt').split('stand-robber').length - 1).toBe(1);
  });
});
