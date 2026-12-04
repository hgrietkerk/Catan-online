/**
 * Het levende eiland: kleine, eigen getekende figuren op de tegels en branding langs de kust.
 * Bomen wiegen, schapen grazen heen en weer, molens draaien, uit de steenoven komt rook en golfjes
 * rollen naar het strand. Alles is vast per tegel (afgeleid van het nummer), puur decoratie
 * (klikken gaan erdoorheen) en staat stil bij *verminderde beweging* (zie de CSS).
 */
import type { BoardGraph, EdgeId, Terrain } from '@catan-online/engine';
import { memo, type CSSProperties } from 'react';
import { wobble } from '../game/boardTilt';

type Pt = { x: number; y: number };

/** Een figuur op een tegel: soort, plek (in tegelstralen vanaf het midden) en grootte. */
type Prop = { kind: 'tree' | 'sheep' | 'mill' | 'hay' | 'kiln' | 'mound' | 'peak'; x: number; y: number; s: number };

/**
 * Waar de figuren staan: links en rechts van het getalfiche, onder het terreinicoon. De plekken
 * ontwijken het icoon (boven), het fiche (midden) en zo veel mogelijk de plek van de rover (rechtsonder).
 */
const LAYOUT: Partial<Record<Terrain, Prop[]>> = {
  forest: [
    { kind: 'tree', x: -0.6, y: -0.05, s: 1 },
    { kind: 'tree', x: -0.47, y: 0.3, s: 0.85 },
    { kind: 'tree', x: -0.7, y: 0.32, s: 0.7 },
    { kind: 'tree', x: 0.56, y: -0.12, s: 0.95 },
    { kind: 'tree', x: 0.67, y: 0.14, s: 0.75 },
  ],
  pasture: [
    { kind: 'sheep', x: -0.5, y: 0.3, s: 1 },
    { kind: 'sheep', x: 0.52, y: -0.02, s: 0.9 },
  ],
  fields: [
    { kind: 'mill', x: 0.55, y: 0.14, s: 1 },
    { kind: 'hay', x: -0.5, y: 0.32, s: 1 },
    { kind: 'hay', x: -0.64, y: 0.08, s: 0.8 },
  ],
  hills: [
    { kind: 'kiln', x: -0.52, y: 0.32, s: 1 },
    { kind: 'mound', x: 0.56, y: 0.04, s: 1 },
  ],
  mountains: [
    { kind: 'peak', x: -0.55, y: 0.3, s: 0.85 },
    { kind: 'peak', x: 0.6, y: 0.04, s: 0.7 },
  ],
};

/** Vertraging en duur per figuur, zodat niet alles tegelijk beweegt. */
const timing = (id: number, k: number, dur: number): CSSProperties =>
  ({ ['--d' as string]: `${-(wobble(id, k) * dur).toFixed(2)}s`, ['--t' as string]: `${(dur * (0.85 + wobble(id, k + 1) * 0.3)).toFixed(2)}s` }) as CSSProperties;

function Shadow({ rx }: { rx: number }) {
  return <ellipse cx={rx * 0.35} cy={0.6} rx={rx} ry={rx * 0.32} className="life-shadow" />;
}

/** Een donkere rand, zodat de boompjes loskomen van de bosgrond. */
const LEAF = { stroke: '#1f4a22', strokeWidth: 0.7, strokeLinejoin: 'round' } as const;

/** Alleen de grotere bomen wiegen: dat oogt hetzelfde en scheelt rekenwerk op trage telefoons. */
function Tree({ id, still }: { id: number; still: boolean }) {
  return (
    <>
      <Shadow rx={6} />
      <g className={still ? undefined : 'sway'} style={still ? undefined : timing(id, 1, 4)}>
        <rect x={-1.2} y={-4} width={2.4} height={4.4} fill="#5a3a1e" />
        <polygon points="-8,-3.5 0,-13 8,-3.5" fill="#3f8a3c" {...LEAF} />
        <polygon points="-6.6,-9.5 0,-18 6.6,-9.5" fill="#4fa046" {...LEAF} />
        <polygon points="-5,-15 0,-22.5 5,-15" fill="#62b452" {...LEAF} />
        <polygon points="0,-13 8,-3.5 0,-3.5" fill="rgb(0 0 0 / 0.14)" />
        <polygon points="0,-18 6.6,-9.5 0,-9.5" fill="rgb(0 0 0 / 0.14)" />
        <polygon points="0,-22.5 5,-15 0,-15" fill="rgb(0 0 0 / 0.14)" />
      </g>
    </>
  );
}

function Sheep({ id }: { id: number }) {
  return (
    <g className="graze" style={timing(id, 2, 18)}>
      <Shadow rx={6} />
      <rect x={-4.4} y={-4} width={1.6} height={4} rx={0.6} fill="#3b332b" />
      <rect x={2.6} y={-4} width={1.6} height={4} rx={0.6} fill="#3b332b" />
      <ellipse cx={0} cy={-6} rx={6.4} ry={4.4} fill="#fbf8ef" stroke="#d9d2bf" strokeWidth={0.6} />
      <circle cx={-2.6} cy={-8.4} r={2} fill="#fffdf6" />
      <circle cx={1.2} cy={-9} r={2.2} fill="#fffdf6" />
      <ellipse cx={6.2} cy={-6.8} rx={2.5} ry={2.1} fill="#3b332b" />
      <circle cx={7} cy={-7.2} r={0.45} fill="#fbf8ef" />
    </g>
  );
}

function Mill({ id }: { id: number }) {
  return (
    <>
      <Shadow rx={8} />
      <polygon points="-5,0 5,0 3,-17 -3,-17" fill="#f1e6ca" stroke="#8a6a46" strokeWidth={0.6} strokeLinejoin="round" />
      <polygon points="0,0 5,0 3,-17 0,-17" fill="rgb(0 0 0 / 0.12)" />
      <polygon points="-4.2,-16.6 0,-22 4.2,-16.6" fill="#8a4a2e" stroke="#5a2f1c" strokeWidth={0.6} strokeLinejoin="round" />
      <rect x={-1.3} y={-4.4} width={2.6} height={4.4} rx={1.2} fill="#5a3a1e" />
      <rect x={-1} y={-11} width={2} height={2.4} fill="#5a3a1e" className="mill-window" />
      <g transform="translate(0 -17.5)">
        <g className="spin" style={timing(id, 4, 9)}>
          {[0, 90, 180, 270].map((deg) => (
            <g key={deg} transform={`rotate(${deg})`}>
              <line x1={0} y1={0} x2={0} y2={-13} stroke="#5a3a1e" strokeWidth={0.9} />
              <rect x={0.6} y={-12.6} width={3.6} height={9} fill="rgb(250 244 225 / 0.95)" stroke="#8a6a46" strokeWidth={0.4} />
            </g>
          ))}
          <circle cx={0} cy={0} r={1.3} fill="#3d2613" />
        </g>
      </g>
    </>
  );
}

function Hay() {
  return (
    <>
      <Shadow rx={5} />
      <ellipse cx={0} cy={-3.6} rx={5.2} ry={4.6} fill="#d6a436" stroke="#a9781f" strokeWidth={0.5} />
      <ellipse cx={-1.4} cy={-5} rx={2.6} ry={2.2} fill="rgb(255 235 150 / 0.55)" />
      <path d="M -4.2 -2 Q 0 -0.6 4.2 -2" stroke="#a9781f" strokeWidth={0.5} fill="none" />
    </>
  );
}

function Kiln({ id }: { id: number }) {
  return (
    <>
      <Shadow rx={8} />
      {/* Rook uit de schoorsteen: drie wolkjes die opstijgen, groter worden en vervagen */}
      {[0, 1, 2].map((k) => (
        <circle key={k} cx={4.6} cy={-15} r={2.4} className="puff" style={{ ['--d' as string]: `${-(k * 1.25 + wobble(id, 5) * 1.2).toFixed(2)}s` } as CSSProperties} />
      ))}
      <rect x={3.2} y={-15} width={2.8} height={8} fill="#7a3a22" stroke="#4a2414" strokeWidth={0.5} />
      <path d="M -7 0 A 7 7.6 0 0 1 7 0 Z" fill="#9c4a2c" stroke="#5a2a18" strokeWidth={0.6} />
      <path d="M -4.4 -3.4 L 4.4 -3.4 M -5.6 -6 L 5.6 -6" stroke="rgb(0 0 0 / 0.18)" strokeWidth={0.5} />
      <path d="M -2.6 0 A 2.6 3.4 0 0 1 2.6 0 Z" fill="#ff9a2e" className="kiln-glow" style={timing(id, 6, 1.4)} />
    </>
  );
}

function Mound() {
  return (
    <>
      <ellipse cx={0} cy={-1.6} rx={7} ry={3.4} fill="#9a5133" />
      <ellipse cx={-1.2} cy={-2.6} rx={4.4} ry={1.7} fill="#c97e55" />
      <rect x={4} y={-4.2} width={2.4} height={1.6} fill="#b85a36" stroke="#6e3220" strokeWidth={0.3} />
      <rect x={5.4} y={-2.8} width={2.4} height={1.6} fill="#b85a36" stroke="#6e3220" strokeWidth={0.3} />
    </>
  );
}

function Peak() {
  return (
    <>
      <Shadow rx={8} />
      <polygon points="-9,0 -1,-13 9,0" fill="#9298a5" />
      <polygon points="-1,-13 9,0 1.5,0" fill="#666c7a" />
      <polygon points="-4.2,-8 -1,-13 2.4,-8 0.6,-9.2 -1,-7.6 -2.4,-9" fill="#ffffff" />
    </>
  );
}

function PropArt({ prop, id }: { prop: Prop; id: number }) {
  switch (prop.kind) {
    case 'tree':
      return <Tree id={id} still={prop.s < 0.85} />;
    case 'sheep':
      return <Sheep id={id} />;
    case 'mill':
      return <Mill id={id} />;
    case 'hay':
      return <Hay />;
    case 'kiln':
      return <Kiln id={id} />;
    case 'mound':
      return <Mound />;
    case 'peak':
      return <Peak />;
  }
}

/** De figuren van één tegel (in pixels), soms gespiegeld voor wat afwisseling. */
export function propsFor(terrain: Terrain, hexId: number, center: Pt, unit: number): (Prop & { px: number; py: number; k: number })[] {
  const mirror = wobble(hexId, 7) > 0.5 ? -1 : 1;
  return (LAYOUT[terrain] ?? []).map((p) => ({
    ...p,
    px: center.x * unit + p.x * mirror * unit,
    py: center.y * unit + p.y * unit,
    k: (p.s * unit) / 60,
  }));
}

/** Branding: bij elke kustrand (niet bij een haven) een golfje dat naar het strand rolt. */
export function surfFor(graph: BoardGraph, skip: Set<EdgeId>, unit: number) {
  return graph.coastalEdges
    .filter((e) => !skip.has(e))
    .map((e) => {
      const edge = graph.edges[e]!;
      const [a, b] = edge.vertices.map((v) => graph.vertices[v]!.position) as [Pt, Pt];
      const hex = graph.hexes[edge.hexes[0]!]!.center;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const len = Math.hypot(mx - hex.x, my - hex.y) || 1;
      const nx = (mx - hex.x) / len;
      const ny = (my - hex.y) / len;
      // Lokaal: x langs de kust, +y de zee in.
      const deg = (Math.atan2(-nx, ny) * 180) / Math.PI;
      return { id: e, x: mx * unit, y: my * unit, deg: Math.round(deg * 10) / 10 };
    });
}

interface Props {
  graph: BoardGraph;
  terrains: Terrain[];
  /** Kustranden met een haven: daar geen branding (de steigers liggen er). */
  portEdges: EdgeId[];
  unit: number;
}

export const IslandLife = memo(function IslandLife({ graph, terrains, portEdges, unit }: Props) {
  const surf = surfFor(graph, new Set(portEdges), unit);
  return (
    <g className="life" aria-hidden>
      <g className="surf-line">
        {surf.map((s) => (
          <g key={s.id} transform={`translate(${s.x} ${s.y}) rotate(${s.deg})`}>
            <path d="M -15 0 Q 0 -4.5 15 0" className="surf" style={timing(s.id, 8, 5)} />
          </g>
        ))}
      </g>
      {graph.hexes.map((hex) =>
        propsFor(terrains[hex.id]!, hex.id, hex.center, unit).map((p, i) => (
          <g key={`${hex.id}-${i}`} transform={`translate(${p.px.toFixed(1)} ${p.py.toFixed(1)}) scale(${p.k.toFixed(3)})`} className={`life-${p.kind}`}>
            <PropArt prop={p} id={hex.id * 10 + i} />
          </g>
        )),
      )}
    </g>
  );
});

/**
 * Twee zeilbootjes die in open zee heen en weer varen: in de hoeken van de zee die het verst van de
 * havens liggen (pixels, de waterlijn).
 */
export function sailSpots(sea: Pt[], avoid: Pt[]): Pt[] {
  const mid = { x: sea.reduce((t, c) => t + c.x, 0) / sea.length, y: sea.reduce((t, c) => t + c.y, 0) / sea.length };
  const spots = sea.map((c) => ({ x: mid.x + (c.x - mid.x) * 0.86, y: mid.y + (c.y - mid.y) * 0.86 }));
  const room = (p: Pt) => Math.min(...avoid.map((a) => Math.hypot(a.x - p.x, a.y - p.y)), Infinity);
  return spots
    .map((p) => ({ p, r: room(p) }))
    .sort((a, b) => b.r - a.r)
    .slice(0, 2)
    .map(({ p }) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
}
