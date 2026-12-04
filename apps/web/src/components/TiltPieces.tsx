import type { CSSProperties, ReactNode } from 'react';

/**
 * Staande stukken op het gekantelde bord. Dorpen, steden en de rover staan niet plat in de SVG, maar
 * als losse elementen rechtop in hetzelfde 3D-vlak, naar de kijker gedraaid. Het licht komt van
 * linksboven: de schaduw van elk stuk valt plat op het bord, naar rechtsvoor.
 */

export type StandKind = 'settlement' | 'city' | 'robber' | 'boat';

/** Eén stukeenheid is zoveel bordeenheden. */
export const PIECE_SCALE = 1.3;

/** Silhouet voor de schaduw: (zijwaarts, hoogte), met de voet op hoogte 0. */
const SILHOUETTE: Record<StandKind, [number, number][]> = {
  settlement: [
    [-8, 0],
    [8, 0],
    [8, 11],
    [0, 19],
    [-8, 11],
  ],
  city: [
    [-14, 0],
    [13, 0],
    [13, 22],
    [2, 22],
    [2, 12],
    [-6, 17],
    [-14, 10],
  ],
  robber: [
    [-6, 0],
    [6, 0],
    [5, 14],
    [4, 19],
    [0, 23],
    [-4, 19],
    [-5, 14],
  ],
  boat: [
    [-10, 0],
    [10, 0],
    [10, 4],
    [1, 6],
    [1, 20],
    [-6, 6],
    [-10, 4],
  ],
};

/** Tekenvlak per stuk (de voet op y = 0) en zijn breedte in stukeenheden. */
const VIEWBOX: Record<StandKind, { box: string; width: number }> = {
  settlement: { box: '-16 -25 32 26', width: 32 },
  city: { box: '-21 -28 42 29', width: 42 },
  robber: { box: '-9 -27 18 28', width: 18 },
  boat: { box: '-12 -23 24 24', width: 24 },
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

/**
 * De schaduw van een stuk dat op (x, y) staat: een punt op hoogte h en zijwaarts p komt plat op het
 * bord terecht op (x + (p + 0,95·h)·1,3 ; y + 0,5·h·1,3). Gespiegelde stukken krijgen een gespiegeld silhouet.
 */
export function castPoints(kind: StandKind, x: number, y: number, flip = false): string {
  return SILHOUETTE[kind]
    .map(([p, h]) => `${r1(x + ((flip ? -p : p) + h * 0.95) * PIECE_SCALE)},${r1(y + h * 0.5 * PIECE_SCALE)}`)
    .join(' ');
}

const LINE = { stroke: '#1b1b1b', strokeWidth: 1.4, strokeLinejoin: 'round' } as const;

/** Zijvlak en dakvlak: in de schaduw donkerder, in het licht lichter. Het voorvlak houdt de spelerskleur. */
const side = (lit: boolean) => (lit ? 'rgb(255 255 255 / 0.22)' : 'rgb(0 0 0 / 0.34)');
const roof = (lit: boolean) => (lit ? 'rgb(255 255 255 / 0.36)' : 'rgb(0 0 0 / 0.16)');

function Face({ points, color, shade }: { points: string; color: string; shade?: string }) {
  return (
    <>
      <polygon points={points} fill={color} {...LINE} />
      {shade && <polygon points={points} fill={shade} />}
    </>
  );
}

function Settlement({ color, lit }: { color: string; lit: boolean }) {
  return (
    <>
      <Face points="8,0 14,-4 14,-15 8,-11" color={color} shade={side(lit)} />
      <Face points="0,-19 6,-23 14,-15 8,-11" color={color} shade={roof(lit)} />
      <Face points="-8,0 8,0 8,-11 0,-19 -8,-11" color={color} />
      <rect x={-2.2} y={-6.5} width={4.4} height={6.5} rx={0.6} fill="rgb(0 0 0 / 0.45)" className="stand-door" />
      <path d="M -6.6 -11 L 0 -17.6" stroke="rgb(255 255 255 / 0.35)" strokeWidth={1.2} strokeLinecap="round" />
    </>
  );
}

function City({ color, lit }: { color: string; lit: boolean }) {
  return (
    <>
      <Face points="-6,-17 0,-21 8,-14 2,-10" color={color} shade={roof(lit)} />
      <Face points="13,0 19,-4 19,-26 13,-22" color={color} shade={side(lit)} />
      <Face points="2,-22 8,-26 19,-26 13,-22" color={color} shade="rgb(255 255 255 / 0.3)" />
      <Face points="-14,0 2,0 2,-10 -6,-17 -14,-10" color={color} />
      <rect x={2} y={-22} width={11} height={22} fill={color} {...LINE} />
      <rect x={-8.2} y={-6} width={4.4} height={6} rx={0.6} fill="rgb(0 0 0 / 0.45)" className="stand-door" />
      <rect x={5.5} y={-18} width={4} height={4} rx={0.5} fill="rgb(255 248 200 / 0.9)" stroke="#1b1b1b" strokeWidth={0.8} className="stand-window" />
      <path d="M -12.6 -10 L -6 -15.8" stroke="rgb(255 255 255 / 0.35)" strokeWidth={1.2} strokeLinecap="round" />
    </>
  );
}

function Robber() {
  const line = { stroke: '#f5f5f5', strokeWidth: 1.2 };
  return (
    <>
      <ellipse cx={0} cy={-1.5} rx={7} ry={2.6} fill="#17171b" {...line} />
      <path d="M -6 -1.5 Q -6 -17 0 -17 Q 6 -17 6 -1.5 Q 0 1 -6 -1.5 Z" fill="#2a2a30" {...line} />
      <circle cx={0} cy={-20} r={5} fill="#2a2a30" {...line} />
      <path d="M -3.4 -13 Q -4 -7 -3.6 -3.5" stroke="rgb(255 255 255 / 0.3)" strokeWidth={1.3} fill="none" strokeLinecap="round" />
    </>
  );
}

/**
 * Een zeilbootje (eigen tekening): houten romp, mast, twee zeilen en een wimpel in de kleur van de
 * haven. De waterlijn ligt op y = 0, zodat het ook als staand stuk werkt.
 */
export function BoatArt({ flag }: { flag: string }) {
  const ink = { stroke: '#3d2613', strokeWidth: 0.9, strokeLinejoin: 'round' } as const;
  return (
    <>
      <path d="M -10 -4.5 L 10 -4.5 Q 8.5 -0.4 4.5 0 L -5.5 0 Q -9 -0.4 -10 -4.5 Z" fill="#8a5a2b" {...ink} />
      <path d="M -9.2 -3.4 L 9.2 -3.4" stroke="rgb(255 255 255 / 0.35)" strokeWidth={0.9} strokeLinecap="round" />
      <path d="M 0 -4.5 L 0 -21" stroke="#3d2613" strokeWidth={1.3} strokeLinecap="round" />
      <path d="M 1 -20 L 1 -6 L 8.5 -6 Z" fill="#fbf6e9" {...ink} />
      <path d="M -1 -17.5 L -1 -6 L -6.5 -6 Z" fill="#efe4c8" {...ink} />
      <path d="M 0.3 -21.6 L 5.2 -20.4 L 0.3 -19.2 Z" fill={flag} stroke="#3d2613" strokeWidth={0.6} strokeLinejoin="round" />
    </>
  );
}

export interface StandProps {
  kind: StandKind;
  /** Spelerskleur (niet bij de rover). */
  color?: string;
  /** Voet van het stuk, in bordeenheden. */
  x: number;
  y: number;
  /** Het tekenvlak van het bord: de stukken staan in procenten daarvan. */
  bounds: { x: number; y: number; w: number; h: number };
  /**
   * Rechts van het midden: gespiegeld, zodat je vanuit het midden tegen de binnenkant kijkt; het
   * zijvlak zit dan links en ligt in het licht.
   */
  flip?: boolean;
  /** Net gebouwd: valt op zijn plek. */
  drop?: boolean;
  /** Bootje: de kleur van de wimpel. */
  flag?: string;
  className?: string;
  style?: CSSProperties;
}

/** Eén staand stuk, als HTML-element in het gekantelde vlak (klikken gaan erdoorheen naar het bord). */
export function StandingPiece({ kind, color = '#888', x, y, bounds, flip = false, drop = false, flag = '#fbf6e9', className, style: extra }: StandProps) {
  const view = VIEWBOX[kind];
  const style: CSSProperties = {
    ...extra,
    left: pct((x - bounds.x) / bounds.w),
    top: pct((y - bounds.y) / bounds.h),
    width: pct((view.width * PIECE_SCALE) / bounds.w),
  };
  let art: ReactNode;
  if (kind === 'settlement') art = <Settlement color={color} lit={flip} />;
  else if (kind === 'city') art = <City color={color} lit={flip} />;
  else if (kind === 'boat') art = <BoatArt flag={flag} />;
  else art = <Robber />;
  return (
    <div className={['stand', `stand-${kind}`, drop && 'drop', className].filter(Boolean).join(' ')} style={style} aria-hidden>
      <svg viewBox={view.box}>
        <g transform={flip ? 'scale(-1 1)' : undefined}>{art}</g>
      </svg>
    </div>
  );
}
