import { createGame, type GameEvent, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board } from '../src/components/Board';
import { BuildFilm, FilmHouse } from '../src/components/BuildFilm';
import { FilmDirector } from '../src/game/buildFilm';

const state = createGame({ playerCount: 4, seed: 'filmpje' });
const board = { board: state.board, robber: state.robber, vertices: state.vertices, phase: 'main' as GameState['phase'] };
const rolled: GameEvent = { type: 'diceRolled', player: 1, dice: [3, 4] };
const history: GameEvent[] = Array.from({ length: 10 }, () => rolled);
const names = ['Hans', 'Bot Bram', 'Bot Cas', 'Bot Dirk'];
const count = (html: string, needle: string) => html.split(needle).length - 1;

function film(added: GameEvent, opts: { still?: boolean } = {}) {
  const director = new FilmDirector(() => 0);
  director.still = opts.still ?? false;
  const events = [...history, added];
  director.plan(events, history.length, board);
  return { director, events };
}

const render = (director: FilmDirector, events: GameEvent[], me: number | null) =>
  renderToStaticMarkup(<BuildFilm director={director} events={events} board={board} stage={{ current: null }} names={names} me={me} />);

describe('bouwfilmpje: de tekening', () => {
  it('dorp: paaltjes, fundering, geraamte, muren, dak, deur en een hamer, elk op zijn moment', () => {
    const html = renderToStaticMarkup(<FilmHouse piece="settlement" color="#2f6fb3" flip={false} />);
    expect(html).toContain('film-art film-settlement');
    expect(count(html, 'class="fp ')).toBeGreaterThanOrEqual(12);
    expect(html).toContain('--at:');
    expect(html).toContain('film-hammer');
    expect(html).toContain('#2f6fb3');
    expect(html).not.toContain('scale(-1 1)');
  });

  it('stad: steigers, toren, vlag; rechts van het midden gespiegeld zoals het staande stuk', () => {
    const html = renderToStaticMarkup(<FilmHouse piece="city" color="#c0392b" flip />);
    expect(html).toContain('film-art film-city');
    expect(html).toContain('film-flag');
    expect(html).toContain('fp-drop');
    expect(html).toContain('scale(-1 1)');
  });
});

describe('bouwfilmpje: in beeld', () => {
  it('zonder filmpje niets', () => {
    expect(render(new FilmDirector(() => 0), history, 0)).toBe('');
  });

  it('verminderde beweging: een kaartje met wie er bouwt, tik om te sluiten', () => {
    const mine = film({ type: 'settlementPlaced', player: 0, vertex: 3 }, { still: true });
    const html = render(mine.director, mine.events, 0);
    expect(html).toContain('film still');
    expect(html).toContain('Jij bouwt een dorp');
    expect(html).toContain('Tik om te sluiten');

    const theirs = film({ type: 'cityBuilt', player: 1, vertex: 3 }, { still: true });
    expect(render(theirs.director, theirs.events, 0)).toContain('Bot Bram bouwt een stad');
    expect(render(theirs.director, theirs.events, null)).toContain('Bot Bram bouwt een stad');
  });

  it('het zoomfilmpje verschijnt pas als het bord gemeten is (in de browser)', () => {
    const { director, events } = film({ type: 'settlementPlaced', player: 0, vertex: 3 });
    expect(director.current()).not.toBeNull();
    expect(render(director, events, 0)).toBe('');
  });

  it('het echte stuk is onzichtbaar zolang het filmpje het nog bouwt', () => {
    const vertices = [...state.vertices];
    vertices[3] = { kind: 'settlement', owner: 0 };
    vertices[8] = { kind: 'city', owner: 1 };
    const s = { ...state, vertices };
    const empty = { vertices: new Set<number>(), edges: new Set<number>(), hexes: new Set<number>() };
    for (const scene of [undefined, 'tilt', 'flat'] as const) {
      const html = (hidden: number | null) =>
        renderToStaticMarkup(
          <Board state={s} highlights={empty} scene={scene} filmHidden={hidden} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />,
        );
      expect(count(html(null), 'film-hidden')).toBe(0);
      expect(count(html(3), 'film-hidden')).toBeGreaterThanOrEqual(1);
      expect(count(html(8), 'film-hidden')).toBe(count(html(3), 'film-hidden'));
    }
    // Ook de ring "nieuw sinds je vorige beurt" wacht tot het filmpje klaar is.
    const recent = { vertices: new Set([3]), edges: new Set<number>() };
    const ring = (hidden: number | null) =>
      renderToStaticMarkup(
        <Board state={s} highlights={empty} recent={recent} filmHidden={hidden} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />,
      );
    expect(ring(null)).toContain('class="recent-ring"');
    expect(ring(3)).toContain('class="recent-ring film-hidden"');
  });
});
