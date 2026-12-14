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
import { memo, useMemo, useRef, type CSSProperties, type ReactElement } from 'react';
import { stageGeometry, TILT_DEG, wobble } from '../game/boardTilt';
import type { DayPart } from '../game/dayPart';
import { PLAYER_COLORS, RESOURCE_ICON, RESOURCE_LABEL, TERRAIN_LABEL } from '../game/labels';
import { ResourceIcon, TerrainIcon } from './BoardIcons';
import { patternId, TERRAIN_BASE, TerrainDefs } from './TerrainPatterns';
import { RESOURCE_FX_COLOR } from '../game/fx';
import { IslandLife, sailSpots } from './IslandLife';
import { BoatArt, castPoints, PIECE_SCALE, RobberArt, StandingPiece } from './TiltPieces';

/** Pixels per bordeenheid (straal van een zeshoek). */
const S = 60;
/** Idem, voor wie plekken op het bord moet terugvinden (de effectenlaag). */
export const BOARD_UNIT = S;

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

/** Na een worp: welke tegels oplichten (de kaarten vliegen in de effectenlaag). `id` wisselt per worp. */
export interface RollFlash {
  id: number;
  /** Tegels met het gegooide getal (zonder de rover). */
  hexes: number[];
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
  /**
   * Groot scherm: het bord in een scène die kan kantelen. `tilt` = schuin als een voorwerp op tafel
   * (dikte, licht en staande stukken), `flat` = plat zoals altijd, maar klaar om te kantelen.
   * Zonder: alleen de platte SVG (telefoon, tablet, achtergrond).
   */
  scene?: 'tilt' | 'flat';
  /** Tijdens een bouwfilmpje: het stuk op dit hoekpunt even niet tonen (het getekende huis staat ervoor). */
  filmHidden?: number | null;
  /**
   * Dagdeel: overdag zoals altijd; bij schemer warm met een lage zon, 's nachts blauw met lichtjes.
   * Alleen zee en land kleuren mee: getallen, havens, stukken en keuzes blijven goed leesbaar.
   */
  mood?: DayPart;
}

/** Hoeveel van het rooster een tegel beslaat; de rest is een zandvoeg. */
const TILE_SCALE = 0.93;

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
  /** Zeshoek rond het eiland (in pixels): de maat van het bord en het vlak voor licht en zon. */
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

/** Het getalfiche: zijn midden (onder het tegelmidden) en straal, in bordeenheden. */
export const TOKEN_Y = 0.14;
export const TOKEN_R = 0.33;
/**
 * Waar de rover staat (zijn voeten), in tegelstralen vanaf het midden: op het getalfiche, iets naar
 * rechts, zoals je de pion in het echt op het nummer zet. Hij bedekt een stukje van het cijfer.
 */
export const ROBBER_AT = { x: 0.29, y: 0.42 } as const;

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
  scene,
  mood = 'dag',
  filmHidden = null,
}: BoardProps) {
  const inset = TILE_SCALE;
  const { graph, pos, bounds, hexPoints, sea } = layoutFor(graphForBoard(state.board));
  const robber = graph.hexes[state.robber]!.center;
  const fresh = useFreshPieces(state);
  const seaPoints = sea.map((p) => `${p.x},${p.y}`).join(' ');
  const tilted = scene === 'tilt';
  const tinted = mood !== 'dag';
  const ports = portSpots(state.board.ports, graph, pos);
  const terrains = useMemo(() => state.board.hexes.map((h) => h.terrain), [state.board]);
  const portEdges = useMemo(() => state.board.ports.map((p) => p.edge), [state.board]);
  const sails = sailSpots(
    sea,
    ports.flatMap((p) => [{ x: p.cx, y: p.cy }, ...(p.boat ? [{ x: p.bx, y: p.by }] : [])]),
  );
  // Gekanteld: rechts van het midden staan de stukken gespiegeld (zijvlak in het licht).
  const midX = bounds.x + bounds.w / 2;
  const standing: { y: number; el: ReactElement }[] = [];
  const svg = (
    <svg
      className={['board', tilted && 'tilted', tinted && `mood-${mood}`].filter(Boolean).join(' ')}
      viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
      role="img"
      aria-label="Speelbord"
    >
      <TerrainDefs />
      {tinted && <MoodDefs mood={mood} />}
      <defs>
        {/* De vorm van het eiland: licht en zon blijven op het land, het water eromheen is de achtergrond */}
        <clipPath id="eil-island">
          {hexPoints.map((points, i) => (
            <polygon key={i} points={points} />
          ))}
        </clipPath>
        {tilted && (
          /* Eén lichtbron linksboven: de achterste rij iets donkerder, vooraan een zweem licht. */
          <linearGradient id="eil-light" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1a0f05" stopOpacity={0.24} />
            <stop offset="0.55" stopColor="#1a0f05" stopOpacity={0} />
            <stop offset="1" stopColor="#ffffff" stopOpacity={0.08} />
          </linearGradient>
        )}
      </defs>

      {/* Zee en land: bij schemer en 's nachts met een kleurfilter (alleen deze laag) */}
      <g className="ground" filter={tinted ? 'url(#eil-mood)' : undefined}>
        {/* Het eiland ligt in open zee (de achtergrond): rondom ondiep, lichter water */}
        <g className="shallows" aria-hidden>
          {[86, 52].map((width) => (
            <g key={width} className={`shallow shallow-${width}`}>
              {hexPoints.map((points, i) => (
                <polygon key={i} points={points} strokeWidth={width} />
              ))}
            </g>
          ))}
        </g>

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

        {/* Havens: houten steigers vanaf beide hoeken naar een rond dek in zee (het bordje ligt erboven) */}
        {ports.map(({ a, b, cx, cy }, i) => (
          <g key={i} className="pier-pair" aria-hidden>
            {[a, b].map((p, k) => (
              <g key={k}>
                <line x1={p.x * S + 1.5} y1={p.y * S + 2.5} x2={cx + 1.5} y2={cy + 2.5} className="pier-shadow" />
                <line x1={p.x * S} y1={p.y * S} x2={cx} y2={cy} className="pier" />
                <line x1={p.x * S} y1={p.y * S} x2={cx} y2={cy} className="pier-seams" />
              </g>
            ))}
            <circle cx={cx + 1.5} cy={cy + 2.5} r={S * 0.45} className="pier-shadow-disc" />
            <circle cx={cx} cy={cy} r={S * 0.45} className="pier-deck" />
            {[200, 320, 80].map((deg) => (
              <circle
                key={deg}
                cx={cx + Math.cos((deg * Math.PI) / 180) * S * 0.4}
                cy={cy + Math.sin((deg * Math.PI) / 180) * S * 0.4}
                r={S * 0.045}
                className="pier-post"
              />
            ))}
          </g>
        ))}

        {/* Tegels */}
        {graph.hexes.map((hex) => {
          const tile = state.board.hexes[hex.id]!;
          const points = hexPoints[hex.id]!;
          const cx = hex.center.x * S;
          const cy = hex.center.y * S;
          const clickable = highlights.hexes.has(hex.id);
          const shrink = `translate(${cx} ${cy}) scale(${inset}) translate(${-cx} ${-cy})`;
          return (
            <g
              key={hex.id}
              className={`hex${clickable ? ' clickable' : ''}`}
              onClick={clickable ? () => onHex(hex.id) : undefined}
              data-hex={hex.id}
            >
              <title>{`${TERRAIN_LABEL[tile.terrain]}${tile.number ? ` (${tile.number})` : ''}`}</title>
              {/* Losse tegel: iets kleiner dan het rooster, zodat er zandvoegen ontstaan */}
              {/* Gekanteld: de dikte van de tegel, in de randkleur van het terrein */}
              {tilted && <polygon points={points} transform={`translate(0 4.5) ${shrink}`} fill={TERRAIN_EDGE[tile.terrain]} className="hex-side" />}
              <g transform={shrink}>
                <polygon points={points} fill={`url(#${patternId(tile.terrain)})`} className="hex-tile" />
                <polygon points={points} fill={TERRAIN_BASE[tile.terrain]} className="hex-soften" />
                <polygon points={points} className="hex-bevel" />
                <polygon points={points} className="hex-edge" stroke={TERRAIN_EDGE[tile.terrain]} />
              </g>
              <TerrainIcon terrain={tile.terrain} x={cx} y={cy - S * 0.42} size={S * 0.42} />
            </g>
          );
        })}

        {/* Het levende eiland: bomen, schapen, molens, rook en branding (kleurt mee met het dagdeel) */}
        <IslandLife graph={graph} terrains={terrains} portEdges={portEdges} unit={S} />
      </g>

      {/* Om en om ligt bij een haven een bootje dat zacht dobbert (gekanteld: rechtop, als staand stuk) */}
      <g className="boats" aria-hidden>
        {ports.map(({ port, bx, by, cx, boat }, i) => {
          if (!boat) return null;
          const flip = bx < cx;
          if (tilted) {
            standing.push({
              y: by,
              el: (
                <StandingPiece
                  key={`boat${i}`}
                  kind="boat"
                  x={bx}
                  y={by}
                  bounds={bounds}
                  flip={flip}
                  flag={portFlag(port.type)}
                  style={{ ['--bob' as string]: `${-(i * 0.7) % 3}s` }}
                />
              ),
            });
            return <ellipse key={i} cx={bx} cy={by} rx={S * 0.3} ry={S * 0.07} className="boat-wake" />;
          }
          return (
            <g key={i} filter={tinted ? 'url(#eil-mood)' : undefined}>
              <ellipse cx={bx} cy={by} rx={S * 0.3} ry={S * 0.07} className="boat-wake" />
              <g transform={`translate(${bx} ${by}) scale(${flip ? -PIECE_SCALE : PIECE_SCALE} ${PIECE_SCALE})`}>
                <g className="boat" style={{ ['--bob' as string]: `${-(i * 0.7) % 3}s` }}>
                  <BoatArt flag={portFlag(port.type)} />
                </g>
              </g>
            </g>
          );
        })}
        {/* Twee zeilbootjes die in open zee heen en weer varen */}
        {sails.map((p, i) => {
          const drift = { ['--d' as string]: `${-(i * 23 + 7)}s` } as CSSProperties;
          if (tilted) {
            standing.push({
              y: p.y,
              el: <StandingPiece key={`sail${i}`} kind="boat" x={p.x} y={p.y} bounds={bounds} flag={SAIL_FLAG} className="sail" style={drift} />,
            });
            return null;
          }
          return (
            <g key={`sail${i}`} filter={tinted ? 'url(#eil-mood)' : undefined} transform={`translate(${p.x} ${p.y})`}>
              <g className="sail" style={drift}>
                <ellipse cx={0} cy={0} rx={S * 0.26} ry={S * 0.06} className="boat-wake" />
                <g transform={`scale(${PIECE_SCALE * 0.85})`}>
                  <g className="boat" style={{ ['--bob' as string]: `${-i * 1.3}s` }}>
                    <BoatArt flag={SAIL_FLAG} />
                  </g>
                </g>
              </g>
            </g>
          );
        })}
      </g>

      {/* Schemer: een lage zon linksboven; nacht: licht bij huizen en havens, vuurvliegjes in het bos */}
      {tinted && (
        <MoodLights mood={mood} state={state} graph={graph} pos={pos} seaPoints={seaPoints} ports={ports} />
      )}

      {/* Havenbordjes */}
      {ports.map(({ port, cx, cy }, i) => {
        const { ratio, icon } = portLabel(port.type);
        const title = port.type === 'generic' ? 'Haven 3:1 (elke grondstof)' : `Haven 2:1 (${RESOURCE_LABEL[port.type]})`;
        return (
          <g key={i} className="port">
            <title>{title}</title>
            <circle cx={cx} cy={cy + 2} r={S * 0.34} className="port-shadow" />
            <circle cx={cx} cy={cy} r={S * 0.34} className="port-disc" />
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

      {/* Getalfiches (klikken gaan erdoorheen naar de tegel) */}
      <g className="tokens">
        {graph.hexes.map((hex) => {
          const number = state.board.hexes[hex.id]!.number;
          if (number === null) return null;
          const cx = hex.center.x * S;
          const cy = hex.center.y * S;
          const red = number === 6 || number === 8;
          // Gekanteld: het getalfiche ligt er net iets scheef op (vast per tegel).
          const ty = cy + S * TOKEN_Y;
          const tokenTurn = tilted ? `rotate(${Math.round((wobble(hex.id, 5) - 0.5) * 90) / 10} ${cx} ${ty})` : undefined;
          const r = S * TOKEN_R;
          const dots = pips(number);
          return (
            <g key={hex.id} className="token" transform={tokenTurn}>
              <circle cx={cx + 1.5} cy={ty + (tilted ? 5 : 3)} r={r} className="token-shadow" />
              {/* Gekanteld: de dikte van het fiche */}
              {tilted && <circle cx={cx} cy={ty + 2.5} r={r} className="token-side" />}
              <circle cx={cx} cy={ty} r={r} className="token-rim" />
              <circle cx={cx} cy={ty - 1.2} r={r - 2.4} className="token-disc" />
              <text x={cx} y={ty - S * 0.07} className={`token-number${red ? ' red' : ''}`}>
                {number}
              </text>
              {Array.from({ length: dots }, (_, i) => (
                <circle key={i} cx={cx + (i - (dots - 1) / 2) * S * 0.076} cy={ty + S * 0.175} r={S * 0.03} className={`pip${red ? ' red' : ''}`} />
              ))}
            </g>
          );
        })}
      </g>

      {/* Tegels waar de rover heen kan */}
      {graph.hexes.map((hex) =>
        highlights.hexes.has(hex.id) ? (
          <polygon key={`hh${hex.id}`} points={hexPoints[hex.id]} className="hex-highlight" onClick={() => onHex(hex.id)} />
        ) : null,
      )}

      {/* Gekanteld: licht over het hele bord, achterin iets donkerder */}
      {tilted && <polygon points={seaPoints} fill="url(#eil-light)" clipPath="url(#eil-island)" className="board-light" aria-hidden />}

      {/* Rover: één element dat naar de nieuwe tegel schuift (gekanteld: staand, met alleen zijn schaduw hier) */}
      {tilted ? (
        <g className="robber-cast" style={{ transform: `translate(${(robber.x + ROBBER_AT.x) * S}px, ${(robber.y + ROBBER_AT.y) * S}px)` }} aria-hidden>
          <polygon points={castPoints('robber', 0, 0)} className="piece-cast" />
        </g>
      ) : (
        <g className="robber" aria-label="Rover" style={{ transform: `translate(${robber.x * S}px, ${robber.y * S}px)` }}>
          <ellipse cx={S * (ROBBER_AT.x + 0.04)} cy={S * ROBBER_AT.y} rx={S * 0.2} ry={S * 0.055} className="robber-shadow" />
          <g transform={`translate(${S * ROBBER_AT.x} ${S * ROBBER_AT.y}) scale(${PIECE_SCALE})`}>
            <RobberArt />
          </g>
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
        // Plat: een lichte rand om de weg, zodat de spelerskleur loskomt van de tegels.
        return (
          <g key={e} className={fresh(`e${e}`) ? 'road draw' : 'road'}>
            <line {...line} className="road-halo" />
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
        const k = S * 0.25;
        const color = PLAYER_COLORS[b.owner];
        const isNew = fresh(`v${v}-${b.kind}`);
        const hidden = filmHidden === v ? ' film-hidden' : '';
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
                className={hidden.trim() || undefined}
              />
            ),
          });
          return (
            <g key={`${v}-${b.kind}-${b.owner}`} className={(isNew ? 'building-cast drop' : 'building-cast') + hidden} aria-hidden>
              <polygon points={castPoints(b.kind, fx, fy, flip)} className="piece-cast" />
              {isNew && <circle cx={px} cy={py} r={S * 0.27} className="ripple" />}
            </g>
          );
        }
        return (
          <g key={`${v}-${b.kind}-${b.owner}`} className={(isNew ? 'building drop' : 'building') + hidden}>
            <title>{b.kind === 'settlement' ? 'Dorp' : 'Stad'}</title>
            {isNew && <circle cx={px} cy={py} r={S * 0.27} className="ripple" aria-hidden />}
            <ellipse cx={px} cy={py + k * 0.95} rx={k * (b.kind === 'city' ? 1.6 : 1.1)} ry={k * 0.28} className="building-shadow" />
            {/* Lichte rand om het huis (getekend, geen filter: werkt ook in Safari) */}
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
            <circle key={`rv${v}`} cx={x * S} cy={y * S} r={S * 0.36} className={filmHidden === v ? 'recent-ring film-hidden' : 'recent-ring'}>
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
            <circle cx={x * S} cy={y * S} r={S * 0.18} className="vertex-glow" />
            <circle cx={x * S} cy={y * S} r={S * 0.13} className="vertex-mark" />
          </g>
        );
      })}
      {/* Trainingsmodus: hier raadt de ultra-bot je aan te bouwen of de rover te zetten */}
      {tip && <TipMark tip={tip} graph={graph} pos={pos} hexPoints={hexPoints} />}
      {/* Na een worp: tegels lichten op */}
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
    <div
      className={['board-scene', tilted && 'tilted', tinted && `mood-${mood}`].filter(Boolean).join(' ')}
      style={{ ['--tilt' as string]: `${TILT_DEG}deg` }}
    >
      <div className="board-podium" style={podium}>
        <div className="board-plane">
          {svg}
          {tilted && (
            <>
              {standing.map((s) => s.el)}
              <StandingPiece kind="robber" x={(robber.x + ROBBER_AT.x) * S} y={(robber.y + ROBBER_AT.y) * S} bounds={bounds} className="robber-stand" />
            </>
          )}
        </div>
      </div>
    </div>
  );
});

interface PortSpot {
  port: BoardData['board']['ports'][number];
  /** De twee hoeken aan de kust waar de steigers beginnen (bordeenheden). */
  a: { x: number; y: number };
  b: { x: number; y: number };
  /** Het havenbordje in zee (pixels). */
  cx: number;
  cy: number;
  /** Waar het bootje ligt (pixels, de waterlijn): naast het dek, aan de kant die verder weg ligt op het scherm. */
  bx: number;
  by: number;
  /**
   * Om en om ligt er een bootje: rond het eiland geteld (vanaf boven, met de klok mee) bij de tweede,
   * vierde, … haven. Bij een oneven aantal liggen er zo nooit twee bootjes naast elkaar.
   */
  boat: boolean;
}

/** Waar de havens liggen: steigers vanaf de kust, het bordje iets verder in zee. */
function portSpots(ports: BoardData['board']['ports'], graph: BoardGraph, pos: (v: number) => { x: number; y: number }): PortSpot[] {
  const angle = (port: BoardData['board']['ports'][number]) => {
    const [a, b] = graph.edges[port.edge]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
    // Vanaf boven (−90°) met de klok mee: 0 tot 2π.
    return (Math.atan2(a.y + b.y, a.x + b.x) + Math.PI * 2.5) % (Math.PI * 2);
  };
  const order = ports.map((port, i) => ({ i, at: angle(port) })).sort((p, q) => p.at - q.at);
  const rank = new Map(order.map((o, k) => [o.i, k]));
  return ports.map((port, i) => {
    const [a, b] = graph.edges[port.edge]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const len = Math.hypot(mx, my);
    const nx = mx / len;
    const ny = my / len;
    const cx = (mx + nx * 0.72) * S;
    const cy = (my + ny * 0.72) * S;
    // Langs de kust opzij, en dan naar boven op het scherm: het zeil steekt dan nooit voor het bordje.
    let tx = -ny;
    let ty = nx;
    if (ty > 0.01 || (Math.abs(ty) <= 0.01 && tx < 0)) {
      tx = -tx;
      ty = -ty;
    }
    return { port, a, b, cx, cy, bx: cx + (tx * 0.6 + nx * 0.06) * S, by: cy + (ty * 0.6 + ny * 0.06) * S, boat: rank.get(i)! % 2 === 1 };
  });
}

/** De wimpel van de zeilbootjes in open zee. */
const SAIL_FLAG = '#e04f3a';

/** De wimpel van het havenbootje: de kleur van de grondstof, wit bij een 3:1-haven. */
function portFlag(type: PortType): string {
  return type === 'generic' ? '#ffffff' : RESOURCE_FX_COLOR[type];
}

/**
 * Kleur per dagdeel, als filter op zee en land: eerst wat grauwer, dan vermenigvuldigd met een
 * tint (net als een gekleurde lamp). sRGB, zodat de tint precies klopt.
 */
const MOOD_FILTER: Record<Exclude<DayPart, 'dag'>, { saturate: number; tint: [number, number, number] }> = {
  schemer: { saturate: 1.05, tint: [1, 0.86, 0.68] },
  // Nacht: blauw, maar licht genoeg om elk terrein aan zijn kleur te herkennen.
  nacht: { saturate: 0.88, tint: [0.7, 0.76, 0.95] },
};

function MoodDefs({ mood }: { mood: DayPart }) {
  if (mood === 'dag') return null;
  const { saturate, tint } = MOOD_FILTER[mood];
  const [r, g, b] = tint;
  return (
    <defs>
      <filter id="eil-mood" colorInterpolationFilters="sRGB">
        <feColorMatrix type="saturate" values={String(saturate)} />
        <feColorMatrix type="matrix" values={`${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`} />
      </filter>
      {/* Lage zon linksboven */}
      <radialGradient id="eil-sun" cx="0.08" cy="0" r="0.95">
        <stop offset="0" stopColor="#ffaa46" stopOpacity={0.5} />
        <stop offset="1" stopColor="#ff7828" stopOpacity={0} />
      </radialGradient>
      {/* Lamplicht: warm in het midden, zacht uitlopend */}
      <radialGradient id="eil-lamp">
        <stop offset="0" stopColor="#ffd27a" stopOpacity={0.85} />
        <stop offset="0.45" stopColor="#ffc35a" stopOpacity={0.38} />
        <stop offset="1" stopColor="#ffb040" stopOpacity={0} />
      </radialGradient>
    </defs>
  );
}

/** Vuurvliegjes per bostegel. */
const FIREFLIES = 4;

function MoodLights({
  mood,
  state,
  graph,
  pos,
  seaPoints,
  ports,
}: {
  mood: DayPart;
  state: BoardData;
  graph: BoardGraph;
  pos: (v: number) => { x: number; y: number };
  seaPoints: string;
  ports: PortSpot[];
}) {
  if (mood === 'schemer') {
    return (
      <g className="mood-lights" aria-hidden>
        <polygon points={seaPoints} fill="url(#eil-sun)" clipPath="url(#eil-island)" className="mood-sun" />
      </g>
    );
  }
  if (mood !== 'nacht') return null;
  return (
    <g className="mood-lights" aria-hidden>
      {/* Licht uit de ramen valt om het huis op de grond */}
      {state.vertices.map((b, v) => {
        if (!b) return null;
        const { x, y } = pos(v);
        return <circle key={`l${v}`} cx={x * S} cy={y * S} r={S * (b.kind === 'city' ? 0.85 : 0.6)} fill="url(#eil-lamp)" className="mood-lamp" />;
      })}
      {/* Een lantaarn aan elke haven */}
      {ports.map(({ cx, cy }, i) => (
        <circle key={`p${i}`} cx={cx} cy={cy} r={S * 0.62} fill="url(#eil-lamp)" className="mood-lamp" />
      ))}
      {/* Vuurvliegjes in het bos (vaste plekken per tegel, elk in een eigen ritme) */}
      {graph.hexes.flatMap((hex) => {
        if (state.board.hexes[hex.id]!.terrain !== 'forest') return [];
        return Array.from({ length: FIREFLIES }, (_, k) => {
          const angle = wobble(hex.id, 20 + k) * Math.PI * 2;
          const dist = 0.25 + wobble(hex.id, 30 + k) * 0.5;
          const x = (hex.center.x + Math.cos(angle) * dist) * S;
          const y = (hex.center.y + Math.sin(angle) * dist * 0.85) * S;
          const style: CSSProperties = {
            animationDuration: `${(3.2 + wobble(hex.id, 40 + k) * 2.4).toFixed(1)}s`,
            animationDelay: `${(-wobble(hex.id, 50 + k) * 4).toFixed(1)}s`,
          };
          return <circle key={`f${hex.id}-${k}`} cx={x} cy={y} r={2.2} className="firefly" style={style} />;
        });
      })}
    </g>
  );
}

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
