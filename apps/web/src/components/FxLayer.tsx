import { graphForBoard, RESOURCES, type GameEvent, type GameState, type PlayerId, type Resource } from '@catan-online/engine';
import { useEffect, useRef, type RefObject } from 'react';
import { cardLandings, type CardArrivals } from '../game/arrivals';
import { filmedCues, NO_FILM, type FilmDirector } from '../game/buildFilm';
import { FxWorld, type Pt } from '../game/fx';
import { fxCues, shouldPlay, type FxBoard, type FxCue } from '../game/fxCues';

export { shouldPlay };
import { FX_TIMING } from '../game/fxTiming';
import { PLAYER_COLORS } from '../game/labels';
import { useBrowserLayoutEffect } from '../game/useBrowserLayoutEffect';
import { useMediaQuery } from '../game/useMediaQuery';
import { BOARD_UNIT } from './Board';
import { ResourceIcon } from './BoardIcons';

const SVG_NS = 'http://www.w3.org/2000/svg';



interface Props {
  /** Alle gebeurtenissen tot nu toe; alleen wat er nieuw bijkomt, krijgt een effect. */
  events: GameEvent[];
  /** Het bord na die gebeurtenissen. */
  board: FxBoard & { phase: GameState['phase'] };
  me: PlayerId | null;
  /** Het bordgebied (daarin het bord: voor de plekken en het schudden). */
  stage: RefObject<HTMLElement | null>;
  /** Even geen effecten (bijv. als het scherm is afgedekt bij het doorgeven). */
  paused?: boolean;
  /** De regisseur van de bouwfilmpjes: tijdens een filmpje wachten de effecten tot het bord is uitgezoomd. */
  film?: FilmDirector;
  /** Kaarten die nog onderweg zijn: de tellers gaan pas omhoog als ze landen. */
  arrivals?: CardArrivals;
}

/**
 * De effectenlaag: één canvas over het hele scherm, boven het bord maar onder vensters. Bij nieuwe
 * gebeurtenissen (bouwen, een weg, een worp met oogst, extra punten, winst) speelt hij de effecten uit
 * `FxWorld` af; de tekenlus loopt alleen zolang er iets te zien is. Uit bij *verminderde beweging*.
 */
export function FxLayer({ events, board, me, stage, paused = false, film, arrivals }: Props) {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const canvas = useRef<HTMLCanvasElement>(null);
  const iconHost = useRef<HTMLDivElement>(null);
  const icons = useRef<Partial<Record<Resource, HTMLImageElement>>>({});
  const seen = useRef(events.length);
  const loop = useRef<{ world: FxWorld; raf: number; last: number } | null>(null);
  /** Effecten die wachten tot een bouwfilmpje klaar is. */
  const waiting = useRef(new Set<ReturnType<typeof setTimeout>>());

  // Eigen grondstoficonen als plaatje voor op de vliegende kaarten.
  useEffect(() => {
    iconHost.current?.querySelectorAll<SVGSVGElement>('svg[data-resource]').forEach((svg) => {
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
      icons.current[svg.dataset.resource as Resource] = img;
    });
  }, []);

  // Vóór het tekenen: zo staan de nieuwe kaarten nog niet in je hand als ze nog moeten wegvliegen.
  useBrowserLayoutEffect(() => {
    const from = seen.current;
    seen.current = events.length;
    const plan = film ? film.plan(events, from, board) : NO_FILM;
    if (!shouldPlay(from, events.length) || reduced || paused) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const cues = filmedCues(fxCues(events.slice(from), board), plan);
    if (cues.length === 0) return;
    // De kaarten van de oogst zijn onderweg: de tellers wachten tot ze landen.
    const landing = new Map<FxCue, number[]>();
    for (const cue of cues) if (cue.kind === 'produce' && arrivals) landing.set(cue, arrivals.hold(cardLandings(cue, plan.delay)));
    if (plan.delay <= 0) {
      play(cues, landing);
      return;
    }
    // Tijdens een bouwfilmpje is het bord ingezoomd: pas daarna kloppen de plekken weer.
    const t = setTimeout(() => {
      waiting.current.delete(t);
      play(cues, landing);
    }, plan.delay * 1000);
    waiting.current.add(t);
    // Alleen bij nieuwe gebeurtenissen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  useEffect(
    () => () => {
      const l = loop.current;
      if (l) cancelAnimationFrame(l.raf);
      for (const t of waiting.current) clearTimeout(t);
      waiting.current.clear();
      arrivals?.clear();
      boardElement(stage.current)?.style.removeProperty('translate');
    },
    [stage, arrivals],
  );

  function play(cues: FxCue[], landing = new Map<FxCue, number[]>()) {
    const el = canvas.current;
    const svg = stage.current?.querySelector<SVGSVGElement>('svg.board');
    if (!el || !svg) {
      // Geen bord om vanaf te vliegen: de kaarten zijn er meteen.
      for (const ids of landing.values()) for (const id of ids) arrivals?.land(id);
      return;
    }
    const world = loop.current?.world ?? new FxWorld();
    const graph = graphForBoard(board.board);
    const at = locator(svg);
    try {
      const origin = at(0, 0);
      const right = at(BOARD_UNIT, 0);
      world.unit = Math.max(16, Math.hypot(right.x - origin.x, right.y - origin.y));
      world.density = window.innerWidth < 700 ? 0.6 : 1;
      const vertex = (v: number) => {
        const p = graph.vertices[v]!.position;
        return at(p.x * BOARD_UNIT, p.y * BOARD_UNIT);
      };
      const hex = (h: number) => {
        const c = graph.hexes[h]!.center;
        return at(c.x * BOARD_UNIT, c.y * BOARD_UNIT);
      };
      for (const cue of cues) {
        const mine = me !== null && 'player' in cue && cue.player === me;
        if (cue.kind === 'build') {
          world.build(cue.piece, vertex(cue.vertex), PLAYER_COLORS[cue.player]!, { mine });
        } else if (cue.kind === 'road') {
          const [a, b] = graph.edges[cue.edge]!.vertices;
          world.road(vertex(a), vertex(b), PLAYER_COLORS[cue.player]!, { mine });
        } else if (cue.kind === 'produce') {
          // Jouw kaarten per grondstof naar hun eigen kaart in je hand; die van een ander naar zijn plek.
          const targets = new Map<string, Pt>();
          const target = (p: PlayerId, r: Resource) => {
            const key = p === me ? `${p}:${r}` : String(p);
            let t = targets.get(key);
            if (!t) targets.set(key, (t = cardTarget(p, r, me, stage.current)));
            return t;
          };
          const ids = landing.get(cue) ?? [];
          world.produce(
            cue.hexes.map((h) => ({ at: hex(h.hex), resource: h.resource })),
            cue.cards.map((c, i) => {
              const id = ids[i];
              return {
                from: hex(c.hex),
                to: target(c.player, c.resource),
                resource: c.resource,
                onLand: id === undefined ? undefined : () => arrivals?.land(id),
              };
            }),
            FX_TIMING.produceDelay,
          );
        } else if (cue.kind === 'points') {
          let spot = origin;
          if (cue.edge !== null) {
            const [a, b] = graph.edges[cue.edge]!.vertices.map(vertex) as [Pt, Pt];
            spot = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          }
          world.points(spot, cue.text, PLAYER_COLORS[cue.player]!, { mine });
        } else {
          world.celebrate(origin, [PLAYER_COLORS[cue.player]!, '#ffd23f', '#fbf6e9']);
        }
      }
    } finally {
      at.done();
    }
    start(world);
  }

  function start(world: FxWorld) {
    if (loop.current?.raf) return;
    const el = canvas.current!;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const l = (loop.current = { world, raf: 0, last: performance.now() });
    const frame = (now: number) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      world.step((now - l.last) / 1000);
      l.last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      world.draw(ctx, w, h, readyIcons(icons.current));
      const shake = world.shakeOffset();
      const target = boardElement(stage.current);
      if (shake.x || shake.y) target?.style.setProperty('translate', `${shake.x.toFixed(1)}px ${shake.y.toFixed(1)}px`);
      else target?.style.removeProperty('translate');
      if (world.busy) {
        l.raf = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, w, h);
        l.raf = 0;
      }
    };
    l.raf = requestAnimationFrame(frame);
  }

  if (reduced) return null;
  return (
    <>
      <canvas ref={canvas} className="fx-layer" aria-hidden />
      <div ref={iconHost} hidden aria-hidden>
        {RESOURCES.map((r) => (
          <svg key={r} data-resource={r} xmlns={SVG_NS} viewBox="-12 -12 24 24" width={48} height={48}>
            <ResourceIcon resource={r} x={0} y={0} size={24} />
          </svg>
        ))}
      </div>
    </>
  );
}

/** Het bord zelf in het bordgebied: de scène (groot scherm) of de SVG (telefoon); dat schudt. */
export function boardElement(stage: HTMLElement | null): HTMLElement | SVGSVGElement | null {
  return stage?.querySelector<HTMLElement | SVGSVGElement>(':scope > .board-scene, :scope > svg.board') ?? null;
}

/**
 * Van een plek op het bord (SVG-eenheden) naar het scherm. Met een onzichtbaar puntje in de SVG, zodat
 * ook het gekantelde 3D-bord klopt: de browser rekent de kanteling en het perspectief zelf uit.
 */
export function locator(svg: SVGSVGElement) {
  const probe = document.createElementNS(SVG_NS, 'circle');
  probe.setAttribute('r', '0.5');
  probe.setAttribute('fill', 'none');
  probe.setAttribute('class', 'fx-probe');
  svg.appendChild(probe);
  const at = (x: number, y: number): Pt => {
    probe.setAttribute('cx', String(x));
    probe.setAttribute('cy', String(y));
    const r = probe.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  return Object.assign(at, { done: () => probe.remove() });
}

/**
 * Waar de kaarten van een speler heen vliegen. Jouw kaarten: naar de kaart van die grondstof in je hand
 * (een nieuwe grondstof heeft daar al een lege plek; de teller gaat pas omhoog als de kaart landt). Van
 * een ander: naar zijn stoel of pil aan tafel.
 */
function cardTarget(player: PlayerId, resource: Resource, me: PlayerId | null, stage: HTMLElement | null): Pt {
  if (player === me) {
    const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const p = handPoint(rect(`.dock-hand .card-${resource}`), rect('.dock-hand'), rect('.dock'));
    if (p) return p;
  } else {
    // De eerste die echt op het scherm staat (stoel of pil, afhankelijk van de schermbreedte).
    for (const el of document.querySelectorAll(`[data-player="${player}"]`)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return centre(r);
    }
  }
  const s = stage?.getBoundingClientRect();
  return s ? { x: s.left + s.width / 2, y: s.top + 10 } : { x: window.innerWidth / 2, y: 0 };
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const shown = (r: Box | null): r is Box => r !== null && r.width > 0 && r.height > 0;
const centre = (r: Box): Pt => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/**
 * Het doel in je eigen hand: het midden van de kaart van die grondstof, maar binnen het zichtbare deel
 * van de hand (die schuift op de telefoon). Zonder die kaart: links in je hand, waar je kaarten liggen;
 * zonder hand: het midden van de balk.
 */
export function handPoint(card: Box | null, hand: Box | null, dock: Box | null): Pt | null {
  if (shown(card)) {
    const p = centre(card);
    if (!shown(hand)) return p;
    return { x: Math.min(Math.max(p.x, hand.left), hand.left + hand.width), y: p.y };
  }
  if (shown(hand)) return { x: hand.left + Math.min(hand.width / 2, 60), y: hand.top + hand.height / 2 };
  return shown(dock) ? centre(dock) : null;
}

/** Alleen plaatjes die klaar zijn (een kapot of half geladen plaatje kan niet getekend worden). */
function readyIcons(all: Partial<Record<Resource, HTMLImageElement>>): Partial<Record<Resource, HTMLImageElement>> {
  const ready: Partial<Record<Resource, HTMLImageElement>> = {};
  for (const [r, img] of Object.entries(all) as [Resource, HTMLImageElement][]) if (img.complete && img.naturalWidth > 0) ready[r] = img;
  return ready;
}
