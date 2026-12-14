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
    [-8.6, 0],
    [8.6, 0],
    [9, 5],
    [6, 13],
    [6.8, 19],
    [7.4, 30],
    [0, 33],
    [-9.8, 34],
    [-8.6, 21],
    [-6.6, 17],
    [-6, 13],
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
  robber: { box: '-11 -35 22 36', width: 22 },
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

export const LINE = { stroke: '#1b1b1b', strokeWidth: 1.4, strokeLinejoin: 'round' } as const;

/** Zijvlak en dakvlak: in de schaduw donkerder, in het licht lichter. Het voorvlak houdt de spelerskleur. */
export const side = (lit: boolean) => (lit ? 'rgb(255 255 255 / 0.22)' : 'rgb(0 0 0 / 0.34)');
export const roof = (lit: boolean) => (lit ? 'rgb(255 255 255 / 0.36)' : 'rgb(0 0 0 / 0.16)');

function Face({ points, color, shade }: { points: string; color: string; shade?: string }) {
  return (
    <>
      <polygon points={points} fill={color} {...LINE} />
      {shade && <polygon points={points} fill={shade} />}
    </>
  );
}

export function Settlement({ color, lit }: { color: string; lit: boolean }) {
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

export function City({ color, lit }: { color: string; lit: boolean }) {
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

/** De staf: van boven links (bij de geheven hand) schuin naar beneden rechts. */
const STAFF = { x1: -9.6, y1: -33.4, x2: 8.6, y2: -4.6 } as const;
const COAT = 'M -5.6 -20.2 Q -6.9 -19.8 -6.6 -17 L -5.1 -12 L -8.6 -1.3 Q -4.2 -0.2 -0.4 -1.4 Q 4 -0.2 8.4 -1.1 L 4.9 -12 L 6.5 -17 Q 6.8 -19.8 5.6 -20.2 Z';
const HAT_CROWN = 'M -3.5 -28.2 Q -3.8 -32.9 0 -33.1 Q 3.8 -32.9 3.5 -28.2 Z';
const HAT_BRIM = 'M -7.4 -30.2 Q -3.6 -28.6 0 -25.9 Q 3.6 -28.6 7.4 -30.2 Q 5.6 -29.5 3.9 -31.4 Q 1.8 -29.2 0 -29.3 Q -1.8 -29.2 -3.9 -31.4 Q -5.6 -29.5 -7.4 -30.2 Z';
const ARM_UP = 'M -4.8 -19.6 L -8.4 -20.8 L -6.4 -26.2';
const ARM_DOWN = 'M 5 -19.2 L 6.9 -14.6 L 2.8 -15.6';

/**
 * De rover als struikrover (eigen tekening): driekantige steek, hoge kraag, lange zwarte jas met
 * een rij knopen en een houten staf schuin voor zich. De voeten staan op y = 0, zodat hij plat op
 * het bord en als staand stuk precies hetzelfde is. Een witte rand houdt hem zichtbaar op elk land.
 */
export function RobberArt() {
  const coat = '#1d1d23';
  const halo = { fill: '#f5f5f5', stroke: '#f5f5f5', strokeWidth: 2.4, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
  return (
    <g className="robber-art">
      {/* De witte rand: hetzelfde silhouet, iets dikker, eronder */}
      <g {...halo}>
        <ellipse cx={-3.2} cy={-0.9} rx={2.6} ry={1.3} />
        <ellipse cx={3.4} cy={-0.9} rx={2.6} ry={1.3} />
        <path d={COAT} />
        <path d={ARM_UP} fill="none" strokeWidth={5.6} />
        <path d={ARM_DOWN} fill="none" strokeWidth={5.6} />
        <path d={HAT_CROWN} />
        <path d={HAT_BRIM} />
        <line {...STAFF} strokeWidth={4} />
      </g>

      {/* Laarzen onder de jas */}
      <ellipse cx={-3.2} cy={-0.9} rx={2.6} ry={1.3} fill="#2c2c30" />
      <ellipse cx={3.4} cy={-0.9} rx={2.6} ry={1.3} fill="#2c2c30" />
      {/* De lange jas, met een split van voren */}
      <path d={COAT} fill={coat} />
      <path d="M 0 -11.5 L -1.3 -1.2 L 1.9 -1.1 Z" fill="#0c0c10" />
      <path d="M -4.6 -12 L -7.4 -2.2" stroke="rgb(255 255 255 / 0.16)" strokeWidth={0.9} strokeLinecap="round" />
      <path d="M -4.7 -12.4 Q 0 -11.2 4.6 -12.4" stroke="#3b3b44" strokeWidth={0.8} fill="none" />
      {/* Een rij tinnen knopen */}
      {[-18.6, -16.4, -14.2, -12, -9.8].map((y) => (
        <circle key={y} cx={-1.3} cy={y} r={0.5} fill="#a3a3ad" />
      ))}
      {/* Schoudermantel met puntige revers */}
      <path d="M -6.3 -18.6 Q -5.6 -21.3 -2.8 -21.6 L 2.8 -21.6 Q 5.6 -21.3 6.3 -18.6 L 4.4 -16.4 L 0.6 -15.2 L -4.4 -16.4 Z" fill="#2e2e36" />
      {/* Gezicht tussen kraag en steek, de ogen in de schaduw van de rand */}
      <path d="M -3 -20.8 L 3 -20.8 L 2.4 -24.4 L -2.4 -24.4 Z" fill="#121216" />
      <ellipse cx={0} cy={-25.4} rx={2.2} ry={2.3} fill="#e0b088" />
      <ellipse cx={-2.2} cy={-26} rx={0.9} ry={1.4} fill="#6e4c2c" />
      <ellipse cx={2.2} cy={-26} rx={0.9} ry={1.4} fill="#6e4c2c" />
      <path d="M -2.2 -26.2 Q 0 -27.4 2.2 -26.2 L 2.2 -27.6 L -2.2 -27.6 Z" fill="rgb(0 0 0 / 0.35)" />
      <circle cx={-0.85} cy={-25.9} r={0.36} fill="#1b1b1b" />
      <circle cx={0.85} cy={-25.9} r={0.36} fill="#1b1b1b" />
      {/* Hoge staande kraag, tot over de mond */}
      <path d="M -3.9 -20.8 L -3.6 -26.4 L -1.2 -24.2 L 0 -21.4 L 1.2 -24.2 L 3.6 -26.4 L 3.9 -20.8 Z" fill="#26262d" />
      <path d="M -3.6 -26.4 L -1.2 -24.2 M 3.6 -26.4 L 1.2 -24.2" stroke="#3a3a43" strokeWidth={0.6} strokeLinecap="round" />
      {/* Driekantige steek */}
      <path d={HAT_CROWN} fill="#15151a" />
      <path d={HAT_BRIM} fill="#202027" />
      <path d="M -7.4 -30.2 Q -3.6 -28.6 0 -25.9 Q 3.6 -28.6 7.4 -30.2" stroke="#6b6b76" strokeWidth={0.6} fill="none" strokeLinecap="round" />
      {/* De staf, met de geheven arm erachter en de andere hand ervoor */}
      <path d={ARM_UP} stroke={coat} strokeWidth={3.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <line {...STAFF} stroke="#5b3a1a" strokeWidth={1.9} strokeLinecap="round" />
      <line {...STAFF} stroke="#c08f55" strokeWidth={1} strokeLinecap="round" />
      <path d={ARM_DOWN} stroke={coat} strokeWidth={3.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M 6.2 -15.6 L 4.8 -15.2" stroke="#3b3b44" strokeWidth={0.7} strokeLinecap="round" />
      <circle cx={-6.1} cy={-26.9} r={1.25} fill="#e0b088" />
      <circle cx={2.2} cy={-15.5} r={1.25} fill="#e0b088" />
    </g>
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
  else art = <RobberArt />;
  return (
    <div className={['stand', `stand-${kind}`, drop && 'drop', className].filter(Boolean).join(' ')} style={style} aria-hidden>
      <svg viewBox={view.box}>
        <g transform={flip ? 'scale(-1 1)' : undefined}>{art}</g>
      </svg>
    </div>
  );
}
