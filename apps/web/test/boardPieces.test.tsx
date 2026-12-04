import { createGame, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board } from '../src/components/Board';

const empty = { vertices: new Set<number>(), edges: new Set<number>(), hexes: new Set<number>() };

function withPieces(): GameState {
  const s = createGame({ playerCount: 4, seed: 'stukken' });
  const vertices = [...s.vertices];
  const edges = [...s.edges];
  vertices[0] = { kind: 'settlement', owner: 0 };
  vertices[10] = { kind: 'city', owner: 1 };
  edges[0] = 0;
  return { ...s, vertices, edges };
}

const board = (scene?: 'tilt' | 'flat') =>
  renderToStaticMarkup(
    <Board state={withPieces()} highlights={empty} scene={scene} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />,
  );
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;

describe('plat bord: stukken die opvallen (gekozen uit de proef, voorheen B)', () => {
  it('een lichte rand om elke weg en elk huis, op het platte bord altijd', () => {
    for (const html of [board(), board('flat')]) {
      expect(count(html, 'road-halo')).toBe(1);
      expect(count(html, 'building-halo')).toBe(2);
    }
  });

  it('grotere huizen: een dorp is 1,7 × 15 eenheden breed', () => {
    // k = 0,25 × 60 = 15; de romp van een dorp is 1,7k = 25,5 breed.
    expect(board()).toContain('width="25.5" height="15"');
  });

  it('geen proefknoppen of proefweergaven meer: alleen het bord', () => {
    const html = board();
    expect(html.startsWith('<svg class="board"')).toBe(true);
    for (const gone of ['look-sand', 'look-pieces', 'look-calm', 'hex-frame', 'hex-mute']) expect(html).not.toContain(gone);
    expect(html).toContain('scale(0.93)');
  });

  it('gekanteld: geen rand, daar staan de stukken rechtop met hun eigen schaduw', () => {
    const html = board('tilt');
    expect(count(html, 'road-halo')).toBe(0);
    expect(count(html, 'building-halo')).toBe(0);
    expect(html).toContain('class="board tilted"');
  });
});
