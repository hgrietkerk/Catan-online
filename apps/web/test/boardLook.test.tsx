import { createGame, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board } from '../src/components/Board';
import { BoardLookPicker } from '../src/components/BoardLookPicker';
import { parseBoardLook, type BoardLook } from '../src/game/boardLook';

const empty = { vertices: new Set<number>(), edges: new Set<number>(), hexes: new Set<number>() };

function withPieces(): GameState {
  const s = createGame({ playerCount: 4, seed: 'look' });
  const vertices = [...s.vertices];
  const edges = [...s.edges];
  vertices[0] = { kind: 'settlement', owner: 0 };
  vertices[10] = { kind: 'city', owner: 1 };
  edges[0] = 0;
  return { ...s, vertices, edges };
}

const board = (look?: BoardLook) =>
  renderToStaticMarkup(
    <Board state={withPieces()} highlights={empty} look={look} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />,
  );
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;

describe('proef bordweergave (A, B, C)', () => {
  it('zonder keuze: het bord zoals het was', () => {
    const html = board();
    expect(html).toContain('class="board"');
    expect(count(html, 'hex-frame')).toBe(0);
    expect(count(html, 'road-halo')).toBe(0);
    expect(count(html, 'building-halo')).toBe(0);
    expect(count(html, 'hex-mute')).toBe(0);
    expect(html).toContain('scale(0.93)');
  });

  it('A: zandrand om elke tegel, patroon naar binnen', () => {
    const html = board({ sand: true });
    expect(html).toContain('class="board look-sand"');
    expect(count(html, 'hex-frame')).toBe(19);
    expect(html).toContain('scale(0.84)');
    expect(html).not.toContain('scale(0.93)');
  });

  it('B: lichte rand om wegen en huizen', () => {
    const html = board({ pieces: true });
    expect(html).toContain('look-pieces');
    expect(count(html, 'road-halo')).toBe(1);
    expect(count(html, 'building-halo')).toBe(2);
  });

  it('C: een waas over elke tegel; en alles samen kan ook', () => {
    expect(count(board({ calm: true }), 'hex-mute')).toBe(19);
    expect(board({ sand: true, pieces: true, calm: true })).toContain('class="board look-sand look-pieces look-calm"');
  });

  it('onthoudt alleen bekende keuzes', () => {
    expect(parseBoardLook({ sand: true, pieces: false, calm: 'ja', extra: true })).toEqual({ sand: true });
    expect(parseBoardLook(null)).toEqual({});
    expect(parseBoardLook('A')).toEqual({});
  });

  it('in het menu: drie knoppen A, B en C die los aan of uit gaan', () => {
    const html = renderToStaticMarkup(<BoardLookPicker look={{ pieces: true }} onChange={() => {}} />);
    expect(html).toContain('Bord <span>proef: wat leest het best?</span>');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="B: [^"]+"[^>]*><strong>B<\/strong><span>Stukken<\/span>/);
    expect(html).toContain('<strong>A</strong><span>Zandrand</span>');
    expect(html).toContain('<strong>C</strong><span>Rustig</span>');
  });
});
