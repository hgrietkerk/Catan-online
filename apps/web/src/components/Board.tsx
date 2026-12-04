import {
  graphForBoard,
  type BoardGraph,
  type GameState,
  type PortType,
  type Resource,
  type Terrain,
} from '@catan-online/engine';

/** Wat het bord nodig heeft; zowel `GameState` als `PlayerView` voldoen hieraan. */
export type BoardData = Pick<GameState, 'board' | 'robber' | 'vertices' | 'edges'>;
import { memo, useRef, type CSSProperties, type ReactElement } from 'react';
import type { BoardLook } from '../game/boardLook';
import { stageGeometry, TILT_DEG, wobble } from '../game/boardTilt';
import { PLAYER_COLORS, RESOURCE_ICON, RESOURCE_LABEL, TERRAIN_LABEL } from '../game/labels';
import { ResourceIcon, TerrainIcon } from './BoardIcons';
import { patternId, TERRAIN_BASE, TerrainDefs } from './TerrainPatterns';
import { castPoints, StandingPiece } from './TiltPieces';

/** Pixels per bordeenheid (straal van een zeshoek). */
const S = 60;

/** Donkere rand per terrein (afgeschuinde tegel). */
const TERRAIN_EDGE: Record<Terrain, string> = {
  forest: '#1d4a2a',
  hills: '#8a3d1e',
  pasture: '#5b8f3f',
  fields: '#a8801c',
  mountains: '#5a5f68',
  desert: '#b5a06a',
};

export interface Highlights {
  vertices: Set<number>;
  edges: Set<number>;
  hexes: Set<number>;
}

/** Na een worp: welke tegels oplichten en welke kaartjes naar jouw hand vliegen. `id` wisselt per worp. */
export interface RollFlash {
  id: number;
  /** Tegels met het gegooide getal (zonder de rover). */
  hexes: number[];
  /** Per eigen dorp of stad aan zo'n tegel: een kaartje van de tegel naar je hand. */
  cards: { hex: number; resource: Resource }[];
}

interface BoardProps {
  state: BoardData;
  flash?: RollFlash;
  highlights: Highlights;
  /** Wat anderen sinds jouw vorige beurt bouwden: licht even op. */
  recent?: { vertices: Set<number>; edges: Set<number> };
  /** Trainingsmodus: de plek die de ultra-bot aanraadt (een ring die zachtjes pulseert, niet klikbaar). */
  tip?: BoardTip | null;
  onVertex: (vertex: number) => void;
  onEdge: (edge: number) => void;
  onHex: (hex: number) => void;
  /** Proef: andere bordweergaven om te vergelijken (per apparaat aan te zetten in het menu). */
  look?: BoardLook;
  /**
   * Groot scherm: het bord in een scène die kan kantelen. `tilt` = schuin als een voorwerp op tafel
   * (dikte, licht en staande stukken), `flat` = plat zoals altijd, maar klaar om te kantelen.
   * Zonder: alleen de platte SVG (telefoon, tablet, achtergrond).
   */
  scene?: 'tilt' | 'flat';
}

/** Hoeveel van het rooster een tegel beslaat: met zandrand (A) ligt het patroon verder naar binnen. */
const tileScale = (look: BoardLook) => (look.sand ? 0.84 : 0.93);

const NO_LOOK: BoardLook = {};

export interface BoardTip {
  vertex?: number;
  edge?: number;
  hex?: number;
}

/** Vaste maten per bordvorm (basisbord of groot bord), één keer berekend. */
interface Layout {
  graph: BoardGraph;
  pos: (v: number) => { x: number; y: number };
  bounds: { x: number; y: number; w: number; h: number };
  hexPoints: string[];
  /** Zeshoek van zee rond het eiland (in pixels). */
  sea: { x: number; y: number }[];
}

/** Zoveel zee (in bordeenheden) tussen de buitenste hoek van het eiland en de rand van de zee. */
const SEA_MARGIN = 1.37;

/**
 * De zee: een zeshoek met platte boven- en onderkant die het eiland op gelijke
 * afstand omsluit (bij het grote bord een uitgerekte zeshoek).
 */
export function seaPolygon(points: { x: number; y: number }[], margin = SEA_MARGIN): { x: number; y: number }[] {
  const normals = [30, 90, 150, 210, 270, 330].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return { x: Math.cos(a), y: Math.sin(a) };
  });
  const reach = normals.map((n) => Math.max(...points.map((p) => p.x * n.x + p.y * n.y)) + margin);
  return normals.map((n, k) => {
    const m = normals[(k + 1) % 6]!;
    const d = reach[k]!;
    const e = reach[(k + 1) % 6]!;
    const det = n.x * m.y - n.y * m.x;
    return { x: (d * m.y - e * n.y) / det, y: (n.x * e - m.x * d) / det };
  });
}

const layouts = new Map<BoardGraph, Layout>();

function layoutFor(graph: BoardGraph): Layout {
  let layout = layouts.get(graph);
  if (layout) return layout;
  const pos = (v: number) => graph.vertices[v]!.position;
  const sea = seaPolygon(graph.vertices.map((v) => v.position)).map((p) => ({ x: p.x * S, y: p.y * S }));
  const xs = sea.map((p) => p.x);
  const ys = sea.map((p) => p.y);
  // Ruimte voor de rand en de schaduw van de zee.
  const pad = 12;
  layout = {
    graph,
    pos,
    bounds: {
      x: Math.min(...xs) - pad,
      y: Math.min(...ys) - pad,
      w: Math.max(...xs) - Math.min(...xs) + 2 * pad,
      h: Math.max(...ys) - Math.min(...ys) + 2 * pad,
    },
    hexPoints: graph.hexes.map((hex) => hex.vertices.map((v) => `${pos(v).x * S},${pos(v).y * S}`).join(' ')),
    sea,
  };
  layouts.set(graph, layout);
  return layout;
}

const pips = (n: number) => 6 - Math.abs(7 - n);

function portLabel(type: PortType) {
  return type === 'generic' ? { ratio: '3:1', icon: '?' } : { ratio: '2:1', icon: RESOURCE_ICON[type] };
}

/** Hoe lang een net gebouwd stuk zijn animatie houdt (ms). */
const FRESH_MS = 1400;

/**
 * Welke stukken zijn net bijgekomen? Die vallen op hun plek (dorp, stad) of
 * tekenen zichzelf (weg). Bij het openen van het bord is niets nieuw.
 */
function useFreshPieces(state: BoardData) {
  const seen = useRef<Pick<BoardData, 'vertices' | 'edges'> | null>(null);
  const born = useRef(new Map<string, number>());
  const now = Date.now();
  const prev = seen.current;
  if (prev && (prev.vertices !== state.vertices || prev.edges !== state.edges)) {
    state.vertices.forEach((b, v) => {
      const old = prev.vertices[v];
      if (b && (!old || old.kind !== b.kind || old.owner !== b.owner)) born.current.set(`v${v}-${b.kind}`, now);
    });
    state.edges.forEach((owner, e) => {
      if (owner !== null && (prev.edges[e] === null || prev.edges[e] === undefined)) born.current.set(`e${e}`, now);
    });
  }
  seen.current = { vertices: state.vertices, edges: state.edges };
  return (key: string) => {
    const t = born.current.get(key);
    return t !== undefined && now - t < FRESH_MS;
  };
}

export const Board = memo(function Board({
  state,
  highlights,
  recent,
  tip,
  onVertex,
  onEdge,
  onHex,
  flash,
  look = NO_LOOK,
  scene,
}: BoardProps) {
  const inset = tileScale(look);
  const { graph, pos, bounds, hexPoints, sea } = layoutFor(graphForBoard(state.board));
  const robber = graph.hexes[state.robber]!.center;
  const fresh = useFreshPieces(state);
  const seaPoints = sea.map((p) => `${p.x},${p.y}`).join(' ');
  const tilted = scene === 'tilt';
  // Gekanteld: rechts van het midden staan de stukken gespiegeld (zijvlak in het licht).
  const midX = bounds.x + bounds.w / 2;
  const standing: { y: number; el: ReactElement }[] = [];
  const svg = (
    <svg
      className={['board', look.sand && 'look-sand', look.pieces && 'look-pieces', look.calm && 'look-calm', tilted && 'tilted']
        .filter(Boolean)
        .join(' ')}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
      role="img"
      aria-label="Speelbord"
    >
      <TerrainDefs />
      {tilted && (
        <defs>
          {/* Eén lichtbron linksboven: de achterste rij iets donkerder, vooraan een zweem licht. */}
          <linearGradient id="eil-light" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1a0f05" stopOpacity={0.24} />
            <stop offset="0.55" stopColor="#1a0f05" stopOpacity={0} />
            <stop offset="1" stopColor="#ffffff" stopOpacity={0.08} />
          </linearGradient>
          <filter id="eil-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>
      )}

      {/* Zee met schaduw op de tafel; gekanteld ook de zijkant van het bord */}
      {tilted ? (
        <>
          <polygon points={seaPoints} transform="translate(30 42)" className="sea-cast" filter="url(#eil-blur)" aria-hidden />
          <polygon points={seaPoints} transform="translate(0 15)" className="sea-side" aria-hidden />
        </>
      ) : (
        <polygon points={seaPoints} transform="translate(0 7)" className="sea-shadow" aria-hidden />
      )}
      <polygon points={seaPoints} className="sea" aria-hidden />

      {/* Branding en zandstrand rond het eiland */}
      <g className="foam" aria-hidden>
        {hexPoints.map((points, i) => (
          <polygon key={i} points={points} />
        ))}
      </g>
      {tilted && (
        <g className="coast-side" transform="translate(0 7)" aria-hidden>
          {hexPoints.map((points, i) => (
            <polygon key={i} points={points} />
          ))}
        </g>
      )}
      <g className="coast" aria-hidden>
        {hexPoints.map((points, i) => (
          <polygon key={i} points={points} />
        ))}
      </g>

      {/* Havens */}
      {state.board.ports.map((port, i) => {
        const [a, b] = graph.edges[port.edge]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const len = Math.hypot(mx, my);
        const cx = (mx + (mx / len) * 0.72) * S;
        const cy = (my + (my / len) * 0.72) * S;
        const { ratio, icon } = portLabel(port.type);
        const title = port.type === 'generic' ? 'Haven 3:1 (elke grondstof)' : `Haven 2:1 (${RESOURCE_LABEL[port.type]})`;
        return (
          <g key={i} className="port">
            <title>{title}</title>
            <line x1={a.x * S} y1={a.y * S} x2={cx} y2={cy} className="pier" />
            <line x1={b.x * S} y1={b.y * S} x2={cx} y2={cy} className="pier" />
            <circle cx={cx} cy={cy + 2} r={S * 0.36} className="port-shadow" />
            <circle cx={cx} cy={cy} r={S * 0.36} className="port-disc" />
            {port.type === 'generic' ? (
              <text x={cx} y={cy - S * 0.06} className="port-icon">
                {icon}
              </text>
            ) : (
              <ResourceIcon resource={port.type} x={cx} y={cy - S * 0.08} size={S * 0.36} />
            )}
            <text x={cx} y={cy + S * 0.24} className="port-ratio">
              {ratio}
            </text>
          </g>
        );
      })}

      {/* Tegels */}
      {graph.hexes.map((hex) => {
        const tile = state.board.hexes[hex.id]!;
        const points = hexPoints[hex.id]!;
        const cx = hex.center.x * S;
        const cy = hex.center.y * S;
        const clickable = highlights.hexes.has(hex.id);
        const red = tile.number === 6 || tile.number === 8;
        const shrink = `translate(${cx} ${cy}) scale(${inset}) translate(${-cx} ${-cy})`;
        // Gekanteld: het getalfiche ligt er net iets scheef op (vast per tegel).
        const tokenTurn = tilted ? `rotate(${Math.round((wobble(hex.id, 5) - 0.5) * 90) / 10} ${cx} ${cy + S * 0.13})` : undefined;
        return (
          <g
            key={hex.id}
            className={`hex${clickable ? ' clickable' : ''}`}
            onClick={clickable ? () => onHex(hex.id) : undefined}
            data-hex={hex.id}
          >
            <title>{`${TERRAIN_LABEL[tile.terrain]}${tile.number ? ` (${tile.number})` : ''}`}</title>
            {/* Losse tegel: iets kleiner dan het rooster, zodat er zandvoegen ontstaan (met A een brede zandrand) */}
            {look.sand && (
              <polygon points={points} transform={`translate(${cx} ${cy}) scale(0.985) translate(${-cx} ${-cy})`} className="hex-frame" />
            )}
            {/* Gekanteld: de dikte van de tegel, in de randkleur van het terrein */}
            {tilted && <polygon points={points} transform={`translate(0 4.5) ${shrink}`} fill={TERRAIN_EDGE[tile.terrain]} className="hex-side" />}
            <g transform={shrink}>
              <polygon points={points} fill={`url(#${patternId(tile.terrain)})`} className="hex-tile" />
              <polygon points={points} fill={TERRAIN_BASE[tile.terrain]} className="hex-soften" />
              {look.calm && <polygon points={points} className="hex-mute" />}
              <polygon points={points} className="hex-bevel" />
              <polygon points={points} className="hex-edge" stroke={TERRAIN_EDGE[tile.terrain]} />
            </g>
            <TerrainIcon terrain={tile.terrain} x={cx} y={cy - S * 0.42} size={S * 0.42} />
            {tile.number !== null && (
              <g className="token" transform={tokenTurn}>
                <rect x={cx - S * 0.27} y={cy - S * 0.12 + 2.5} width={S * 0.54} height={S * 0.5} rx={S * 0.1} className="token-shadow" />
                <rect x={cx - S * 0.27} y={cy - S * 0.12} width={S * 0.54} height={S * 0.5} rx={S * 0.1} className="token-disc" />
                <text x={cx} y={cy + S * 0.09} className={`token-number${red ? ' red' : ''}`}>
                  {tile.number}
                </text>
                {Array.from({ length: pips(tile.number) }, (_, i) => (
                  <circle
                    key={i}
                    cx={cx + (i - (pips(tile.number!) - 1) / 2) * S * 0.07}
                    cy={cy + S * 0.28}
                    r={S * 0.024}
                    className={`pip${red ? ' red' : ''}`}
                  />
                ))}
              </g>
            )}
            {clickable && <polygon points={points} className="hex-highlight" />}
          </g>
        );
      })}

      {/* Gekanteld: licht over het hele bord, achterin iets donkerder */}
      {tilted && <polygon points={seaPoints} fill="url(#eil-light)" className="board-light" aria-hidden />}

      {/* Rover: één element dat naar de nieuwe tegel schuift (gekanteld: staand, met alleen zijn schaduw hier) */}
      {tilted ? (
        <g className="robber-cast" style={{ transform: `translate(${robber.x * S + S * 0.42}px, ${robber.y * S + S * 0.36}px)` }} aria-hidden>
          <polygon points={castPoints('robber', 0, 0)} className="piece-cast" />
        </g>
      ) : (
        <g className="robber" aria-label="Rover" style={{ transform: `translate(${robber.x * S}px, ${robber.y * S}px)` }}>
          <ellipse cx={S * 0.42} cy={S * 0.36} rx={S * 0.16} ry={S * 0.05} className="robber-shadow" />
          <path
            d={`M ${S * 0.3} ${S * 0.36} Q ${S * 0.3} ${-S * 0.02} ${S * 0.42} ${-S * 0.02} Q ${S * 0.54} ${-S * 0.02} ${S * 0.54} ${S * 0.36} Z`}
            className="robber-body"
          />
          <circle cx={S * 0.42} cy={-S * 0.08} r={S * 0.1} className="robber-body" />
        </g>
      )}

      {/* Wegen */}
      {/* Nieuw sinds je vorige beurt: gloed onder wegen */}
      {recent &&
        [...recent.edges].map((e) => {
          if (state.edges[e] === null || state.edges[e] === undefined) return null;
          const [a, b] = graph.edges[e]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
          return <line key={`re${e}`} x1={a.x * S} y1={a.y * S} x2={b.x * S} y2={b.y * S} className="recent-road" />;
        })}

      {state.edges.map((owner, e) => {
        if (owner === null) return null;
        const [a, b] = graph.edges[e]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
        const t = 0.14;
        const x1 = (a.x + (b.x - a.x) * t) * S;
        const y1 = (a.y + (b.y - a.y) * t) * S;
        const x2 = (b.x + (a.x - b.x) * t) * S;
        const y2 = (b.y + (a.y - b.y) * t) * S;
        const line = { x1, y1, x2, y2 };
        if (tilted) {
          // Een houten latje: schaduw naar rechtsvoor, een donkere zijkant, een lichte bovenrand, en net niet recht.
          const turn = Math.round((wobble(e, 1) - 0.5) * 50) / 10;
          const dx = Math.round((wobble(e, 2) - 0.5) * 24) / 10;
          const dy = Math.round((wobble(e, 3) - 0.5) * 24) / 10;
          return (
            <g
              key={e}
              className={fresh(`e${e}`) ? 'road draw' : 'road'}
              transform={`rotate(${turn} ${(x1 + x2) / 2} ${(y1 + y2) / 2}) translate(${dx} ${dy})`}
            >
              <line {...line} transform="translate(5 4)" className="road-cast" />
              <line {...line} transform="translate(0 3)" className="road-side" />
              <line {...line} className="road-outline" />
              <line {...line} stroke={PLAYER_COLORS[owner]} className="road-fill" />
              <line {...line} transform="translate(0 -1.6)" className="road-top" />
            </g>
          );
        }
        return (
          <g key={e} className={fresh(`e${e}`) ? 'road draw' : 'road'}>
            {look.pieces && <line {...line} className="road-halo" />}
            <line {...line} className="road-outline" />
            <line {...line} stroke={PLAYER_COLORS[owner]} className="road-fill" />
          </g>
        );
      })}

      {/* Mogelijke wegen */}
      {[...highlights.edges].map((e) => {
        const [a, b] = graph.edges[e]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
        return (
          <g key={`he${e}`} className="edge-target" onClick={() => onEdge(e)} data-edge={e}>
            <line x1={a.x * S} y1={a.y * S} x2={b.x * S} y2={b.y * S} className="edge-hit" />
            <line
              x1={(a.x * 0.8 + b.x * 0.2) * S}
              y1={(a.y * 0.8 + b.y * 0.2) * S}
              x2={(a.x * 0.2 + b.x * 0.8) * S}
              y2={(a.y * 0.2 + b.y * 0.8) * S}
              className="edge-mark"
            />
          </g>
        );
      })}

      {/* Gebouwen */}
      {state.vertices.map((b, v) => {
        if (!b) return null;
        const { x, y } = pos(v);
        const px = x * S;
        const py = y * S;
        const k = S * (look.pieces ? 0.25 : 0.2);
        const color = PLAYER_COLORS[b.owner];
        const isNew = fresh(`v${v}-${b.kind}`);
        if (tilted) {
          // Staand stuk (in het vlak, buiten de SVG); hier alleen zijn schaduw en de ring als hij net neerkomt.
          const fx = px + (wobble(v, 3) - 0.5) * 4;
          const fy = py + 7 + (wobble(v, 4) - 0.5) * 3;
          const flip = px > midX;
          standing.push({
            y: fy,
            el: (
              <StandingPiece
                key={`${v}-${b.kind}-${b.owner}`}
                kind={b.kind}
                color={color}
                x={fx}
                y={fy}
                bounds={bounds}
                flip={flip}
                drop={isNew}
              />
            ),
          });
          return (
            <g key={`${v}-${b.kind}-${b.owner}`} className={isNew ? 'building-cast drop' : 'building-cast'} aria-hidden>
              <polygon points={castPoints(b.kind, fx, fy, flip)} className="piece-cast" />
              {isNew && <circle cx={px} cy={py} r={S * 0.27} className="ripple" />}
            </g>
          );
        }
        return (
          <g key={`${v}-${b.kind}-${b.owner}`} className={isNew ? 'building drop' : 'building'}>
            <title>{b.kind === 'settlement' ? 'Dorp' : 'Stad'}</title>
            {isNew && <circle cx={px} cy={py} r={S * 0.27} className="ripple" aria-hidden />}
            <ellipse cx={px} cy={py + k * 0.95} rx={k * (b.kind === 'city' ? 1.6 : 1.1)} ry={k * 0.28} className="building-shadow" />
            {/* B: lichte rand om het huis (getekend, geen filter: werkt ook in Safari) */}
            {look.pieces && (
              <g className="building-halo" aria-hidden>
                {b.kind === 'settlement' ? (
                  <>
                    <rect x={px - k * 0.85} y={py - k * 0.15} width={k * 1.7} height={k} />
                    <polygon points={`${px - k * 1.1},${py - k * 0.1} ${px},${py - k * 1.05} ${px + k * 1.1},${py - k * 0.1}`} />
                  </>
                ) : (
                  <>
                    <rect x={px - k * 1.45} y={py - k * 0.25} width={k * 1.6} height={k * 1.15} />
                    <polygon points={`${px - k * 1.65},${py - k * 0.2} ${px - k * 0.65},${py - k * 1.05} ${px + k * 0.35},${py - k * 0.2}`} />
                    <rect x={px + k * 0.05} y={py - k * 1.15} width={k * 1.3} height={k * 2.05} />
                  </>
                )}
              </g>
            )}
            {b.kind === 'settlement' ? (
              <>
                <rect x={px - k * 0.85} y={py - k * 0.15} width={k * 1.7} height={k} fill={color} className="building-body" />
                <polygon points={`${px - k * 1.1},${py - k * 0.1} ${px},${py - k * 1.05} ${px + k * 1.1},${py - k * 0.1}`} fill={color} className="building-roof" />
                <polygon points={`${px},${py - k * 1.05} ${px + k * 1.1},${py - k * 0.1} ${px},${py - k * 0.1}`} className="building-shade" />
                <rect x={px - k * 0.22} y={py + k * 0.3} width={k * 0.44} height={k * 0.55} rx={k * 0.08} className="building-door" />
              </>
            ) : (
              <>
                <rect x={px - k * 1.45} y={py - k * 0.25} width={k * 1.6} height={k * 1.15} fill={color} className="building-body" />
                <polygon points={`${px - k * 1.65},${py - k * 0.2} ${px - k * 0.65},${py - k * 1.05} ${px + k * 0.35},${py - k * 0.2}`} fill={color} className="building-roof" />
                <rect x={px + k * 0.05} y={py - k * 1.15} width={k * 1.3} height={k * 2.05} fill={color} className="building-body" />
                <rect x={px + k * 0.05} y={py - k * 1.15} width={k * 0.55} height={k * 2.05} className="building-shade" />
                <rect x={px - k * 1.0} y={py + k * 0.25} width={k * 0.42} height={k * 0.65} rx={k * 0.08} className="building-door" />
                <rect x={px + k * 0.55} y={py - k * 0.75} width={k * 0.4} height={k * 0.4} rx={k * 0.06} className="building-window" />
              </>
            )}
          </g>
        );
      })}

      {/* Nieuw sinds je vorige beurt: ring om dorpen en steden */}
      {recent &&
        [...recent.vertices].map((v) => {
          if (!state.vertices[v]) return null;
          const { x, y } = pos(v);
          return (
            <circle key={`rv${v}`} cx={x * S} cy={y * S} r={S * 0.36} className="recent-ring">
              <title>Nieuw sinds je vorige beurt</title>
            </circle>
          );
        })}

      {/* Mogelijke bouwplekken */}
      {[...highlights.vertices].map((v) => {
        const { x, y } = pos(v);
        return (
          <g key={`hv${v}`} className="vertex-target" onClick={() => onVertex(v)} data-vertex={v}>
            <circle cx={x * S} cy={y * S} r={S * 0.4} className="vertex-hit" />
            <circle cx={x * S} cy={y * S} r={S * 0.22} className="vertex-glow" />
            <circle cx={x * S} cy={y * S} r={S * 0.13} className="vertex-mark" />
          </g>
        );
      })}
      {/* Trainingsmodus: hier raadt de ultra-bot je aan te bouwen of de rover te zetten */}
      {tip && <TipMark tip={tip} graph={graph} pos={pos} hexPoints={hexPoints} />}
      {/* Na een worp: tegels lichten op en je oogst vliegt naar je hand */}
      {flash?.hexes.map((h) => {
        const c = graph.hexes[h]!.center;
        return (
          <polygon
            key={`f${flash.id}-${h}`}
            points={hexPoints[h]}
            transform={`translate(${c.x * S} ${c.y * S}) scale(${inset}) translate(${-c.x * S} ${-c.y * S})`}
            className="hex-flash"
            aria-hidden
          />
        );
      })}
      {flash?.cards.map((card, i) => {
        const c = graph.hexes[card.hex]!.center;
        const cx = c.x * S;
        const cy = c.y * S;
        const target = bounds.y + bounds.h + 40;
        return (
          <g
            key={`c${flash.id}-${i}`}
            className="fly-card"
            aria-hidden
            style={{
              ['--tx' as string]: `${-cx}px`,
              ['--ty' as string]: `${target - cy}px`,
              animationDelay: `${0.3 + i * 0.12}s`,
            }}
          >
            <rect x={cx - 13} y={cy - 18} width={26} height={36} rx={4} className={`fly-face card-${card.resource}`} />
            <ResourceIcon resource={card.resource} x={cx} y={cy} size={18} />
          </g>
        );
      })}
    </svg>
  );
  if (!scene) return svg;

  // Scène: podium (maat en perspectief) → vlak (de kanteling) → het bord en de staande stukken.
  const stage = stageGeometry(bounds.w, bounds.h, tilted);
  const podium: CSSProperties = {
    width: stage.width,
    aspectRatio: `${bounds.w} / ${bounds.h}`,
    transform: `translate(-50%, ${stage.shift}%)`,
    perspective: stage.perspective,
  };
  standing.sort((a, b) => a.y - b.y);
  return (
    <div className={`board-scene${tilted ? ' tilted' : ''}`} style={{ ['--tilt' as string]: `${TILT_DEG}deg` }}>
      <div className="board-podium" style={podium}>
        <div className="board-plane">
          {svg}
          {tilted && (
            <>
              {standing.map((s) => s.el)}
              <StandingPiece kind="robber" x={robber.x * S + S * 0.42} y={robber.y * S + S * 0.36} bounds={bounds} className="robber-stand" />
            </>
          )}
        </div>
      </div>
    </div>
  );
});

/** De aangeraden plek: een wit gestreepte ring om een hoekpunt, langs een weg of binnen een tegel (met donkere rand voor contrast). */
function TipMark({
  tip,
  graph,
  pos,
  hexPoints,
}: {
  tip: BoardTip;
  graph: BoardGraph;
  pos: (v: number) => { x: number; y: number };
  hexPoints: string[];
}) {
  if (tip.vertex !== undefined && graph.vertices[tip.vertex]) {
    const { x, y } = pos(tip.vertex);
    return (
      <g className="tip" data-tip-vertex={tip.vertex} aria-hidden>
        <circle cx={x * S} cy={y * S} r={S * 0.42} className="tip-under" />
        <circle cx={x * S} cy={y * S} r={S * 0.42} className="tip-line" />
      </g>
    );
  }
  if (tip.edge !== undefined && graph.edges[tip.edge]) {
    const [a, b] = graph.edges[tip.edge]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
    return (
      <g className="tip road" data-tip-edge={tip.edge} aria-hidden>
        <line x1={a.x * S} y1={a.y * S} x2={b.x * S} y2={b.y * S} className="tip-under" />
        <line x1={a.x * S} y1={a.y * S} x2={b.x * S} y2={b.y * S} className="tip-line" />
      </g>
    );
  }
  if (tip.hex !== undefined && graph.hexes[tip.hex]) {
    const c = graph.hexes[tip.hex]!.center;
    return (
      <g className="tip" data-tip-hex={tip.hex} aria-hidden>
        {['tip-under', 'tip-line'].map((cls) => (
          <polygon
            key={cls}
            points={hexPoints[tip.hex!]}
            transform={`translate(${c.x * S} ${c.y * S}) scale(0.86) translate(${-c.x * S} ${-c.y * S})`}
            className={cls}
          />
        ))}
      </g>
    );
  }
  return null;
}
