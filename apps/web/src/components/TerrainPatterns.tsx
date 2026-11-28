/**
 * Eigen, getekende terreinpatronen voor het bord (SVG `<pattern>`). Elk
 * patroon herhaalt naadloos: vormen die over de rand van het patroonblok
 * vallen, worden aan de overkant herhaald. Omdat de patronen in
 * bordcoördinaten liggen, ziet elke tegel er net iets anders uit.
 */
import type { Terrain } from '@catan-online/engine';
import type { ReactNode } from 'react';

export const TERRAIN_BASE: Record<Terrain, string> = {
  forest: '#2b6a3b',
  hills: '#bf6239',
  pasture: '#8fc46c',
  fields: '#e1b944',
  mountains: '#868b95',
  desert: '#e4d3a2',
};

export const patternId = (t: Terrain) => `terrain-${t}`;

/** Herhaal een vorm op (x, y) ook aan de overkant als hij binnen `reach` van een rand ligt. */
function wrapped(x: number, y: number, w: number, h: number, reach: number, draw: (x: number, y: number, k: string) => ReactNode) {
  const out: ReactNode[] = [];
  for (const dx of [-w, 0, w]) {
    for (const dy of [-h, 0, h]) {
      const px = x + dx;
      const py = y + dy;
      if (px + reach < 0 || px - reach > w || py + reach < 0 || py - reach > h) continue;
      out.push(draw(px, py, `${x}-${y}-${dx}-${dy}`));
    }
  }
  return out;
}

function Forest() {
  const w = 48;
  const h = 42;
  const trees: [number, number, number, string][] = [
    [8, 8, 7, '#3a7f4c'],
    [27, 5, 6.5, '#357846'],
    [42, 17, 7.5, '#3f8752'],
    [17, 22, 7, '#367a48'],
    [34, 33, 7, '#3b814e'],
    [5, 36, 6.5, '#33743f'],
    [23, 40, 5.5, '#3e8550'],
  ];
  return (
    <pattern id={patternId('forest')} width={w} height={h} patternUnits="userSpaceOnUse">
      <rect width={w} height={h} fill={TERRAIN_BASE.forest} />
      {trees.map(([x, y, r, color]) =>
        wrapped(x, y, w, h, r + 4, (px, py, k) => (
          <g key={k}>
            <ellipse cx={px + 1.5} cy={py + r * 0.6} rx={r} ry={r * 0.42} fill="#1c4528" opacity={0.55} />
            <circle cx={px} cy={py} r={r} fill={color} />
            <circle cx={px - r * 0.3} cy={py - r * 0.32} r={r * 0.45} fill="#55a065" opacity={0.85} />
          </g>
        )),
      )}
    </pattern>
  );
}

function Pasture() {
  const w = 52;
  const h = 44;
  const tufts: [number, number, string][] = [
    [6, 8, '#6fa851'],
    [22, 14, '#a8d98a'],
    [40, 6, '#6fa851'],
    [12, 30, '#a8d98a'],
    [30, 38, '#6fa851'],
    [46, 26, '#a8d98a'],
    [24, 26, '#6fa851'],
  ];
  return (
    <pattern id={patternId('pasture')} width={w} height={h} patternUnits="userSpaceOnUse">
      <rect width={w} height={h} fill={TERRAIN_BASE.pasture} />
      {tufts.map(([x, y, color]) =>
        wrapped(x, y, w, h, 4, (px, py, k) => (
          <path
            key={k}
            d={`M ${px} ${py} l -2.2 -4.5 M ${px} ${py} l 0 -5.5 M ${px} ${py} l 2.2 -4.5`}
            stroke={color}
            strokeWidth={1.4}
            strokeLinecap="round"
            fill="none"
          />
        )),
      )}
      {/* Een schaap per patroonblok */}
      {wrapped(36, 17, w, h, 8, (px, py, k) => (
        <g key={k}>
          <ellipse cx={px} cy={py + 4} rx={4.6} ry={1.2} fill="#4f7a3b" opacity={0.35} />
          <line x1={px - 2.4} y1={py + 1.5} x2={px - 2.4} y2={py + 4} stroke="#3d3d3d" strokeWidth={0.9} />
          <line x1={px + 2} y1={py + 1.5} x2={px + 2} y2={py + 4} stroke="#3d3d3d" strokeWidth={0.9} />
          <ellipse cx={px} cy={py} rx={4.6} ry={3.2} fill="#f7f4ec" stroke="#d6d0c0" strokeWidth={0.6} />
          <circle cx={px + 4.6} cy={py - 0.8} r={1.7} fill="#3b3b3b" />
        </g>
      ))}
    </pattern>
  );
}

function Fields() {
  const w = 14;
  const h = 14;
  return (
    <pattern id={patternId('fields')} width={w} height={h} patternUnits="userSpaceOnUse" patternTransform="rotate(-32)">
      <rect width={w} height={h} fill={TERRAIN_BASE.fields} />
      <rect y={0} width={w} height={4.5} fill="#cfa22f" />
      <rect y={4.5} width={w} height={1} fill="#efd378" />
      {/* aren */}
      {[2, 7, 12].map((x) => (
        <path key={x} d={`M ${x} 9.5 l 1.2 -1.6 M ${x} 9.5 l -1.2 -1.6 M ${x} 9.5 l 0 2.6`} stroke="#b88d22" strokeWidth={0.8} strokeLinecap="round" />
      ))}
    </pattern>
  );
}

function Hills() {
  const w = 50;
  const h = 32;
  const ridge = (y: number, shift: number, k: string) => (
    <g key={k}>
      <path
        d={`M ${-25 + shift} ${y} q 12.5 -9 25 0 t 25 0 t 25 0 t 25 0`}
        stroke="#9c4b29"
        strokeWidth={3.2}
        fill="none"
        strokeLinecap="round"
      />
      <path
        d={`M ${-25 + shift} ${y - 2.6} q 12.5 -9 25 0 t 25 0 t 25 0 t 25 0`}
        stroke="#d98457"
        strokeWidth={1.3}
        fill="none"
        strokeLinecap="round"
        opacity={0.8}
      />
    </g>
  );
  return (
    <pattern id={patternId('hills')} width={w} height={h} patternUnits="userSpaceOnUse">
      <rect width={w} height={h} fill={TERRAIN_BASE.hills} />
      {ridge(12, 0, 'a')}
      {ridge(28, 12.5, 'b')}
      {wrapped(36, 20, w, h, 3, (px, py, k) => (
        <ellipse key={k} cx={px} cy={py} rx={2.6} ry={1.4} fill="#a8552f" />
      ))}
      {wrapped(10, 4, w, h, 3, (px, py, k) => (
        <ellipse key={k} cx={px} cy={py} rx={2} ry={1.1} fill="#a8552f" />
      ))}
    </pattern>
  );
}

function Mountains() {
  const w = 56;
  const h = 48;
  const peaks: [number, number, number][] = [
    [14, 18, 1],
    [40, 12, 0.85],
    [30, 40, 1.1],
    [52, 38, 0.8],
  ];
  return (
    <pattern id={patternId('mountains')} width={w} height={h} patternUnits="userSpaceOnUse">
      <rect width={w} height={h} fill={TERRAIN_BASE.mountains} />
      {peaks.map(([x, y, s]) =>
        wrapped(x, y, w, h, 14 * s, (px, py, k) => (
          <g key={k}>
            <polygon points={`${px - 13 * s},${py + 9 * s} ${px},${py - 12 * s} ${px + 13 * s},${py + 9 * s}`} fill="#6f747e" />
            <polygon points={`${px},${py - 12 * s} ${px + 13 * s},${py + 9 * s} ${px + 3 * s},${py + 9 * s}`} fill="#a3a8b1" />
            <polygon
              points={`${px - 4 * s},${py - 5.5 * s} ${px},${py - 12 * s} ${px + 4 * s},${py - 5.5 * s} ${px + 1.2 * s},${py - 7 * s} ${px - 1.4 * s},${py - 5.8 * s}`}
              fill="#eef1f4"
            />
          </g>
        )),
      )}
    </pattern>
  );
}

function Desert() {
  const w = 60;
  const h = 30;
  const dune = (y: number, shift: number, k: string) => (
    <g key={k}>
      <path d={`M ${-30 + shift} ${y} q 15 -7 30 0 t 30 0 t 30 0 t 30 0`} stroke="#cfb983" strokeWidth={2} fill="none" />
      <path d={`M ${-30 + shift} ${y - 2} q 15 -7 30 0 t 30 0 t 30 0 t 30 0`} stroke="#f1e6c4" strokeWidth={1} fill="none" />
    </g>
  );
  return (
    <pattern id={patternId('desert')} width={w} height={h} patternUnits="userSpaceOnUse">
      <rect width={w} height={h} fill={TERRAIN_BASE.desert} />
      {dune(10, 0, 'a')}
      {dune(25, 15, 'b')}
    </pattern>
  );
}

/** Golfjes voor de zee (kleur via CSS, zodat ze in donkere modus meekleuren). */
function Waves() {
  return (
    <pattern id="sea-waves" width={84} height={52} patternUnits="userSpaceOnUse">
      <path d="M 6 14 q 4 -4 8 0 q 4 4 8 0" className="wave" />
      <path d="M 50 40 q 4 -4 8 0 q 4 4 8 0" className="wave" />
    </pattern>
  );
}

/** Alle patronen; één keer opnemen in de `<svg>` van het bord. */
export function TerrainDefs() {
  return (
    <defs>
      <Forest />
      <Pasture />
      <Fields />
      <Hills />
      <Mountains />
      <Desert />
      <Waves />
    </defs>
  );
}
