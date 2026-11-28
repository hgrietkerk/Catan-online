/**
 * Eigen, eenvoudige vector-iconen voor het bord (zien er op elk apparaat
 * hetzelfde uit, in tegenstelling tot emoji). Getekend in een vak van 24×24
 * rond (0, 0) en geschaald naar `size`.
 */
import type { DevCardType, Resource, Terrain } from '@catan-online/engine';

const RESOURCE_TERRAIN: Record<Resource, Terrain> = {
  wood: 'forest',
  brick: 'hills',
  wool: 'pasture',
  grain: 'fields',
  ore: 'mountains',
};

export function ResourceIcon({ resource, x, y, size }: { resource: Resource; x: number; y: number; size: number }) {
  return <TerrainIcon terrain={RESOURCE_TERRAIN[resource]} x={x} y={y} size={size} />;
}

export function TerrainIcon({ terrain, x, y, size }: { terrain: Terrain; x: number; y: number; size: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size / 24})`} className="board-icon" aria-hidden>
      {ICONS[terrain]}
    </g>
  );
}

const outline = { stroke: '#2a2418', strokeWidth: 1.1, strokeLinejoin: 'round' as const };

const ICONS: Record<Terrain, JSX.Element> = {
  forest: (
    <>
      <rect x={-1.6} y={6} width={3.2} height={5} rx={0.8} fill="#6b4524" {...outline} />
      <polygon points="0,-11 -8,1 8,1" fill="#2f7a44" {...outline} />
      <polygon points="0,-6 -9.5,7 9.5,7" fill="#2a6e3d" {...outline} />
      <polygon points="0,-11 -3,-6.4 0,-5.4" fill="#5fb071" />
      <polygon points="0,-6 -4,-0.6 0,0.6" fill="#55a467" />
    </>
  ),
  pasture: (
    <>
      <line x1={-5} y1={5} x2={-5} y2={10} stroke="#2f2f2f" strokeWidth={1.8} strokeLinecap="round" />
      <line x1={3} y1={5} x2={3} y2={10} stroke="#2f2f2f" strokeWidth={1.8} strokeLinecap="round" />
      <path
        d="M -9 2 a 3.5 3.5 0 0 1 2 -6 a 4 4 0 0 1 7 -2 a 4 4 0 0 1 6.5 3 a 3.5 3.5 0 0 1 -1 6.5 a 4 4 0 0 1 -7 1 a 4 4 0 0 1 -7.5 -2.5 Z"
        fill="#fbfaf4"
        {...outline}
      />
      <ellipse cx={8.6} cy={-1.4} rx={3.2} ry={2.6} fill="#3a3a3a" {...outline} />
      <circle cx={9.6} cy={-2} r={0.6} fill="#ffffff" />
    </>
  ),
  fields: (
    <>
      <path d="M 0 11 C 0 4 0 -2 0 -10" stroke="#9a6a12" strokeWidth={1.6} fill="none" strokeLinecap="round" />
      {[-7, -3, 1, 5].map((yy, i) => (
        <g key={i}>
          <ellipse cx={-2.8} cy={yy} rx={2.4} ry={1.3} transform={`rotate(-35 -2.8 ${yy})`} fill="#f2cf5b" {...outline} />
          <ellipse cx={2.8} cy={yy} rx={2.4} ry={1.3} transform={`rotate(35 2.8 ${yy})`} fill="#f2cf5b" {...outline} />
        </g>
      ))}
      <ellipse cx={0} cy={-10.5} rx={1.4} ry={2.2} fill="#f2cf5b" {...outline} />
    </>
  ),
  hills: (
    <>
      {[
        [-9, -6, 9],
        [-4.5, 0, 9],
        [-9, 6, 9],
        [0, -6, 9],
        [4.5, 0, 9],
        [0, 6, 9],
      ].map(([bx, by, w], i) => (
        <rect key={i} x={bx} y={by! - 2.6} width={w} height={5.2} rx={1.2} fill={i % 2 ? '#e39a72' : '#d9855a'} {...outline} />
      ))}
    </>
  ),
  mountains: (
    <>
      <path d="M -10 7 C -10 1 -4 -1 -2 3 C -1 6 -4 8 -10 7 Z" fill="#b9bec6" {...outline} />
      <path d="M -6 0 C -7 -7 1 -10 4 -6 C 7 -2 4 3 -1 3 C -4 3 -5.5 2 -6 0 Z" fill="#dde1e6" {...outline} />
      <path d="M 1 8 C -1 3 5 0 9 2 C 12 4 10 9 6 9 C 4 9 2 9 1 8 Z" fill="#c9ced5" {...outline} />
      <path d="M -2 -6 C 0 -8 3 -7.5 4 -5.6" stroke="#ffffff" strokeWidth={1.2} fill="none" strokeLinecap="round" />
    </>
  ),
  desert: (
    <>
      <path
        d="M -1.6 11 V -8 a 1.6 1.6 0 0 1 3.2 0 V 11 Z M 1.6 2 H 4 a 1.4 1.4 0 0 0 1.4 -1.4 V -4 a 1.3 1.3 0 0 1 2.6 0 V 1 a 3.5 3.5 0 0 1 -3.5 3.5 H 1.6 Z M -1.6 -1 H -4.4 a 1.4 1.4 0 0 1 -1.4 -1.4 V -6 a 1.3 1.3 0 0 0 -2.6 0 V -1.8 a 3.5 3.5 0 0 0 3.5 3.5 H -1.6 Z"
        fill="#5f9a4c"
        {...outline}
      />
      <line x1={-8} y1={11} x2={9} y2={11} stroke="#b89b5c" strokeWidth={1.4} strokeLinecap="round" />
    </>
  ),
};

/** Losse SVG met een grondstoficoon op een licht rondje (voor kaarten en kosten). */
export function ResourceBadge({ resource, size, plain }: { resource: Resource; size: number; plain?: boolean }) {
  return (
    <svg viewBox="-12 -12 24 24" width={size} height={size} className="icon-svg" aria-hidden>
      {!plain && <circle r={11.5} className="icon-medallion" />}
      <ResourceIcon resource={resource} x={0} y={0} size={plain ? 22 : 17} />
    </svg>
  );
}

const pieceStroke = { stroke: '#1b1b1b', strokeWidth: 1.4, strokeLinejoin: 'round' as const };

/** Speelstuk (weg, dorp, stad) in de kleur van de speler. */
export function PieceIcon({ kind, color, size }: { kind: 'road' | 'settlement' | 'city'; color: string; size: number }) {
  return (
    <svg viewBox="-12 -12 24 24" width={size} height={size} className="icon-svg" aria-hidden>
      {kind === 'road' && <rect x={-11} y={-2.8} width={22} height={5.6} rx={2} transform="rotate(-35)" fill={color} {...pieceStroke} />}
      {kind === 'settlement' && (
        <>
          <rect x={-7} y={-1} width={14} height={9.5} fill={color} {...pieceStroke} />
          <polygon points="-9.2,-0.6 0,-9.6 9.2,-0.6" fill={color} {...pieceStroke} />
          <polygon points="0,-9.6 9.2,-0.6 0,-0.6" fill="rgb(0 0 0 / 0.25)" />
          <rect x={-1.8} y={3} width={3.6} height={5.5} rx={0.6} fill="rgb(0 0 0 / 0.45)" />
        </>
      )}
      {kind === 'city' && (
        <g transform="translate(1.2 1.6)">
          <rect x={-11.6} y={-2} width={12.8} height={9.2} fill={color} {...pieceStroke} />
          <polygon points="-13.2,-1.6 -5.2,-8.4 2.8,-1.6" fill={color} {...pieceStroke} />
          <rect x={0.4} y={-9.2} width={10.4} height={16.4} fill={color} {...pieceStroke} />
          <rect x={0.4} y={-9.2} width={4.4} height={16.4} fill="rgb(0 0 0 / 0.25)" />
          <rect x={-8} y={2} width={3.4} height={5.2} rx={0.6} fill="rgb(0 0 0 / 0.45)" />
          <rect x={4.4} y={-6} width={3.2} height={3.2} rx={0.5} fill="rgb(255 248 200 / 0.9)" stroke="#1b1b1b" strokeWidth={0.8} />
        </g>
      )}
    </svg>
  );
}

const star = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 4.4 : 10.5;
  const a = (Math.PI / 5) * i - Math.PI / 2;
  return `${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r + 0.8).toFixed(2)}`;
}).join(' ');

const DEV_ICONS: Record<DevCardType, JSX.Element> = {
  knight: (
    <>
      <path d="M 0 -10.5 L 8.5 -7.2 V -0.5 C 8.5 5 4.5 8.6 0 10.5 C -4.5 8.6 -8.5 5 -8.5 -0.5 V -7.2 Z" fill="#c9ced5" {...outline} />
      <path d="M 0 -10.5 L 8.5 -7.2 V -0.5 C 8.5 5 4.5 8.6 0 10.5 Z" fill="#9aa1ab" />
      <path d="M 0 -6 V 6 M -4.5 -1 H 4.5" stroke="#b3261e" strokeWidth={2.4} strokeLinecap="round" />
    </>
  ),
  victoryPoint: <polygon points={star} fill="#f2cf5b" {...outline} />,
  roadBuilding: (
    <>
      <rect x={-10} y={-6.8} width={20} height={4.6} rx={1.6} transform="rotate(-20)" fill="#c8874e" {...outline} />
      <rect x={-10} y={2.4} width={20} height={4.6} rx={1.6} transform="rotate(-20)" fill="#c8874e" {...outline} />
    </>
  ),
  yearOfPlenty: (
    <>
      <path d="M -7 -3 C -10.5 3 -9 10 0 10 C 9 10 10.5 3 7 -3 Z" fill="#d9b26a" {...outline} />
      <path d="M -5 -8 L 5 -8 L 3 -3.4 L -3 -3.4 Z" fill="#c49a4f" {...outline} />
      <text x={0} y={7.2} textAnchor="middle" fontSize={9} fontWeight={800} fill="#2a2418">
        2
      </text>
    </>
  ),
  monopoly: (
    <>
      <path d="M -6.5 -9 V 1 A 6.5 6.5 0 0 0 6.5 1 V -9" stroke="#2a2418" strokeWidth={6.6} fill="none" />
      <path d="M -6.5 -9 V 1 A 6.5 6.5 0 0 0 6.5 1 V -9" stroke="#d23f3f" strokeWidth={4.4} fill="none" />
      <rect x={-8.7} y={-10.6} width={4.4} height={4} fill="#dfe3e8" {...outline} />
      <rect x={4.3} y={-10.6} width={4.4} height={4} fill="#dfe3e8" {...outline} />
    </>
  ),
};

/** Icoon voor een ontwikkelingskaart. */
export function DevCardIcon({ type, size }: { type: DevCardType; size: number }) {
  return (
    <svg viewBox="-12 -12 24 24" width={size} height={size} className="icon-svg" aria-hidden>
      <circle r={11.5} className="icon-medallion" />
      <g transform="scale(0.8)">{DEV_ICONS[type]}</g>
    </svg>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-5.5, -5.5], [5.5, 5.5]],
  3: [[-5.5, -5.5], [0, 0], [5.5, 5.5]],
  4: [[-5.5, -5.5], [5.5, -5.5], [-5.5, 5.5], [5.5, 5.5]],
  5: [[-5.5, -5.5], [5.5, -5.5], [0, 0], [-5.5, 5.5], [5.5, 5.5]],
  6: [[-5.5, -5.5], [5.5, -5.5], [-5.5, 0], [5.5, 0], [-5.5, 5.5], [5.5, 5.5]],
};

/** Dobbelsteenvlak met ogen; `value` 0 = leeg vlak. */
export function DieFace({ value }: { value: number }) {
  return (
    <svg viewBox="-12 -12 24 24" className="die-face" aria-hidden>
      <rect x={-11} y={-11} width={22} height={22} rx={4.5} className="die-body" />
      <rect x={-11} y={-11} width={22} height={22} rx={4.5} className="die-gloss" />
      {(PIPS[value] ?? []).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={value === 1 ? 2.9 : 2.25} className="die-pip" />
      ))}
    </svg>
  );
}
