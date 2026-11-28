import { STANDARD_GRAPH as graph, TERRAIN_RESOURCE, type GameState, type PortType, type Terrain } from '@catan-online/engine';

/** Wat het bord nodig heeft; zowel `GameState` als `PlayerView` voldoen hieraan. */
export type BoardData = Pick<GameState, 'board' | 'robber' | 'vertices' | 'edges'>;
import { memo } from 'react';
import { PLAYER_COLORS, RESOURCE_ICON, RESOURCE_LABEL, TERRAIN_LABEL } from '../game/labels';
import { patternId, TerrainDefs } from './TerrainPatterns';

/** Pixels per bordeenheid (straal van een zeshoek). */
const S = 60;

const TERRAIN_PATTERN: Record<Terrain, string> = {
  forest: '🌲',
  hills: '🧱',
  pasture: '🐑',
  fields: '🌾',
  mountains: '⛰️',
  desert: '🏜️',
};

export interface Highlights {
  vertices: Set<number>;
  edges: Set<number>;
  hexes: Set<number>;
}

interface BoardProps {
  state: BoardData;
  /** Tegels die zojuist iets opbrachten (zwevende "+"); `id` wisselt per worp. */
  flash?: { id: number; hexes: number[] };
  highlights: Highlights;
  onVertex: (vertex: number) => void;
  onEdge: (edge: number) => void;
  onHex: (hex: number) => void;
}

const pos = (v: number) => graph.vertices[v]!.position;

const bounds = (() => {
  const xs = graph.vertices.map((v) => v.position.x);
  const ys = graph.vertices.map((v) => v.position.y);
  const margin = 1.3;
  return {
    x: (Math.min(...xs) - margin) * S,
    y: (Math.min(...ys) - margin) * S,
    w: (Math.max(...xs) - Math.min(...xs) + 2 * margin) * S,
    h: (Math.max(...ys) - Math.min(...ys) + 2 * margin) * S,
  };
})();

const pips = (n: number) => 6 - Math.abs(7 - n);

const hexPoints = graph.hexes.map((hex) => hex.vertices.map((v) => `${pos(v).x * S},${pos(v).y * S}`).join(' '));

function portLabel(type: PortType) {
  return type === 'generic' ? { ratio: '3:1', icon: '?' } : { ratio: '2:1', icon: RESOURCE_ICON[type] };
}

export const Board = memo(function Board({ state, highlights, onVertex, onEdge, onHex, flash }: BoardProps) {
  const robber = graph.hexes[state.robber]!.center;
  return (
    <svg
      className="board"
      viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
      role="img"
      aria-label="Speelbord"
    >
      <TerrainDefs />
      <rect x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} className="sea" rx={S * 0.6} />
      <rect x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} fill="url(#sea-waves)" rx={S * 0.6} />

      {/* Zandstrand rond het eiland */}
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
            <circle cx={cx} cy={cy} r={S * 0.36} className="port-disc" />
            <text x={cx} y={cy - S * 0.04} className="port-icon">
              {icon}
            </text>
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
        return (
          <g
            key={hex.id}
            className={`hex${clickable ? ' clickable' : ''}`}
            onClick={clickable ? () => onHex(hex.id) : undefined}
            data-hex={hex.id}
          >
            <title>
              {TERRAIN_LABEL[tile.terrain]}
              {tile.number ? ` (${tile.number})` : ''}
            </title>
            <polygon points={points} fill={`url(#${patternId(tile.terrain)})`} className="hex-tile" />
            <polygon points={points} className="hex-bevel" />
            <text x={cx} y={cy - S * 0.5} className="terrain-icon">
              {TERRAIN_PATTERN[tile.terrain]}
            </text>
            {tile.number !== null && (
              <g className="token">
                <circle cx={cx} cy={cy + S * 0.08} r={S * 0.33} className="token-disc" />
                <text x={cx} y={cy + S * 0.12} className={`token-number${red ? ' red' : ''}`}>
                  {tile.number}
                </text>
                {Array.from({ length: pips(tile.number) }, (_, i) => (
                  <circle
                    key={i}
                    cx={cx + (i - (pips(tile.number!) - 1) / 2) * S * 0.075}
                    cy={cy + S * 0.3}
                    r={S * 0.025}
                    className={`pip${red ? ' red' : ''}`}
                  />
                ))}
              </g>
            )}
            {clickable && <polygon points={points} className="hex-highlight" />}
          </g>
        );
      })}

      {/* Rover: één element dat naar de nieuwe tegel schuift */}
      <g
        className="robber"
        aria-label="Rover"
        style={{ transform: `translate(${robber.x * S}px, ${robber.y * S}px)` }}
      >
        <ellipse cx={S * 0.42} cy={S * 0.36} rx={S * 0.16} ry={S * 0.05} className="robber-shadow" />
        <path
          d={`M ${S * 0.3} ${S * 0.36} Q ${S * 0.3} ${-S * 0.02} ${S * 0.42} ${-S * 0.02} Q ${S * 0.54} ${-S * 0.02} ${S * 0.54} ${S * 0.36} Z`}
          className="robber-body"
        />
        <circle cx={S * 0.42} cy={-S * 0.08} r={S * 0.1} className="robber-body" />
      </g>

      {/* Wegen */}
      {state.edges.map((owner, e) => {
        if (owner === null) return null;
        const [a, b] = graph.edges[e]!.vertices.map(pos) as [{ x: number; y: number }, { x: number; y: number }];
        const t = 0.14;
        const x1 = (a.x + (b.x - a.x) * t) * S;
        const y1 = (a.y + (b.y - a.y) * t) * S;
        const x2 = (b.x + (a.x - b.x) * t) * S;
        const y2 = (b.y + (a.y - b.y) * t) * S;
        return (
          <g key={e} className="road">
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="road-outline" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={PLAYER_COLORS[owner]} className="road-fill" />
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
        const k = S * 0.2;
        const d =
          b.kind === 'settlement'
            ? `M ${px - k} ${py + k * 0.8} V ${py - k * 0.2} L ${px} ${py - k} L ${px + k} ${py - k * 0.2} V ${py + k * 0.8} Z`
            : `M ${px - k * 1.4} ${py + k} V ${py - k * 0.1} L ${px - k * 0.8} ${py - k * 0.7} L ${px - k * 0.2} ${py - k * 0.1} V ${py - k * 0.6} H ${px + k * 1.4} V ${py + k} Z`;
        return (
          <path key={`${v}-${b.kind}-${b.owner}`} d={d} fill={PLAYER_COLORS[b.owner]} className="building">
            <title>{b.kind === 'settlement' ? 'Dorp' : 'Stad'}</title>
          </path>
        );
      })}

      {/* Mogelijke bouwplekken */}
      {[...highlights.vertices].map((v) => {
        const { x, y } = pos(v);
        return (
          <g key={`hv${v}`} className="vertex-target" onClick={() => onVertex(v)} data-vertex={v}>
            <circle cx={x * S} cy={y * S} r={S * 0.4} className="vertex-hit" />
            <circle cx={x * S} cy={y * S} r={S * 0.12} className="vertex-mark" />
          </g>
        );
      })}
      {/* Opbrengst na een worp */}
      {flash?.hexes.map((h) => {
        const tile = state.board.hexes[h]!;
        const resource = TERRAIN_RESOURCE[tile.terrain];
        if (!resource) return null;
        const c = graph.hexes[h]!.center;
        return (
          <text key={`${flash.id}-${h}`} x={c.x * S} y={c.y * S - S * 0.2} className="gain-float" aria-hidden>
            +{RESOURCE_ICON[resource]}
          </text>
        );
      })}
    </svg>
  );
});
