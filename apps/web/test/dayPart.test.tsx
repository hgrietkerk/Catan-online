import { createGame, graphForBoard, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board, type Highlights } from '../src/components/Board';
import { MoodPicker } from '../src/components/MoodPicker';
import { dayPartAt, loadMood, MOOD_CHOICES, nextDayPartChange, type DayPart } from '../src/game/dayPart';

const at = (h: number, m = 0) => new Date(2026, 11, 4, h, m);
const none: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };

/** Twee dorpen en een stad, zodat er lampen branden. */
function withPieces(): GameState {
  const s = createGame({ playerCount: 4, seed: 'avond' });
  const graph = graphForBoard(s.board);
  const vertices = [...s.vertices];
  const picks = [0, 10, 20].map((n) => graph.vertices[n]!.id);
  vertices[picks[0]!] = { kind: 'settlement', owner: 0 };
  vertices[picks[1]!] = { kind: 'settlement', owner: 1 };
  vertices[picks[2]!] = { kind: 'city', owner: 2 };
  return { ...s, vertices };
}

const state = withPieces();
const board = (mood?: DayPart, opts: { scene?: 'tilt' | 'flat'; highlights?: Highlights } = {}) =>
  renderToStaticMarkup(
    <Board
      state={state}
      highlights={opts.highlights ?? none}
      scene={opts.scene}
      mood={mood}
      onVertex={() => {}}
      onEdge={() => {}}
      onHex={() => {}}
    />,
  );
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;

describe('dagdelen: de klok', () => {
  it('dag van 6 tot 18 uur, schemer van 18 tot 23 uur, nacht van 23 tot 6 uur', () => {
    expect(dayPartAt(at(5, 59))).toBe('nacht');
    expect(dayPartAt(at(6, 0))).toBe('dag');
    expect(dayPartAt(at(12, 30))).toBe('dag');
    expect(dayPartAt(at(17, 59))).toBe('dag');
    expect(dayPartAt(at(18, 0))).toBe('schemer');
    expect(dayPartAt(at(22, 0))).toBe('schemer');
    expect(dayPartAt(at(22, 59))).toBe('schemer');
    expect(dayPartAt(at(23, 0))).toBe('nacht');
    expect(dayPartAt(at(0, 0))).toBe('nacht');
  });

  it('weet wanneer het volgende dagdeel begint (ook over middernacht)', () => {
    expect(nextDayPartChange(at(10, 30))).toEqual(at(18));
    expect(nextDayPartChange(at(18, 0))).toEqual(at(23));
    expect(nextDayPartChange(at(22, 30))).toEqual(at(23));
    expect(nextDayPartChange(at(3, 0))).toEqual(at(6));
    expect(nextDayPartChange(at(23, 15))).toEqual(new Date(2026, 11, 5, 6, 0));
  });

  it('standaard volgt het eiland de klok (ook zonder opslag)', () => {
    expect(loadMood()).toBe('klok');
    expect(MOOD_CHOICES.map((c) => c.label)).toEqual(['Klok', 'Dag', 'Schemer', 'Nacht']);
  });
});

describe('dagdelen: het bord', () => {
  it('overdag zoals altijd: geen filter, geen lichtjes; het eiland ligt in open zee', () => {
    const html = board('dag');
    expect(html.startsWith('<svg class="board"')).toBe(true);
    expect(html).not.toContain('eil-mood');
    expect(html).not.toContain('mood-lights');
    // Geen zeeframe meer, wel ondiep water rond de kust.
    expect(html).not.toContain('class="sea"');
    expect(count(html, 'shallows')).toBe(1);
    expect(html).toBe(board());
  });

  it('bij schemer: een kleurfilter op zee en land en een lage zon, alleen op het eiland', () => {
    const html = board('schemer');
    expect(html.startsWith('<svg class="board mood-schemer"')).toBe(true);
    expect(html).toContain('<g class="ground" filter="url(#eil-mood)">');
    expect(html).toContain('id="eil-sun"');
    expect(html).toMatch(/clip-path="url\(#eil-island\)" class="mood-sun"/);
    expect(html).not.toContain('class="mood-lamp"');
  });

  it("'s nachts: een lamp bij elk huis en elke haven, vuurvliegjes alleen in het bos", () => {
    const html = board('nacht');
    expect(html.startsWith('<svg class="board mood-nacht"')).toBe(true);
    const buildings = state.vertices.filter(Boolean).length;
    expect(count(html, 'mood-lamp')).toBe(buildings + state.board.ports.length);
    const forests = state.board.hexes.filter((h) => h.terrain === 'forest').length;
    expect(count(html, 'firefly')).toBe(forests * 4);
  });

  it('getallen, havenbordjes en keuzes liggen boven het filter: ze blijven goed leesbaar', () => {
    const html = board('nacht', { highlights: { ...none, hexes: new Set([4]) } });
    const groundEnd = html.indexOf('class="mood-lights"');
    expect(groundEnd).toBeGreaterThan(html.indexOf('class="ground"'));
    expect(html.indexOf('class="port"')).toBeGreaterThan(groundEnd);
    expect(html.indexOf('class="tokens"')).toBeGreaterThan(groundEnd);
    expect(html.indexOf('class="hex-highlight"')).toBeGreaterThan(html.indexOf('class="tokens"'));
    // De steigers horen bij het land en kleuren wel mee.
    expect(html.indexOf('class="pier-pair"')).toBeLessThan(groundEnd);
  });

  it('gekanteld: de scène weet het dagdeel ook (ramen en deuren van staande stukken)', () => {
    const html = board('nacht', { scene: 'tilt' });
    expect(html).toContain('class="board-scene tilted mood-nacht"');
    expect(html).toContain('class="stand-door"');
    expect(html).toContain('class="stand-window"');
  });
});

describe('dagdelen: de keuze in het menu', () => {
  it('klok: vier knoppen, wat het nu is en de tijden', () => {
    const html = renderToStaticMarkup(<MoodPicker choice="klok" part="nacht" onChange={() => {}} />);
    expect(html).toContain('aria-label="Sfeer op het eiland"');
    expect(html).toContain('nu nacht');
    expect(html).toContain('<button type="button" aria-pressed="true" title="Volgt de klok: dag 6–18 uur');
    expect(html).toContain('Dag 6–18 uur, schemer 18–23 uur, nacht 23–6 uur.');
    expect(html.split('<button').length - 1).toBe(4);
  });

  it('een vaste keuze: geen klokuitleg', () => {
    const html = renderToStaticMarkup(<MoodPicker choice="schemer" part="schemer" onChange={() => {}} />);
    expect(html).not.toContain('nu schemer');
    expect(html).not.toContain('menu-mood-note');
    expect(html).toContain('<button type="button" aria-pressed="true">Schemer</button>');
  });
});
