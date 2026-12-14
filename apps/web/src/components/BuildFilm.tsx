import { graphForBoard, type GameEvent, type GameState, type PlayerId } from '@catan-online/engine';
import {
  useEffect,
  useLayoutEffect as useBrowserLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  cityScript,
  FILM,
  FILM_FOOT,
  filmTimes,
  settlementScript,
  type CityPart,
  type FilmDirector,
  type FilmNow,
  type SettlementPart,
} from '../game/buildFilm';
import type { FxBoard } from '../game/fxCues';
import { PLAYER_COLORS } from '../game/labels';
import { BOARD_UNIT } from './Board';
import { boardElement, locator } from './FxLayer';
import { City, PIECE_SCALE, roof, Settlement, side } from './TiltPieces';

interface Props {
  director: FilmDirector;
  events: GameEvent[];
  board: FxBoard & { phase: GameState['phase'] };
  /** Het bordgebied: daarin zoomt het bord en staat het filmpje. */
  stage: RefObject<HTMLElement | null>;
  names: string[];
  me: PlayerId | null;
}

/** Vóór het tekenen in de browser; buiten de browser (tests) gewoon na het tekenen, zonder waarschuwing. */
const useLayoutEffect = typeof window === 'undefined' ? useEffect : useBrowserLayoutEffect;

/** Het tekenvlak van het huis in stukeenheden; de voet staat op (0, 0). */
const VIEW = { x: -30, y: -40, w: 60, h: 46 };
/** Waar de voet zit in het tekenvlak (deel van breedte en hoogte). */
const FOOT = { x: -VIEW.x / VIEW.w, y: -VIEW.y / VIEW.h };

const EASE_IN = 'cubic-bezier(0.55, 0.05, 0.25, 1)';
const EASE_OUT = 'cubic-bezier(0.5, 0, 0.3, 1)';

/** Maten en plekken, één keer gemeten als het filmpje begint (in pixels, ten opzichte van het bordgebied). */
interface Geo {
  id: number;
  /** Voet van het huis als het bord is ingezoomd. */
  foot: { x: number; y: number };
  /** Breedte van het getekende huis (het tekenvlak). */
  width: number;
  /** Het huis klein, op de plek van het echte stuk: verschuiving en schaal. */
  small: { dx: number; dy: number; scale: number };
  /** Gespiegeld, zoals het staande stuk rechts van het midden. */
  flip: boolean;
  /** De zoom van het bord (leeg: geen bord gevonden, dan alleen het huis). */
  zoom: { origin: string; transform: string } | null;
}

/**
 * Het bouwfilmpje bovenop het bord: het bord zoomt in op de plek, het huis bouwt zich op, het bord zoomt
 * weer uit en het getekende huis gaat over in het echte stuk. Zwarte balken boven en onder, met wie er
 * bouwt. Tik (of Escape) om over te slaan. Bij *verminderde beweging*: alleen het huis, zonder zoom.
 */
export function BuildFilm({ director, events, board, stage, names, me }: Props) {
  const seen = useRef(events.length);
  const film = useSyncExternalStore(director.subscribe, director.current, director.current);
  const [geo, setGeo] = useState<Geo | null>(null);

  // De regisseur beslist bij nieuwe gebeurtenissen; vóór het tekenen, zodat het nieuwe stuk niet eerst even te zien is.
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = events.length;
    director.plan(events, before, board);
    // Alleen bij nieuwe gebeurtenissen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  // Een nieuw filmpje: meten (het bord staat dan nog gewoon).
  useLayoutEffect(() => {
    if (!film || film.still || geo?.id === film.shot.id) return;
    setGeo(measure(film, stage.current, board));
    // Alleen bij een nieuw filmpje.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [film?.shot.id]);

  if (!film) return null;
  if (film.still) return <StillFilm film={film} director={director} names={names} me={me} />;
  if (!geo || geo.id !== film.shot.id) return null;
  return <ZoomFilm key={film.shot.id} film={film} geo={geo} director={director} stage={stage} names={names} me={me} />;
}

function caption(film: FilmNow, names: string[], me: PlayerId | null): string {
  const who = film.shot.player === me ? 'Jij' : (names[film.shot.player] ?? 'Iemand');
  return `${who} bouwt een ${film.shot.piece === 'city' ? 'stad' : 'dorp'}`;
}

function measure(film: FilmNow, stageEl: HTMLElement | null, board: FxBoard): Geo | null {
  const svg = stageEl?.querySelector<SVGSVGElement>('svg.board');
  if (!stageEl || !svg) return null;
  const s = stageEl.getBoundingClientRect();
  if (s.width < 40 || s.height < 40) return null;
  const graph = graphForBoard(board.board);
  const v = graph.vertices[film.shot.vertex];
  if (!v) return null;
  const tilted = !!stageEl.querySelector('.board-scene.tilted');
  const px = v.position.x * BOARD_UNIT;
  const py = v.position.y * BOARD_UNIT;
  const at = locator(svg);
  let foot: { x: number; y: number };
  let unit: number;
  try {
    // Gekanteld staat het stuk iets voor het hoekpunt (zie Board); de maat meten we ter plekke (perspectief).
    foot = at(px, py + (tilted ? 7 : 0));
    const a = at(px - BOARD_UNIT / 2, py);
    const b = at(px + BOARD_UNIT / 2, py);
    unit = Math.max(8, Math.hypot(b.x - a.x, b.y - a.y));
  } finally {
    at.done();
  }
  const box = svg.viewBox.baseVal;
  const flip = tilted && box && box.width > 0 ? px > box.x + box.width / 2 : false;
  const min = Math.min(s.width, s.height);
  const target = { x: s.left + s.width / 2, y: s.top + s.height * FILM_FOOT };
  const width = Math.min(min * 0.95, s.width * 0.92);
  // Zo groot is één stukeenheid van het echte stuk, en van het getekende huis.
  const pieceUnit = (PIECE_SCALE * unit) / BOARD_UNIT;
  const drawnUnit = width / VIEW.w;
  // Niet te ver: het bord is een plaatje dat bij inzoomen wazig wordt (dat mag een beetje, als scherptediepte).
  const k = Math.min(3.4, Math.max(2, (0.36 * min) / unit));
  const el = boardElement(stageEl);
  let zoom: Geo['zoom'] = null;
  if (el) {
    const r = el.getBoundingClientRect();
    zoom = {
      origin: `${round(foot.x - r.left)}px ${round(foot.y - r.top)}px`,
      transform: `translate(${round(target.x - foot.x)}px, ${round(target.y - foot.y)}px) scale(${round(k)})`,
    };
  }
  return {
    id: film.shot.id,
    foot: { x: target.x - s.left, y: target.y - s.top },
    width,
    small: { dx: round(foot.x - target.x), dy: round(foot.y - target.y), scale: round(pieceUnit / drawnUnit) },
    flip,
    zoom,
  };
}

function ZoomFilm({
  film,
  geo,
  director,
  stage,
  names,
  me,
}: {
  film: FilmNow;
  geo: Geo;
  director: FilmDirector;
  stage: RefObject<HTMLElement | null>;
  names: string[];
  me: PlayerId | null;
}) {
  const house = useRef<HTMLDivElement>(null);
  const chrome = useRef<HTMLDivElement>(null);
  const anims = useRef<Animation[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const id = film.shot.id;
  const times = filmTimes(film.shot.piece);
  const small = `translate(${geo.small.dx}px, ${geo.small.dy}px) scale(${geo.small.scale})`;

  // Het draaiboek: bord en huis zoomen samen in, bouwen, en zoomen samen weer uit.
  useLayoutEffect(() => {
    const stageEl = stage.current;
    const el = boardElement(stageEl);
    const ms = (s: number) => s * 1000;
    const total = ms(times.end);
    const off = (s: number) => Math.min(1, Math.max(0, s / times.end));
    const list = anims.current;
    stageEl?.classList.add('filming');
    if (el && geo.zoom && typeof el.animate === 'function') {
      el.style.transformOrigin = geo.zoom.origin;
      list.push(
        el.animate(
          [
            { transform: 'none', offset: 0, easing: EASE_IN },
            { transform: geo.zoom.transform, offset: off(FILM.zoomIn) },
            { transform: geo.zoom.transform, offset: off(times.out), easing: EASE_OUT },
            { transform: 'none', offset: 1 },
          ],
          { duration: total, fill: 'forwards' },
        ),
      );
    }
    const h = house.current;
    if (h && typeof h.animate === 'function') {
      list.push(
        h.animate(
          [
            { transform: small, offset: 0, easing: EASE_IN },
            { transform: 'none', offset: off(FILM.zoomIn) },
            { transform: 'none', offset: off(times.out), easing: EASE_OUT },
            { transform: small, offset: 1 },
          ],
          { duration: total, fill: 'forwards' },
        ),
        h.animate(
          [
            { opacity: 1, offset: 0 },
            { opacity: 1, offset: off(times.reveal) },
            { opacity: 0, offset: 1 },
          ],
          { duration: total, fill: 'forwards' },
        ),
      );
    }
    const c = chrome.current;
    if (c && typeof c.animate === 'function') {
      list.push(
        c.animate(
          [
            { opacity: 0, offset: 0 },
            { opacity: 1, offset: off(FILM.zoomIn * 0.8) },
            { opacity: 1, offset: off(times.out) },
            { opacity: 0, offset: off(times.out + FILM.zoomOut * 0.7) },
            { opacity: 0, offset: 1 },
          ],
          { duration: total, fill: 'forwards' },
        ),
      );
    }
    timers.current.push(
      setTimeout(() => director.reveal(id), ms(times.reveal)),
      setTimeout(() => director.finish(id), total),
    );
    return () => {
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
      for (const a of anims.current) a.cancel();
      anims.current = [];
      if (el) el.style.removeProperty('transform-origin');
      stageEl?.classList.remove('filming');
    };
    // Eén keer per filmpje (de component krijgt per filmpje een eigen key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Overslaan of afgebroken: vanaf waar het nu is snel terug.
  useLayoutEffect(() => {
    if (film.cutAt === null) return;
    const el = boardElement(stage.current);
    const quick = { duration: FILM.cut * 1000, easing: EASE_OUT, fill: 'forwards' as const };
    const now = (node: Element | null) => (node ? getComputedStyle(node) : null);
    const board = now(el)?.transform;
    const h = house.current;
    const houseNow = now(h);
    const chromeNow = now(chrome.current)?.opacity;
    for (const a of anims.current) a.cancel();
    const list: Animation[] = [];
    if (el && typeof el.animate === 'function' && board && board !== 'none')
      list.push(el.animate([{ transform: board }, { transform: 'none' }], quick));
    if (h && houseNow && typeof h.animate === 'function') {
      list.push(
        h.animate(
          [
            { transform: houseNow.transform === 'none' ? 'none' : houseNow.transform, opacity: houseNow.opacity },
            { transform: small, opacity: 0 },
          ],
          quick,
        ),
      );
    }
    const c = chrome.current;
    if (c && typeof c.animate === 'function') list.push(c.animate([{ opacity: chromeNow ?? 1 }, { opacity: 0 }], quick));
    anims.current = list;
    for (const t of timers.current) clearTimeout(t);
    timers.current = [setTimeout(() => director.finish(id), FILM.cut * 1000)];
    // Alleen als er wordt afgebroken.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [film.cutAt]);

  // Escape slaat ook over.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') director.skip();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [director]);

  const color = PLAYER_COLORS[film.shot.player] ?? '#888';
  const style: CSSProperties = {
    left: round(geo.foot.x - geo.width * FOOT.x),
    top: round(geo.foot.y - ((geo.width * VIEW.h) / VIEW.w) * FOOT.y),
    width: round(geo.width),
    height: round((geo.width * VIEW.h) / VIEW.w),
    transformOrigin: `${FOOT.x * 100}% ${round(FOOT.y * 100)}%`,
  };
  return (
    <button
      type="button"
      className="film"
      onClick={() => director.skip()}
      aria-label={`${caption(film, names, me)}. Tik om over te slaan.`}
    >
      <div ref={chrome} className="film-chrome" aria-hidden>
        <div className="film-shade" />
        <div className="film-bar top" />
        <div className="film-bar bottom">
          <span className="film-caption">{caption(film, names, me)}</span>
          <span className="film-skip">Overslaan</span>
        </div>
      </div>
      <div ref={house} className="film-house" style={style} aria-hidden>
        <FilmHouse piece={film.shot.piece} color={color} flip={geo.flip} />
      </div>
    </button>
  );
}

/** Verminderde beweging: alleen het afgebouwde huis in een lijstje, zonder zoom; het spel gaat gewoon door. */
function StillFilm({ film, director, names, me }: { film: FilmNow; director: FilmDirector; names: string[]; me: PlayerId | null }) {
  const id = film.shot.id;
  useLayoutEffect(() => {
    const t = setTimeout(() => director.finish(id), FILM.still * 1000);
    return () => clearTimeout(t);
  }, [director, id]);
  const color = PLAYER_COLORS[film.shot.player] ?? '#888';
  return (
    <button
      type="button"
      className="film still"
      style={{ ['--still' as string]: `${FILM.still}s` }}
      onClick={() => director.finish(id)}
      aria-label={`${caption(film, names, me)}. Tik om te sluiten.`}
    >
      <span className="film-card" aria-hidden>
        <svg viewBox={`${VIEW.x + 8} ${VIEW.y + 4} ${VIEW.w - 16} ${VIEW.h - 4}`}>
          {film.shot.piece === 'city' ? <City color={color} lit={false} /> : <Settlement color={color} lit={false} />}
        </svg>
        <span className="film-caption">{caption(film, names, me)}</span>
      </span>
    </button>
  );
}

/** Het getekende huis met alle onderdelen; elk onderdeel komt op zijn moment in beeld (CSS). */
export function FilmHouse({ piece, color, flip }: { piece: 'settlement' | 'city'; color: string; flip: boolean }) {
  return (
    <svg viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} className={`film-art film-${piece}`}>
      <g transform={flip ? 'scale(-1 1)' : undefined}>
        {piece === 'city' ? <CityBuild color={color} lit={flip} /> : <SettlementBuild color={color} lit={flip} />}
      </g>
    </svg>
  );
}

/** Een onderdeel dat op tijd `at` (seconden na het begin) verschijnt met animatie `kind`. */
function Part({ at, kind, children, away }: { at: number; kind: string; children: ReactNode; away?: number }) {
  const style = { ['--at' as string]: `${at}s`, ...(away === undefined ? {} : { ['--away' as string]: `${away}s` }) } as CSSProperties;
  return (
    <g className={`fp fp-${kind}`} style={style}>
      {children}
    </g>
  );
}

const INK = { stroke: '#1b1b1b', strokeWidth: 0.7, strokeLinejoin: 'round' } as const;
const WOOD = '#7a5230';
const STONE = '#a9a59b';

function Face({ points, color, shade }: { points: string; color: string; shade?: string }) {
  return (
    <>
      <polygon points={points} fill={color} {...INK} />
      {shade && <polygon points={points} fill={shade} />}
    </>
  );
}

/** Een hamer die tikt (eigen tekening): steel en kop, draait om het eind van de steel. */
function Hammer() {
  return (
    <g className="film-hammer">
      <line x1={0} y1={0} x2={0} y2={-7.5} stroke="#8a5a2b" strokeWidth={1.3} strokeLinecap="round" />
      <rect x={-2.8} y={-9.6} width={5.6} height={2.4} rx={0.4} fill="#5d6168" stroke="#1b1b1b" strokeWidth={0.4} />
    </g>
  );
}

/** Stofwolkjes op een rij (bij de fundering, het dak of de stenen). */
function Puff({ x, y, spread = 10 }: { x: number; y: number; spread?: number }) {
  return (
    <>
      {[-1, -0.35, 0.35, 1].map((f, i) => (
        <circle key={i} cx={x + f * spread} cy={y - (i % 2) * 1.2} r={1.6 + (i % 2) * 0.8} fill="#efe6d4" />
      ))}
    </>
  );
}

function SettlementBuild({ color, lit }: { color: string; lit: boolean }) {
  const p: Record<SettlementPart, number> = settlementScript().parts;
  const stakes: [number, number][] = [
    [-9, 0.6],
    [9, 0.6],
    [15, -3.4],
    [-3, -3.4],
  ];
  return (
    <>
      <Part at={p.ground} kind="grow">
        <ellipse cx={3} cy={0.4} rx={18} ry={3.6} fill="#6f4f2e" opacity={0.45} />
      </Part>
      {stakes.map(([x, y], i) => (
        <Part key={i} at={p[`stake${i}` as SettlementPart]} kind="pop">
          <line x1={x} y1={y} x2={x} y2={y - 4} stroke="#6b4426" strokeWidth={1} strokeLinecap="round" />
          {i > 0 && <line x1={stakes[i - 1]![0]} y1={stakes[i - 1]![1] - 3} x2={x} y2={y - 3} stroke="#f3e7c9" strokeWidth={0.35} />}
        </Part>
      ))}
      <Part at={p.base} kind="drop">
        <polygon points="-9,1 9,1 15,-3 15,-5.2 9,-1.2 -9,-1.2" fill={STONE} {...INK} />
        {[-5, 0, 5].map((x) => (
          <line key={x} x1={x} y1={1} x2={x} y2={-1.2} stroke="#6f6b63" strokeWidth={0.4} />
        ))}
      </Part>
      <Part at={p.base + 0.1} kind="puff">
        <Puff x={3} y={0} spread={11} />
      </Part>
      <Part at={p.frame} kind="rise">
        <g stroke={WOOD} strokeWidth={1.3} strokeLinecap="round" fill="none">
          <line x1={-8} y1={-1.2} x2={-8} y2={-11} />
          <line x1={8} y1={-1.2} x2={8} y2={-11} />
          <line x1={14} y1={-5.2} x2={14} y2={-15} />
          <line x1={-8} y1={-11} x2={8} y2={-11} />
          <line x1={8} y1={-11} x2={14} y2={-15} />
        </g>
      </Part>
      <Part at={p.rafters} kind="pop">
        <g stroke={WOOD} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <polyline points="-8,-11 0,-19 8,-11" />
          <polyline points="0,-19 6,-23 14,-15" />
        </g>
      </Part>
      <Part at={p.front} kind="rise">
        <Face points="-8,-1.2 8,-1.2 8,-11 0,-19 -8,-11" color={color} />
        {[-3.8, -6.4, -9].map((y) => (
          <line key={y} x1={-8} y1={y} x2={8} y2={y} stroke="rgb(0 0 0 / 0.16)" strokeWidth={0.45} />
        ))}
        <path d="M -6.6 -11 L 0 -17.6" stroke="rgb(255 255 255 / 0.35)" strokeWidth={1.1} strokeLinecap="round" />
      </Part>
      <Part at={p.side} kind="rise">
        <Face points="8,-1.2 14,-5.2 14,-15 8,-11" color={color} shade={side(lit)} />
      </Part>
      <Part at={p.roof} kind="drop">
        <Face points="0,-19 6,-23 14,-15 8,-11" color={color} shade={roof(lit)} />
        {[0.33, 0.66].map((f) => (
          <line key={f} x1={f * 8} y1={-19 + f * 8} x2={6 + f * 8} y2={-23 + f * 8} stroke="rgb(0 0 0 / 0.18)" strokeWidth={0.45} />
        ))}
      </Part>
      <Part at={p.roof + 0.16} kind="puff">
        <Puff x={7} y={-16} spread={7} />
      </Part>
      <Part at={p.door} kind="pop">
        <rect x={-2.2} y={-7.6} width={4.4} height={6.4} rx={0.6} fill="rgb(0 0 0 / 0.45)" />
      </Part>
      <g transform="translate(19 -6)">
        <Part at={p.tool} kind="tool" away={round(p.toolAway - p.tool)}>
          <Hammer />
        </Part>
      </g>
    </>
  );
}

function CityBuild({ color, lit }: { color: string; lit: boolean }) {
  const p: Record<CityPart, number> = cityScript().parts;
  const rows = [0, 1, 2, 3];
  const ROW = 5.5;
  return (
    <>
      {/* Het oude dorp staat er al; onder de stofwolk wordt het het lage deel van de stad */}
      <Part at={p.swap} kind="out">
        <Face points="8,0 14,-4 14,-15 8,-11" color={color} shade={side(lit)} />
        <Face points="0,-19 6,-23 14,-15 8,-11" color={color} shade={roof(lit)} />
        <Face points="-8,0 8,0 8,-11 0,-19 -8,-11" color={color} />
        <rect x={-2.2} y={-6.5} width={4.4} height={6.5} rx={0.6} fill="rgb(0 0 0 / 0.45)" />
        <path d="M -6.6 -11 L 0 -17.6" stroke="rgb(255 255 255 / 0.35)" strokeWidth={1.1} strokeLinecap="round" />
      </Part>
      <Part at={p.unscaffold} kind="out">
        <Part at={p.scaffold} kind="rise">
          <g stroke="#8a6236" strokeWidth={0.9} strokeLinecap="round" fill="none">
            <line x1={0.6} y1={0} x2={0.6} y2={-30} />
            <line x1={14.4} y1={0} x2={14.4} y2={-30} />
            <line x1={20.6} y1={-4} x2={20.6} y2={-33} />
            {[-9.5, -19, -28].map((y) => (
              <polyline key={y} points={`0.6,${y} 14.4,${y} 20.6,${y - 4}`} />
            ))}
          </g>
        </Part>
      </Part>
      <Part at={p.swap} kind="in">
        <Face points="-6,-17 0,-21 8,-14 2,-10" color={color} shade={roof(lit)} />
        <Face points="-14,0 2,0 2,-10 -6,-17 -14,-10" color={color} />
        <rect x={-8.2} y={-6} width={4.4} height={6} rx={0.6} fill="rgb(0 0 0 / 0.45)" />
        <path d="M -12.6 -10 L -6 -15.8" stroke="rgb(255 255 255 / 0.35)" strokeWidth={1.1} strokeLinecap="round" />
      </Part>
      {rows.map((i) => {
        const lo = -ROW * i;
        const hi = -ROW * (i + 1);
        return (
          <Part key={i} at={p[`row${i}` as CityPart]} kind="drop">
            <Face points={`13,${lo} 19,${lo - 4} 19,${hi - 4} 13,${hi}`} color={color} shade={side(lit)} />
            <rect x={2} y={hi} width={11} height={ROW} fill={color} {...INK} />
            {/* Voegen tussen de stenen, om en om verspringend */}
            <g stroke="rgb(0 0 0 / 0.2)" strokeWidth={0.45}>
              {(i % 2 ? [5, 9.5] : [3.5, 7.5, 11]).map((x) => (
                <line key={x} x1={x} y1={lo} x2={x} y2={hi} />
              ))}
            </g>
          </Part>
        );
      })}
      <Part at={p.row0 + 0.1} kind="puff">
        <Puff x={9} y={0} spread={9} />
      </Part>
      <Part at={p.top} kind="drop">
        <Face points="2,-22 8,-26 19,-26 13,-22" color={color} shade="rgb(255 255 255 / 0.3)" />
      </Part>
      <Part at={p.top + 0.16} kind="puff">
        <Puff x={10} y={-23} spread={7} />
      </Part>
      <Part at={p.window} kind="glow">
        <rect x={5.5} y={-18} width={4} height={4} rx={0.5} fill="rgb(255 248 200 / 0.95)" stroke="#1b1b1b" strokeWidth={0.5} />
      </Part>
      <Part at={p.flag} kind="pop">
        <line x1={8} y1={-26} x2={8} y2={-34} stroke="#3d2613" strokeWidth={0.7} strokeLinecap="round" />
        <g className="film-flag">
          <path d="M 8 -34 L 13.5 -32.4 L 8 -30.6 Z" fill={color} stroke="#1b1b1b" strokeWidth={0.4} strokeLinejoin="round" />
        </g>
      </Part>
      <g transform="translate(24 -9)">
        <Part at={p.tool} kind="tool" away={round(p.toolAway - p.tool)}>
          <Hammer />
        </Part>
      </g>
    </>
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
