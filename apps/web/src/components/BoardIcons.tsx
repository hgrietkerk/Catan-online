/**
 * Eigen, eenvoudige vector-iconen voor het bord (zien er op elk apparaat
 * hetzelfde uit, in tegenstelling tot emoji). Getekend in een vak van 24×24
 * rond (0, 0) en geschaald naar `size`.
 */
import type { Resource, Terrain } from '@catan-online/engine';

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
