import { createGame, graphForBoard, type GameState, type Terrain } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board, seaPolygon, TOKEN_R, type Highlights } from '../src/components/Board';
import { IslandLife, propsFor, sailSpots, surfFor } from '../src/components/IslandLife';

const S = 60;
const none: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
const state: GameState = createGame({ playerCount: 4, seed: 'levend' });
const graph = graphForBoard(state.board);
const terrains = state.board.hexes.map((h) => h.terrain);
const board = (scene?: 'tilt' | 'flat', mood?: 'dag' | 'nacht', highlights = none) =>
  renderToStaticMarkup(
    <Board state={state} highlights={highlights} scene={scene} mood={mood} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />,
  );
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;
const tiles = (t: Terrain) => terrains.filter((x) => x === t).length;

describe('het levende eiland: figuren per tegel', () => {
  it('bos: bomen; weide: schapen; akker: een molen en hooi; heuvels: een steenoven; bergen: toppen; woestijn: niets', () => {
    const kinds = (t: Terrain) => propsFor(t, 3, { x: 0, y: 0 }, S).map((p) => p.kind);
    expect(kinds('forest')).toEqual(['tree', 'tree', 'tree', 'tree', 'tree']);
    expect(kinds('pasture')).toEqual(['sheep', 'sheep']);
    expect(kinds('fields')).toEqual(['mill', 'hay', 'hay']);
    expect(kinds('hills')).toEqual(['kiln', 'mound']);
    expect(kinds('mountains')).toEqual(['peak', 'peak']);
    expect(kinds('desert')).toEqual([]);
  });

  it('de figuren staan naast het getalfiche, niet erop', () => {
    for (const t of ['forest', 'pasture', 'fields', 'hills', 'mountains'] as Terrain[]) {
      for (let id = 0; id < 19; id++) {
        for (const p of propsFor(t, id, { x: 0, y: 0 }, S)) {
          // Het fiche ligt op (0; 0,14) met straal 0,33: de voet van elke figuur ligt erbuiten.
          expect(Math.hypot(p.px / S, p.py / S - 0.14)).toBeGreaterThan(TOKEN_R);
        }
      }
    }
  });

  it('op het bord: zoveel figuren als de tegels vragen; alleen de grotere bomen wiegen', () => {
    const html = board();
    expect(count(html, 'life-tree')).toBe(tiles('forest') * 5);
    expect(count(html, 'sway')).toBe(tiles('forest') * 3);
    expect(count(html, 'life-sheep')).toBe(tiles('pasture') * 2);
    expect(count(html, 'graze')).toBe(tiles('pasture') * 2);
    expect(count(html, 'life-mill')).toBe(tiles('fields'));
    expect(count(html, 'spin')).toBe(tiles('fields'));
    expect(count(html, 'life-kiln')).toBe(tiles('hills'));
    // Drie rookwolkjes per oven, elk op een eigen moment.
    expect(count(html, 'puff')).toBe(tiles('hills') * 3);
    expect(count(html, 'life-peak')).toBe(tiles('mountains') * 2);
  });

  it('elke keer hetzelfde eiland (vast per tegel, geen toeval)', () => {
    expect(board()).toBe(board());
  });

  it('puur decoratie: verborgen voor schermlezers, op het land onder de fiches', () => {
    const html = board();
    expect(html).toContain('<g class="life" aria-hidden="true">');
    expect(html.indexOf('class="life"')).toBeLessThan(html.indexOf('class="tokens"'));
    // Gekanteld blijft het leven plat op de tegels liggen.
    expect(count(board('tilt'), 'life-tree')).toBe(tiles('forest') * 5);
  });

  it("'s nachts brandt er licht in de molen (geel venster)", () => {
    const html = board('flat', 'nacht');
    expect(html).toContain('class="board mood-nacht"');
    expect(count(html, 'mill-window')).toBe(tiles('fields'));
  });
});

describe('branding langs de kust', () => {
  const ports = new Set(state.board.ports.map((p) => p.edge));

  it('bij elke kustrand een golfje, behalve waar een haven ligt', () => {
    const surf = surfFor(graph, ports, S);
    expect(surf).toHaveLength(graph.coastalEdges.length - ports.size);
    expect(count(board(), 'surf')).toBe(surf.length);
    for (const s of surf) expect(ports.has(s.id)).toBe(false);
  });

  it('het golfje rolt vanuit zee naar het strand: zijn +y wijst van het eiland af', () => {
    for (const s of surfFor(graph, ports, S)) {
      const edge = graph.edges[s.id]!;
      const hex = graph.hexes[edge.hexes[0]!]!.center;
      const out = { x: s.x / S - hex.x, y: s.y / S - hex.y };
      const len = Math.hypot(out.x, out.y);
      const rad = (s.deg * Math.PI) / 180;
      // rotate(deg) draait (0, 1) naar (−sin, cos).
      const dot = (-Math.sin(rad) * out.x + Math.cos(rad) * out.y) / len;
      expect(dot).toBeGreaterThan(0.99);
    }
  });

  it('IslandLife los: zonder kust geen branding, zonder tegels geen figuren', () => {
    const html = renderToStaticMarkup(
      <svg>
        <IslandLife graph={graph} terrains={terrains.map(() => 'desert' as Terrain)} portEdges={graph.coastalEdges} unit={S} />
      </svg>,
    );
    expect(count(html, 'surf')).toBe(0);
    expect(html).not.toContain('life-');
  });
});

describe('zeilbootjes in open zee', () => {
  const sea = seaPolygon(graph.vertices.map((v) => v.position)).map((p) => ({ x: p.x * S, y: p.y * S }));

  it('twee, in zee, ver van het land en van de havens', () => {
    const avoid = [{ x: 0, y: -300 }];
    const spots = sailSpots(sea, avoid);
    expect(spots).toHaveLength(2);
    const centers = graph.hexes.map((h) => ({ x: h.center.x * S, y: h.center.y * S }));
    for (const p of spots) {
      expect(Math.min(...centers.map((c) => Math.hypot(c.x - p.x, c.y - p.y)))).toBeGreaterThan(S * 1.4);
      expect(Math.hypot(p.x - avoid[0]!.x, p.y - avoid[0]!.y)).toBeGreaterThan(S * 2);
    }
    // Binnen de rand van de zee (het tekenvlak).
    const xs = sea.map((c) => c.x);
    const ys = sea.map((c) => c.y);
    for (const p of spots) {
      expect(p.x).toBeGreaterThan(Math.min(...xs));
      expect(p.x).toBeLessThan(Math.max(...xs));
      expect(p.y).toBeGreaterThan(Math.min(...ys));
      expect(p.y).toBeLessThan(Math.max(...ys));
    }
  });

  it('plat: varende bootjes met een rode wimpel; gekanteld: staande stukken die varen', () => {
    const flat = board();
    expect(count(flat, 'sail')).toBe(2);
    expect(flat).toContain('fill="#e04f3a"');
    const tilt = board('tilt');
    expect(count(tilt, 'stand stand-boat sail')).toBe(2);
  });
});

describe('getalfiches en bouwplekken', () => {
  it('het getalfiche is wat groter (straal 0,33 tegel)', () => {
    const html = board();
    expect(html).toMatch(new RegExp(`r="${(S * TOKEN_R).toFixed(1)}" class="token-rim"`));
  });

  it('de gele gloed om een bouwplek is kleiner dan de vangplek', () => {
    const html = board('flat', 'dag', { vertices: new Set([0]), edges: new Set(), hexes: new Set() });
    const glow = Number(html.match(/r="([\d.]+)" class="vertex-glow"/)![1]);
    const hit = Number(html.match(/r="([\d.]+)" class="vertex-hit"/)![1]);
    expect(glow).toBeLessThanOrEqual(S * 0.18);
    expect(glow).toBeLessThan(hit / 2);
  });
});
