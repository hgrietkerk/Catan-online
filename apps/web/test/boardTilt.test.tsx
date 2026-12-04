import { createGame, graphForBoard, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Board } from '../src/components/Board';
import { castPoints } from '../src/components/TiltPieces';
import { canTilt, loadTilt, stageGeometry, TILT_DEG, wobble } from '../src/game/boardTilt';

const empty = { vertices: new Set<number>(), edges: new Set<number>(), hexes: new Set<number>() };

/** Een dorp links, een stad rechts van het midden en één weg. */
function withPieces(): GameState {
  const s = createGame({ playerCount: 4, seed: 'kantel' });
  const graph = graphForBoard(s.board);
  const left = graph.vertices.findIndex((v) => v.position.x < -1);
  const right = graph.vertices.findIndex((v) => v.position.x > 1);
  const vertices = [...s.vertices];
  const edges = [...s.edges];
  vertices[left] = { kind: 'settlement', owner: 0 };
  vertices[right] = { kind: 'city', owner: 1 };
  edges[0] = 2;
  return { ...s, vertices, edges };
}

const board = (scene?: 'tilt' | 'flat') =>
  renderToStaticMarkup(
    <Board state={withPieces()} highlights={empty} scene={scene} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />,
  );
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;

describe('gekanteld bord: maten', () => {
  it('plat past het bord precies in het bordgebied', () => {
    expect(stageGeometry(780, 690, false)).toEqual({
      width: 'min(100cqw, 113.04cqh)',
      shift: -50,
      perspective: 'calc(min(100cqw, 113.04cqh) * 1.6)',
    });
  });

  it('bij 40° de maten uit het ontwerp: 135,2cqh breed en 57% omhoog', () => {
    const g = stageGeometry(780, 690, true);
    expect(TILT_DEG).toBe(40);
    expect(g.width).toBe('min(100cqw, 135.18cqh)');
    expect(g.shift).toBeCloseTo(-57.03, 1);
    expect(g.perspective).toBe('calc(min(100cqw, 135.18cqh) * 1.6)');
  });

  it('alles volgt uit de ene hoek: schuiner is breder en zakt verder', () => {
    const at30 = stageGeometry(780, 690, true, 30);
    const at50 = stageGeometry(780, 690, true, 50);
    const num = (w: string) => Number(/(\d+(\.\d+)?)cqh/.exec(w)![1]);
    expect(num(at50.width)).toBeGreaterThan(num(at30.width));
    expect(at50.shift).toBeLessThan(at30.shift);
  });

  it('elk stuk staat vast een beetje scheef: dezelfde waarde bij elke render', () => {
    const a = wobble(12, 3);
    expect(wobble(12, 3)).toBe(a);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
    expect(wobble(13, 3)).not.toBe(a);
  });

  it('zonder browser (of zonder opslag): standaard gekanteld, maar alleen als de browser het kan', () => {
    expect(loadTilt()).toBe(true);
    expect(canTilt()).toBe(false);
  });
});

describe('gekanteld bord: tekenen', () => {
  it('zonder scène: alleen de platte SVG, zoals altijd (telefoon, tablet)', () => {
    const html = board();
    expect(html.startsWith('<svg class="board"')).toBe(true);
    expect(html).not.toContain('board-scene');
    expect(count(html, 'building')).toBe(2);
  });

  it('plat in de scène: hetzelfde bord, klaar om te kantelen', () => {
    const html = board('flat');
    expect(html).toMatch(/^<div class="board-scene" style="--tilt:40deg"><div class="board-podium" style="width:min\(100cqw, [\d.]+cqh\)/);
    expect(count(html, 'building')).toBe(2);
    expect(html).not.toContain('class="stand');
    expect(count(html, 'hex-side')).toBe(0);
  });

  it('gekanteld: kust en tegels steken boven het water uit, licht van linksboven alleen op het land', () => {
    const html = board('tilt');
    expect(html).toContain('class="board-scene tilted"');
    expect(html).toContain('class="board tilted"');
    // Geen zeeframe meer: het eiland ligt in open zee (de achtergrond van de app).
    expect(html).not.toContain('sea-cast');
    expect(html).not.toContain('sea-side');
    expect(html).toContain('<g class="coast-side" transform="translate(0 7)"');
    expect(count(html, 'hex-side')).toBe(19);
    expect(html).toContain('translate(0 4.5)');
    expect(count(html, 'board-light')).toBe(1);
    expect(html).toContain('id="eil-light"');
    expect(html).toMatch(/clip-path="url\(#eil-island\)" class="board-light"/);
  });

  it('gekanteld: dorpen, steden en de rover staan rechtop buiten de SVG, met een schaduw erin', () => {
    const html = board('tilt');
    expect(count(html, 'building')).toBe(0);
    expect(count(html, 'stand stand-settlement')).toBe(1);
    expect(count(html, 'stand stand-city')).toBe(1);
    expect(count(html, 'stand stand-robber robber-stand')).toBe(1);
    // Schaduw van dorp, stad en rover; de rover staat niet ook nog plat in de SVG.
    expect(count(html, 'piece-cast')).toBe(3);
    expect(html).not.toContain('class="robber"');
    // De stukken staan na de SVG in het vlak, zodat klikken erdoorheen naar het bord gaan.
    expect(html.indexOf('class="stand ')).toBeGreaterThan(html.indexOf('</svg>'));
  });

  it('gekanteld: rechts van het midden gespiegeld (zijvlak in het licht), links niet', () => {
    const html = board('tilt');
    const settlement = /class="stand stand-settlement"[^]*?<\/div>/.exec(html)![0];
    const city = /class="stand stand-city"[^]*?<\/div>/.exec(html)![0];
    expect(settlement).not.toContain('scale(-1 1)');
    expect(settlement).toContain('rgb(0 0 0 / 0.34)');
    expect(city).toContain('scale(-1 1)');
    expect(city).toContain('rgb(255 255 255 / 0.22)');
  });

  it('gekanteld: wegen als latjes (schaduw, zijkant, bovenrand) en net niet recht', () => {
    const html = board('tilt');
    expect(count(html, 'road-cast')).toBe(1);
    expect(count(html, 'road-side')).toBe(1);
    expect(count(html, 'road-top')).toBe(1);
    expect(html).toMatch(/<g class="road" transform="rotate\(-?[\d.]+ [-\d.]+ [-\d.]+\) translate\(/);
    // Getalfiches liggen er net iets scheef op.
    expect(html).toMatch(/<g class="token" transform="rotate\(-?[\d.]+ /);
  });

  it('de schaduw valt naar rechtsvoor; gespiegeld krijgt hij een gespiegeld silhouet', () => {
    // Voet op (0,0): de top van het dorp (zijwaarts 0, hoogte 19) komt rechtsvoor terecht.
    expect(castPoints('settlement', 0, 0)).toContain('23.5,12.4');
    expect(castPoints('city', 0, 0)).not.toBe(castPoints('city', 0, 0, true));
    expect(castPoints('settlement', 10, 20).split(' ')[0]).toBe('-0.4,20');
  });
});
