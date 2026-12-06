import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SceneView, SeaLife, SeaLifeToggle, type Shown } from '../src/components/SeaLife';
import {
  BANNERS,
  bannerText,
  emptyGrid,
  fillBag,
  findSpot,
  flightPath,
  forcedScene,
  loadSeaLife,
  measureCells,
  nextGap,
  openGrid,
  RAFT_CALLS,
  saveSeaLife,
  SCENE_KINDS,
  SCENES,
  sizeFor,
  type SceneKind,
} from '../src/game/seaLife';

/** Vaste willekeur: steeds dezelfde reeks getallen. */
function seq(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length]!;
}

const view = { w: 1000, h: 600 };

describe('leven op zee: welke taferelen', () => {
  it('negen eigen taferelen: zeven op het water, twee in de lucht', () => {
    expect(SCENE_KINDS).toEqual(['vliegtuig', 'meeuwen', 'duikboot', 'haai', 'vlot', 'schip', 'walvis', 'dolfijnen', 'flessenpost']);
    const sky = SCENE_KINDS.filter((k) => SCENES[k].layer === 'lucht');
    expect(sky).toEqual(['vliegtuig', 'meeuwen']);
    for (const k of SCENE_KINDS) {
      const def = SCENES[k];
      if (def.layer === 'zee') {
        expect(def.ms).toBeGreaterThanOrEqual(6000);
        expect(def.w * def.h).toBeGreaterThan(0);
      } else expect(def.speed).toBeGreaterThan(0);
    }
  });

  it('een zak: elk tafereel één keer, en een nieuwe zak begint niet met wat net was', () => {
    for (let n = 0; n < 20; n++) {
      const bag = fillBag(Math.random, 'haai');
      expect([...bag].sort()).toEqual([...SCENE_KINDS].sort());
      expect(bag[0]).not.toBe('haai');
    }
  });

  it('rust ertussen: het eerste na 5 à 11 tellen, daarna 18 à 42 tellen', () => {
    expect(nextGap(() => 0, true)).toBe(5000);
    expect(nextGap(() => 0.999, true)).toBeLessThanOrEqual(11000);
    expect(nextGap(() => 0, false)).toBe(18000);
    expect(nextGap(() => 0.999, false)).toBeLessThanOrEqual(42000);
  });

  it('?zee=haai speelt dat tafereel (om te bekijken); iets anders telt niet', () => {
    expect(forcedScene('?zee=haai')).toBe('haai');
    expect(forcedScene('?code=AB&zee=dolfijnen')).toBe('dolfijnen');
    expect(forcedScene('?zee=kraken')).toBeNull();
    expect(forcedScene('')).toBeNull();
  });
});

describe('leven op zee: waar', () => {
  /** Open zee, behalve een "eiland" in het midden en een "paneel" linksboven. */
  const isOpen = (x: number, y: number) => !(x > 300 && x < 700 && y > 150 && y < 450) && !(x < 250 && y < 200);

  it('alleen op open zee: nooit over het eiland of een paneel (met een rand eromheen)', () => {
    const grid = openGrid(view, 10, isOpen);
    for (let n = 0; n < 200; n++) {
      const spot = findSpot({ w: 120, h: 50 }, grid, Math.random)!;
      expect(spot).not.toBeNull();
      const w = 120 * spot.scale;
      const h = 50 * spot.scale;
      for (const [x, y] of [
        [spot.x - 10, spot.y - 10],
        [spot.x + w + 10, spot.y - 10],
        [spot.x - 10, spot.y + h + 10],
        [spot.x + w + 10, spot.y + h + 10],
        [spot.x + w / 2, spot.y + h / 2],
      ] as const) {
        expect(isOpen(x, y)).toBe(true);
      }
      expect(spot.x).toBeGreaterThanOrEqual(0);
      expect(spot.y + h).toBeLessThanOrEqual(view.h);
    }
  });

  it('eerst groot (groot scherm), dan ware grootte, dan kleiner; past het nergens: null', () => {
    const all = openGrid(view, 10, () => true);
    expect(findSpot({ w: 120, h: 50 }, all, () => 0.5, 1.6)!.scale).toBe(1.6);
    // Een smalle strook: alleen klein past nog.
    const strip = openGrid(view, 10, (_x, y) => y < 70);
    expect(findSpot({ w: 120, h: 80 }, strip, () => 0.5, 1.6)!.scale).toBe(0.55);
    expect(findSpot({ w: 120, h: 50 }, openGrid(view, 10, () => false), () => 0.5)).toBeNull();
  });

  it('meten in stukjes geeft hetzelfde raster als alles in één keer', () => {
    const whole = openGrid(view, 20, isOpen);
    const parts = emptyGrid(view, 20);
    let i = 0;
    let steps = 0;
    while (i < parts.open.length) {
      let n = 0;
      i = measureCells(parts, i, isOpen, () => ++n >= 97);
      steps++;
    }
    expect(steps).toBeGreaterThan(5);
    expect([...parts.open]).toEqual([...whole.open]);
  });

  it('op een groot scherm is alles wat groter (tot 1,6 keer), op een telefoon ware grootte', () => {
    expect(sizeFor({ w: 1440, h: 900 })).toBe(1.6);
    expect(sizeFor({ w: 1100, h: 700 })).toBeCloseTo(1.22, 2);
    expect(sizeFor({ w: 390, h: 844 })).toBe(1);
  });

  it('in de lucht: van buiten beeld naar buiten beeld, de duur volgt uit de afstand', () => {
    const right = flightPath(view, 200, 100, seq(0.1, 0.5, 0.5));
    expect(right.dir).toBe(1);
    expect(right.from.x).toBe(-240);
    expect(right.to.x).toBe(view.w + 40);
    expect(right.ms).toBe(Math.round((Math.hypot(right.to.x - right.from.x, right.to.y - right.from.y) / 100) * 1000));
    const left = flightPath(view, 200, 100, seq(0.9, 0.5, 0.5));
    expect(left.dir).toBe(-1);
    expect(left.from.x).toBe(view.w + 40);
    expect(left.to.x).toBe(-240);
    // In de bovenste helft.
    for (let n = 0; n < 50; n++) {
      const f = flightPath(view, 200, 100, Math.random);
      expect(f.from.y).toBeLessThan(view.h * 0.5);
      expect(f.to.y).toBeLessThan(view.h * 0.7);
    }
  });

  it('het spandoek: een vaste tekst of een aanmoediging voor een speler', () => {
    expect(bannerText(['Erik', 'Hermen'], seq(0.1, 0.6))).toBe('Hup Hermen!');
    expect(BANNERS).toContain(bannerText(['Erik'], seq(0.9, 0)));
    expect(BANNERS).toContain(bannerText([], seq(0.1, 0.3)));
    // Een heel lange naam past niet op het doek.
    expect(bannerText(['Bartholomeus van der Zeeuw'], seq(0.1, 0))).toBe(BANNERS[0]);
  });
});

describe('leven op zee: tekeningen', () => {
  const water = (kind: SceneKind, extra: Partial<Shown> = {}): Shown => ({ id: 1, kind, ms: SCENES[kind].ms, x: 40, y: 60, scale: 1, flip: false, ...extra });

  it('elk tafereel op het water staat op zijn plek, met zijn duur, en eigen getekend', () => {
    for (const kind of SCENE_KINDS.filter((k) => SCENES[k].layer === 'zee')) {
      const html = renderToStaticMarkup(<SceneView s={water(kind, { text: kind === 'vlot' ? 'Hoi!' : undefined })} />);
      expect(html).toContain(`data-scene="${kind}"`);
      expect(html).toContain(`class="sea-scene sea-${kind}"`);
      expect(html).toContain(`--ms:${SCENES[kind].ms}ms`);
      expect(html).toContain('left:40px;top:60px');
      expect(html).toContain('<svg');
      expect(html).not.toMatch(/<image|href=|catan/i);
    }
  });

  it('boven en onder de waterlijn: wat duikt, staat er twee keer in (in kleur en als schim)', () => {
    for (const kind of ['duikboot', 'schip', 'walvis', 'dolfijnen', 'vlot', 'flessenpost'] as const) {
      const html = renderToStaticMarkup(<SceneView s={water(kind)} />);
      expect(html).toContain('class="dive-above"');
      expect(html).toContain('class="dive-shade"');
    }
    const ship = renderToStaticMarkup(<SceneView s={water('schip')} />);
    expect(ship.split('class="part ship-body"').length - 1).toBe(2);
    // Het sloepje met de bemanning roeit weg, boven water.
    expect(ship.split('class="part ship-dinghy"').length - 1).toBe(1);
    const dolphins = renderToStaticMarkup(<SceneView s={water('dolfijnen')} />);
    expect(dolphins.split('class="dolphin-arm"').length - 1).toBe(6);
  });

  it('gespiegeld de andere kant op; wat de schipbreukeling roept, blijft leesbaar', () => {
    const html = renderToStaticMarkup(<SceneView s={water('vlot', { flip: true, text: RAFT_CALLS[1] })} />);
    expect(html).toContain('class="sea-stage sea-flip"');
    expect(html).toContain('class="say-flip"');
    expect(html).toContain('>Help!</span>');
    expect(renderToStaticMarkup(<SceneView s={water('haai', { scale: 0.75 })} />)).toContain('transform:scale(0.75)');
  });

  it('in de lucht: een vlucht van buiten beeld naar buiten beeld, het spandoek leesbaar', () => {
    const flight = flightPath(view, 300, 120, seq(0.9, 0.2, 0.5));
    const html = renderToStaticMarkup(<SceneView s={{ id: 2, kind: 'vliegtuig', ms: flight.ms, x: 0, y: 0, scale: 1.4, flip: false, flight, text: 'Hup Erik!' }} />);
    expect(html).toContain('data-scene="vliegtuig"');
    expect(html).toContain(`--fx:${flight.from.x}px`);
    expect(html).toContain(`--tx:${flight.to.x}px`);
    expect(html).toContain('class="plane-tow back"');
    expect(html).toContain('class="tow-banner">Hup Erik!</span>');
    expect(html).toContain('transform:scale(1.4)');
    const gulls = renderToStaticMarkup(<SceneView s={{ id: 3, kind: 'meeuwen', ms: 9000, x: 0, y: 0, scale: 1, flip: false, flight: { ...flight, dir: 1 } }} />);
    expect(gulls.split('class="gull"').length - 1).toBe(5);
  });

  it('zonder tafereel: twee lege lagen (water onder het bord, lucht erboven), niets voor schermlezers', () => {
    const html = renderToStaticMarkup(<SeaLife names={['Erik']} />);
    expect(html).toBe('<div class="sea-life" aria-hidden="true"></div><div class="sky-life" aria-hidden="true"></div>');
  });
});

describe('leven op zee: aan of uit', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('in het menu: Zeeleven aan of uit', () => {
    const html = renderToStaticMarkup(<SeaLifeToggle />);
    expect(html).toContain('aria-label="Leven op zee"');
    expect(html).toContain('Zeeleven');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Aan</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Uit</);
  });

  it('standaard aan; uit wordt per apparaat onthouden', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    expect(loadSeaLife()).toBe(true);
    saveSeaLife(false);
    expect(store.get('eiland.seaLife')).toBe('off');
    expect(loadSeaLife()).toBe(false);
    saveSeaLife(true);
    expect(store.has('eiland.seaLife')).toBe(false);
    expect(loadSeaLife()).toBe(true);
  });

  it('zonder opslag (privévenster): gewoon aan', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('geblokkeerd');
      },
    });
    expect(loadSeaLife()).toBe(true);
  });
});
