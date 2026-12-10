/**
 * Leven op zee: af en toe een klein tafereel in open water (onder het bord) of in de lucht (boven het bord,
 * onder de panelen). Welk tafereel, wanneer en waar staat in `game/seaLife.ts`; hier de tekeningen (eigen
 * werk) en het afspelen. Puur versiering: klikken gaan erdoorheen, en het staat uit bij *verminderde
 * beweging*.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  bannerText,
  fillBag,
  findSpot,
  flightPath,
  forcedScene,
  emptyGrid,
  hasFreshMessage,
  measureCells,
  nextGap,
  pickMessage,
  RAFT_CALLS,
  SCENES,
  sizeFor,
  type Flight,
  type Rng,
  type SceneKind,
  type SkyMessage,
} from '../game/seaLife';
import { playPlane } from '../game/sound';
import { useMediaQuery } from '../game/useMediaQuery';

/** Wat er nu te zien is. */
export interface Shown {
  id: number;
  kind: SceneKind;
  ms: number;
  /** Op het water: linksboven, schaal en of het gespiegeld is (de andere kant op). */
  x: number;
  y: number;
  scale: number;
  flip: boolean;
  /** In de lucht: de vlucht. */
  flight?: Flight;
  /** Spandoek of wat de schipbreukeling roept. */
  text?: string;
  /** Een bericht van een speler: wie het spandoek liet vliegen. */
  from?: string;
}

const LINE = { strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** Een los onderdeel van een tafereel, op een vaste plek in het vak (pixels). */
function Part({ x, y, w, h, className, style, children }: { x: number; y: number; w: number; h: number; className: string; style?: CSSProperties; children?: ReactNode }) {
  return (
    <div className={`part ${className}`} style={{ left: x, top: y, width: w, height: h, ...style }}>
      {children}
    </div>
  );
}

/**
 * De waterlijn: wat boven water komt, is in kleur te zien; wat eronder zit als donkere schim. Het
 * onderdeel staat er twee keer in (zelfde beweging), één keer per kant van de lijn.
 */
function Dive({ w, h, wl, children }: { w: number; h: number; wl: number; children: ReactNode }) {
  return (
    <>
      <div className="dive-above" style={{ width: w, height: wl }}>
        {children}
      </div>
      <div className="dive-below" style={{ top: wl, width: w, height: h - wl }}>
        <div className="dive-shade" style={{ top: -wl, width: w, height: h }}>
          {children}
        </div>
      </div>
    </>
  );
}

/** Schuim of een golfje op de waterlijn. */
function Foam({ w }: { w: number }) {
  return (
    <svg viewBox={`0 0 ${w} 10`} width={w} height={10}>
      <ellipse cx={w / 2} cy={5} rx={w / 2 - 1} ry={3.6} fill="rgb(255 255 255 / 0.25)" stroke="#ffffff" strokeWidth={1.3} />
    </svg>
  );
}

/** Belletjes die aan het oppervlak openspatten. */
function Bubbles() {
  return (
    <svg viewBox="0 0 24 12" width={24} height={12}>
      {[
        [5, 7, 2],
        [12, 4, 2.6],
        [19, 8, 1.6],
      ].map(([cx, cy, r], i) => (
        <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke="#ffffff" strokeWidth={1} className="bubble" style={{ ['--i' as string]: i }} />
      ))}
    </svg>
  );
}

/** Een plons: druppels die omhoog spatten. */
function Splash({ w = 20 }: { w?: number }) {
  return (
    <svg viewBox="0 0 20 12" width={w} height={(w * 12) / 20}>
      <g fill="#ffffff">
        <path d="M3 12 Q4 7.4 1.6 3.4 Q6 7 7 12 Z" />
        <path d="M8.2 12 Q9 5 10 1.4 Q11 5 11.8 12 Z" />
        <path d="M13 12 Q14 7 18.4 3.4 Q16 7.4 17 12 Z" />
        <circle cx={1.2} cy={1.6} r={1} />
        <circle cx={18.8} cy={1.6} r={1} />
        <circle cx={10} cy={-0.8} r={0.9} />
        <ellipse cx={10} cy={11.6} rx={9.6} ry={1.3} opacity={0.8} />
      </g>
    </svg>
  );
}

// ——— In de lucht ———

export function PlaneArt() {
  return (
    <svg className="plane-art" viewBox="0 0 62 30" width={62} height={30}>
      {/* Staart met een knipperlicht */}
      <path d="M9 13 L4 3.5 L10 3.5 L17 11.5 Z" fill="#d94b3c" stroke="#6e221a" strokeWidth={0.9} {...LINE} />
      <circle cx={4.8} cy={3.8} r={1.2} className="plane-light" />
      {/* Onderste vleugel, achter de romp */}
      <path d="M22 19 L41 19 L38 22.5 L21 22.5 Z" fill="#c9bc9c" stroke="#6e221a" strokeWidth={0.8} {...LINE} />
      {/* Piloot met leren kap en een sjaal die wappert (achter de bovenste vleugel) */}
      <path d="M16 10.6 Q11 10.4 7.5 8.6 Q10.5 12.2 16 12 Z" fill="#f6ead0" stroke="#8a7a5a" strokeWidth={0.4} className="plane-scarf" />
      <circle cx={17.6} cy={9} r={2.6} fill="#e0b088" />
      <path d="M15 9 A2.6 2.6 0 0 1 20.2 9 Z" fill="#7a4a2a" />
      <rect x={17.2} y={8.2} width={3.2} height={1.3} rx={0.6} fill="#2b2b2b" />
      {/* Romp met een streep */}
      <path d="M8 13 Q9 11 14 11 L45 10.5 Q54 10.5 56.5 15 Q54 19.5 45 19.5 L14 19 Q8 18.5 8 13 Z" fill="#e2553f" stroke="#6e221a" strokeWidth={0.9} {...LINE} />
      <path d="M12 15.6 L54 15.2" stroke="#f6ead0" strokeWidth={1.6} />
      <ellipse cx={11} cy={16.6} rx={6} ry={1.5} fill="#b73a2e" stroke="#6e221a" strokeWidth={0.6} />
      {/* Bovenste vleugel op stijlen */}
      <path d="M24 11 L25 6 M38 10.6 L37 6" stroke="#6e221a" strokeWidth={0.9} />
      <path d="M21 6.2 L42 6.2 L40 3.6 L23 3.6 Z" fill="#f2e6c9" stroke="#6e221a" strokeWidth={0.8} {...LINE} />
      {/* Wielen */}
      <path d="M31 19 L29 24 M35 19 L37 24" stroke="#6e221a" strokeWidth={0.8} />
      <circle cx={29} cy={25} r={2.2} fill="#2b2b2b" />
      <circle cx={37} cy={25} r={2.2} fill="#2b2b2b" />
      {/* Neus en draaiende propeller */}
      <circle cx={57} cy={15} r={1.8} fill="#3a3a3a" />
      <ellipse cx={59} cy={15} rx={1.1} ry={8} className="plane-prop" />
    </svg>
  );
}

function Plane({ s }: { s: Shown }) {
  return (
    <div className={`plane-tow${s.flight!.dir === -1 ? ' back' : ''}`}>
      <div className="tow-shadow" />
      <div className="plane-bob">
        <span className="tow-banner">
          {s.text}
          {s.from && <span className="tow-from">{s.from}</span>}
        </span>
        <svg className="tow-rope" viewBox="0 0 26 10" width={26} height={10}>
          <path d="M0 5 Q13 8.5 26 3" fill="none" stroke="#5a4a3a" strokeWidth={0.9} />
        </svg>
        <PlaneArt />
      </div>
    </div>
  );
}

/** Het vliegtuigje met een spandoek, stil op zijn plek: het voorbeeld in het venster "Spandoek". */
export function TowPreview({ text, from }: { text: string; from?: string }) {
  return (
    <div className="tow-preview" aria-hidden>
      <div className="plane-tow">
        <div className="plane-bob">
          <span className="tow-banner">
            {text}
            {from && <span className="tow-from">{from}</span>}
          </span>
          <svg className="tow-rope" viewBox="0 0 26 10" width={26} height={10}>
            <path d="M0 5 Q13 8.5 26 3" fill="none" stroke="#5a4a3a" strokeWidth={0.9} />
          </svg>
          <PlaneArt />
        </div>
      </div>
    </div>
  );
}

export function GullArt() {
  return (
    <svg className="gull" viewBox="0 0 24 12" width={24} height={12}>
      <path d="M1 6 Q6 0.5 12 6 Q18 0.5 23 6 Q18 3.6 12 8 Q6 3.6 1 6 Z" fill="#fdfdfb" stroke="#5b6470" strokeWidth={0.9} {...LINE} />
      <path d="M1.2 6 Q2.6 4.4 4.2 4.3 M22.8 6 Q21.4 4.4 19.8 4.3" stroke="#3b414a" strokeWidth={1.3} fill="none" {...LINE} />
      <ellipse cx={12} cy={7.4} rx={1.7} ry={1.3} fill="#fdfdfb" stroke="#5b6470" strokeWidth={0.6} />
    </svg>
  );
}

/** Vijf meeuwen in een V, de punt vooraan. */
const GULLS = [
  { x: 62, y: 18 },
  { x: 42, y: 8 },
  { x: 40, y: 30 },
  { x: 20, y: 0 },
  { x: 18, y: 40 },
];

function Gulls({ s }: { s: Shown }) {
  return (
    <div className={`gulls${s.flight!.dir === -1 ? ' back' : ''}`}>
      {GULLS.map((g, i) => (
        <div key={i} className="gull-fly" style={{ left: g.x, top: g.y, ['--i' as string]: i } as CSSProperties}>
          <GullArt />
        </div>
      ))}
    </div>
  );
}

// ——— Op het water ———

export function SubArt() {
  return (
    <svg viewBox="0 0 78 44" width={78} height={44}>
      {/* Kielzog van de periscoop (alleen zichtbaar als alleen de periscoop boven water is) */}
      <path d="M40 7.4 Q43 5 47 7.4 M36 8 Q38 6.8 40 7.6" stroke="#ffffff" strokeWidth={1.1} fill="none" className="sub-wake" {...LINE} />
      {/* Matroos uit het luik (achter de toren, komt even kijken) */}
      <g className="sub-sailor">
        <circle cx={40} cy={13} r={3} fill="#e0b088" />
        <path d="M36.8 12.2 Q40 8.2 43.2 12.2 Z" fill="#f4f4f4" stroke="#22343a" strokeWidth={0.5} />
        <path d="M37 12 L43 12" stroke="#2f5a8a" strokeWidth={1} />
      </g>
      {/* Periscoop */}
      <g className="sub-scope">
        <rect x={45} y={2} width={1.8} height={14} fill="#3d5157" />
        <rect x={45} y={1} width={5} height={3} rx={0.8} fill="#3d5157" />
        <rect x={48.4} y={1.8} width={1.4} height={1.4} fill="#cfe9ee" />
      </g>
      {/* Toren met luik */}
      <path d="M30 25.5 L33 15 L49 15 L51 25.5 Z" fill="#628a95" stroke="#22343a" strokeWidth={1} {...LINE} />
      <rect x={37} y={14} width={6} height={1.6} rx={0.6} fill="#22343a" />
      <rect x={44} y={18} width={3} height={2.2} rx={0.5} fill="#cfe9ee" stroke="#22343a" strokeWidth={0.5} />
      {/* Roer en schroef */}
      <path d="M7 29 L2 24.5 L3.4 33 Z" fill="#628a95" stroke="#22343a" strokeWidth={0.8} {...LINE} />
      <ellipse cx={2.4} cy={36} rx={1.2} ry={3.4} fill="#c79a3c" stroke="#22343a" strokeWidth={0.6} className="sub-prop" />
      {/* Romp met een oranje streep en patrijspoorten */}
      <path d="M5 34 Q5 25.5 17 25 L60 25 Q75 26 76 34 Q74 41.5 60 42 L17 42 Q6 41.5 5 34 Z" fill="#567a84" stroke="#22343a" strokeWidth={1} />
      <path d="M8 35 L74 35" stroke="#e0823a" strokeWidth={2.2} />
      {[22, 34, 46, 58].map((x) => (
        <circle key={x} cx={x} cy={30} r={2.1} fill="#cfe9ee" stroke="#22343a" strokeWidth={0.8} />
      ))}
      <path d="M10 28 Q30 26.4 60 26.6" stroke="#86a8b1" strokeWidth={1.1} fill="none" strokeLinecap="round" />
    </svg>
  );
}

function Submarine() {
  const { w, h } = SCENES.duikboot;
  const wl = 44;
  return (
    <>
      <Dive w={w} h={h} wl={wl}>
        <Part className="sub-body" x={36} y={wl - 34} w={78} h={44}>
          <SubArt />
        </Part>
      </Dive>
      <Part className="sub-foam" x={30} y={wl - 5} w={90} h={10}>
        <Foam w={90} />
      </Part>
      <Part className="sub-bubbles" x={96} y={wl - 8} w={24} h={12}>
        <Bubbles />
      </Part>
    </>
  );
}

export function SharkFin() {
  return (
    <svg viewBox="0 0 22 14" width={22} height={14}>
      <path d="M3 13.5 Q8 12.5 8 2 Q13 5 17 13.5 Z" fill="#6d7a86" stroke="#2f3a44" strokeWidth={0.9} {...LINE} />
      <path d="M8.6 4.6 Q11.6 7 13.6 11.6" stroke="#93a1ad" strokeWidth={0.9} fill="none" strokeLinecap="round" />
      <path d="M15.5 13.4 Q18.5 11 21.5 13.4 M0.5 13.2 Q2 12.2 3.2 13.2" stroke="#ffffff" strokeWidth={1.1} fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** De haai van bovenaf, onder water (de kop wijst naar beneden: zo zwemt hij met de klok mee). */
function SharkShadow() {
  return (
    <svg viewBox="-9 -26 18 48" width={18} height={48}>
      <path
        d="M0 21 Q3.4 16 3.8 6 Q4 -6 0 -18 L3.6 -24 L0 -20.5 L-3.6 -24 L0 -18 Q-4 -6 -3.8 6 Q-3.4 16 0 21 Z M3.4 8 L7 11.4 L3.2 10.6 Z M-3.4 8 L-7 11.4 L-3.2 10.6 Z"
        fill="rgb(8 30 52 / 0.3)"
      />
    </svg>
  );
}

function Shark() {
  return (
    <div className="shark-orbit" style={{ left: 56, top: 34 }}>
      <div className="shark-arm">
        <div className="shark-at">
          <div className="shark-shadow">
            <SharkShadow />
          </div>
          <div className="shark-upright">
            <div className="shark-unsquash">
              <div className="shark-face">
                <div className="shark-window">
                  <div className="shark-fin">
                    <SharkFin />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RaftArt() {
  return (
    <svg viewBox="0 0 48 50" width={48} height={50}>
      {/* Mast met een gelapt zeil */}
      <path d="M33 41 L33 7" stroke="#6b4a2a" strokeWidth={1.8} strokeLinecap="round" />
      <path d="M34 9 Q43 14 42 27 L34 29 Z" fill="#efe3c4" stroke="#8a7a5a" strokeWidth={0.8} className="raft-sail" {...LINE} />
      <rect x={36} y={17} width={3.4} height={3.4} fill="#d9a77a" stroke="#8a7a5a" strokeWidth={0.4} transform="rotate(8 37.7 18.7)" />
      {/* De schipbreukeling: strohoed, baard, gestreept hemd, korte broek */}
      <path d="M15.5 40 L16 33 M19.5 40 L19 33" stroke="#e0b088" strokeWidth={2} strokeLinecap="round" />
      <rect x={14} y={28.5} width={7} height={5.5} rx={1} fill="#4f6f9a" />
      <path d="M13.5 30 L14.5 21 Q17.5 19 20.5 21 L21.5 30 Z" fill="#f4efe4" stroke="#6b5a48" strokeWidth={0.6} {...LINE} />
      <path d="M14.2 24 L20.9 24 M14 27 L21.2 27" stroke="#d6503d" strokeWidth={1.1} />
      <path d="M14.6 22 L12.6 29" stroke="#e0b088" strokeWidth={1.8} strokeLinecap="round" />
      <g className="raft-arm">
        <path d="M20.4 22 L25.4 15" stroke="#e0b088" strokeWidth={1.8} strokeLinecap="round" />
        <circle cx={25.8} cy={14.4} r={1.4} fill="#e0b088" />
      </g>
      <circle cx={17.5} cy={17} r={3.4} fill="#e0b088" />
      <path d="M14.4 17.4 Q17.5 23.8 20.6 17.4 Q17.5 19.6 14.4 17.4 Z" fill="#8a5a33" />
      <path d="M14.8 14 Q15 10.6 17.5 10.6 Q20 10.6 20.2 14 Z" fill="#e6c46a" stroke="#9a7a2a" strokeWidth={0.5} />
      <ellipse cx={17.5} cy={14.2} rx={5.6} ry={1.4} fill="#e6c46a" stroke="#9a7a2a" strokeWidth={0.5} />
      {/* Twee stammen met touw */}
      <rect x={2} y={39} width={44} height={5} rx={2.5} fill="#a8743f" stroke="#4e321a" strokeWidth={0.8} />
      <rect x={4} y={43} width={41} height={5} rx={2.5} fill="#8f5f32" stroke="#4e321a" strokeWidth={0.8} />
      <path d="M9 38.6 L9 48.4 M39 38.6 L39 48.4" stroke="#d8c08a" strokeWidth={1.3} />
    </svg>
  );
}

function Raft({ s }: { s: Shown }) {
  const { w, h } = SCENES.vlot;
  const wl = 62;
  return (
    <>
      <Dive w={w} h={h} wl={wl}>
        <Part className="raft-drift" x={14} y={wl - 45} w={48} h={50}>
          <div className="raft-bob">
            <RaftArt />
          </div>
        </Part>
      </Dive>
      <Part className="raft-drift" x={6} y={wl - 5} w={64} h={10}>
        <div className="ripple-pulse">
          <Foam w={64} />
        </div>
      </Part>
      <Part className="raft-drift" x={22} y={0} w={60} h={18}>
        <div className="say-flip">
          <span className="raft-say">{s.text}</span>
        </div>
      </Part>
    </>
  );
}

export function ShipArt() {
  return (
    <svg viewBox="0 0 72 64" width={72} height={64}>
      {/* Masten, wimpel en zeilen */}
      <path d="M24 50 L24 6 M46 50 L46 12" stroke="#5a3a1e" strokeWidth={1.6} />
      <path d="M24 6 L32 8 L24 10.4 Z" fill="#c0392b" className="ship-flag" />
      <path d="M14 11 Q24 9 34 11 Q36 22 34 33 Q24 31 14 33 Q12 22 14 11 Z" fill="#f4ecd6" stroke="#8a7a5a" strokeWidth={0.8} />
      <path d="M37 16 Q46 14 55 16 Q57 26 55 36 Q46 34 37 36 Q35 26 37 16 Z" fill="#f4ecd6" stroke="#8a7a5a" strokeWidth={0.8} />
      <path d="M14.4 22 Q24 20.4 34.6 22 M37.4 26 Q46 24.4 55.6 26" stroke="#d9cfb4" strokeWidth={0.8} fill="none" />
      <path d="M47 13 L69 41 L50 41 Z" fill="#efe5cc" stroke="#8a7a5a" strokeWidth={0.8} {...LINE} />
      <path d="M62 46 L71 40" stroke="#5a3a1e" strokeWidth={1.4} />
      {/* Romp met kajuit, sierstreep en patrijspoorten */}
      <rect x={4} y={40} width={10} height={5} fill="#8a5a33" stroke="#3d2414" strokeWidth={0.8} />
      <path d="M3 45 L66 45 Q64 52 58 58 Q36 61 13 58 Q6 53 3 45 Z" fill="#7a4a2a" stroke="#3d2414" strokeWidth={1} {...LINE} />
      <path d="M3 45 L66 45" stroke="#3d2414" strokeWidth={1.6} />
      <path d="M6 50.5 Q35 52 64 50" stroke="#d9b36a" strokeWidth={1.4} fill="none" />
      {[16, 28, 40, 52].map((x) => (
        <circle key={x} cx={x} cy={54.4} r={1.3} fill="#2a180c" />
      ))}
    </svg>
  );
}

/** Het reddingssloepje: de kapitein (met steek) en een matroos die roeit. */
export function DinghyArt() {
  return (
    <svg viewBox="0 0 28 16" width={28} height={16}>
      <g className="oar">
        <path d="M14 9 L7 15" stroke="#5a3a1e" strokeWidth={1.1} strokeLinecap="round" />
      </g>
      <circle cx={9} cy={5.6} r={2.2} fill="#e0b088" />
      <path d="M6 4.6 Q9 1.4 12 4.6 Z" fill="#222222" />
      <rect x={7.2} y={7.4} width={3.6} height={3} rx={0.8} fill="#2f3a6a" />
      <circle cx={17} cy={5.8} r={2.2} fill="#e0b088" />
      <path d="M14.8 5 Q17 2.8 19.2 5 Z" fill="#f4f4f4" />
      <rect x={15.2} y={7.6} width={3.6} height={3} rx={0.8} fill="#f4efe4" stroke="#d6503d" strokeWidth={0.5} />
      <path d="M2 9.5 L26 9.5 Q24 14 20 15 L8 15 Q4 14 2 9.5 Z" fill="#b07a45" stroke="#4e321a" strokeWidth={0.8} {...LINE} />
    </svg>
  );
}

function Ship() {
  const { w, h } = SCENES.schip;
  const wl = 70;
  return (
    <>
      <Dive w={w} h={h} wl={wl}>
        <Part className="ship-body" x={70} y={wl - 55} w={72} h={64}>
          <div className="ship-bob">
            <ShipArt />
          </div>
        </Part>
      </Dive>
      <Part className="ship-splash" x={126} y={wl - 12} w={20} h={12}>
        <Splash />
      </Part>
      <Part className="ship-foam" x={74} y={wl - 5} w={76} h={10}>
        <Foam w={76} />
      </Part>
      <Part className="ship-bubbles" x={100} y={wl - 8} w={24} h={12}>
        <Bubbles />
      </Part>
      <Part className="ship-dinghy" x={104} y={wl - 11} w={28} h={16}>
        <DinghyArt />
      </Part>
    </>
  );
}

export function WhaleArt() {
  return (
    <svg viewBox="0 0 82 42" width={82} height={42}>
      <path d="M2 27 Q9 8 40 7 Q70 6 79 23 Q78 34 62 37 L16 37 Q4 35 2 27 Z" fill="#5f7f9b" stroke="#2c4256" strokeWidth={1} />
      <path d="M28 9 Q31 4.6 34.4 8" fill="#5f7f9b" stroke="#2c4256" strokeWidth={0.8} />
      <path d="M14 14 Q36 9 60 10" stroke="#8fb0c8" strokeWidth={1.4} fill="none" strokeLinecap="round" />
      <path d="M46 31 L72 28 M44 34 L69 31" stroke="#2c4256" strokeWidth={0.6} opacity={0.6} />
      <path d="M58 27 Q68 28.4 78 24" stroke="#2c4256" strokeWidth={0.8} fill="none" />
      <circle cx={68} cy={21} r={1.3} fill="#1b2a38" />
      <ellipse cx={54} cy={7.6} rx={1.6} ry={0.7} fill="#2c4256" />
    </svg>
  );
}

export function WhaleSpout() {
  return (
    <svg viewBox="0 0 24 28" width={24} height={28}>
      <g fill="#ffffff" opacity={0.92}>
        <path d="M11 28 Q9 16 4 9 Q8 10 10.5 16 Q11 8 12 2 Q13 8 13.5 16 Q16 10 20 9 Q15 16 13 28 Z" />
        <circle cx={3} cy={8} r={1.6} />
        <circle cx={21} cy={8} r={1.6} />
        <circle cx={8} cy={4} r={1.2} />
        <circle cx={16} cy={4} r={1.2} />
        <circle cx={12} cy={1.4} r={1.1} />
      </g>
    </svg>
  );
}

export function WhaleTail() {
  return (
    <svg viewBox="0 0 32 24" width={32} height={24}>
      <path
        d="M12.4 24 Q14.4 17 15 12.8 C10 12 4.6 9 1 2 C7 4.5 12 5 16 8.5 C20 5 25 4.5 31 2 C27.4 9 22 12 17 12.8 Q17.6 17 19.6 24 Z"
        fill="#5f7f9b"
        stroke="#2c4256"
        strokeWidth={1}
        {...LINE}
      />
    </svg>
  );
}

function Whale() {
  const { w, h } = SCENES.walvis;
  const wl = 54;
  return (
    <>
      <Dive w={w} h={h} wl={wl}>
        <Part className="whale-body" x={30} y={wl - 26} w={82} h={42}>
          <WhaleArt />
          <div className="whale-spout">
            <WhaleSpout />
          </div>
        </Part>
        <Part className="whale-tail" x={28} y={wl - 24} w={32} h={24}>
          <WhaleTail />
        </Part>
      </Dive>
      <Part className="whale-foam" x={26} y={wl - 5} w={96} h={10}>
        <Foam w={96} />
      </Part>
      <Part className="whale-splash" x={30} y={wl - 14} w={28} h={17}>
        <Splash w={28} />
      </Part>
    </>
  );
}

export function DolphinArt() {
  return (
    <svg viewBox="0 -1 36 16" width={36} height={16}>
      <path d="M4 9.5 L0.8 6 Q2 9.5 0.8 13 Z" fill="#5a7b98" stroke="#2c4256" strokeWidth={0.7} {...LINE} />
      <path d="M15 3.6 Q16.5 -0.5 20 3.4 Z" fill="#5a7b98" stroke="#2c4256" strokeWidth={0.8} {...LINE} />
      <path d="M2 9 Q9 2 22 3.5 Q29 4 34.5 8 Q30 9 26 9.6 Q14 12.5 5 10.5 Z" fill="#5a7b98" stroke="#2c4256" strokeWidth={0.8} {...LINE} />
      <path d="M10 10.6 Q20 11.6 27 9.6 Q20 9 10 10.6 Z" fill="#cfe0ea" />
      <path d="M30 8.4 Q32 8.9 34 8.2" stroke="#2c4256" strokeWidth={0.5} fill="none" />
      <circle cx={29} cy={6.5} r={0.8} fill="#1b2a38" />
    </svg>
  );
}

/** Drie dolfijnen die na elkaar springen (elk aan een arm van 34 pixels om een draaipunt diep onder water). */
const DOLPHINS = [46, 88, 130];

function Dolphins() {
  const { w, h } = SCENES.dolfijnen;
  const wl = 52;
  return (
    <>
      <Dive w={w} h={h} wl={wl}>
        {DOLPHINS.map((x, i) => (
          <div key={i} className="dolphin-arm" style={{ left: x, top: wl + 18, ['--i' as string]: i } as CSSProperties}>
            <div className="dolphin">
              <DolphinArt />
            </div>
          </div>
        ))}
      </Dive>
      {DOLPHINS.map((x, i) => (
        <div key={i}>
          <Part className="dolphin-splash out" x={x - 39} y={wl - 12} w={20} h={12} style={{ ['--i' as string]: i } as CSSProperties}>
            <Splash />
          </Part>
          <Part className="dolphin-splash in" x={x + 19} y={wl - 12} w={20} h={12} style={{ ['--i' as string]: i } as CSSProperties}>
            <Splash />
          </Part>
        </div>
      ))}
    </>
  );
}

export function BottleArt() {
  return (
    <svg viewBox="0 0 28 14" width={28} height={14}>
      <path
        d="M2 7 Q2 2.5 7 2.5 L16 2.5 Q19 2.5 20.5 4.6 L24 5.4 L24 8.6 L20.5 9.4 Q19 11.5 16 11.5 L7 11.5 Q2 11.5 2 7 Z"
        fill="rgb(90 170 130 / 0.78)"
        stroke="#2f6b50"
        strokeWidth={0.8}
      />
      <rect x={5} y={5} width={11} height={4} rx={1.6} fill="#f3e7c6" />
      <path d="M10.5 5 L10.5 9" stroke="#c0392b" strokeWidth={0.9} />
      <rect x={24} y={5.2} width={3} height={3.6} rx={0.8} fill="#b98a55" stroke="#6e4e2a" strokeWidth={0.5} />
      <path d="M5 4.2 L14 4.2" stroke="#ffffff" strokeWidth={0.8} opacity={0.85} strokeLinecap="round" />
    </svg>
  );
}

function Bottle() {
  const { w, h } = SCENES.flessenpost;
  const wl = 28;
  return (
    <>
      <Dive w={w} h={h} wl={wl}>
        <Part className="bottle-drift" x={14} y={wl - 9} w={28} h={14}>
          <div className="bottle-bob">
            <BottleArt />
          </div>
        </Part>
      </Dive>
      <Part className="bottle-drift" x={10} y={wl - 5} w={36} h={10}>
        <div className="ripple-pulse">
          <Foam w={36} />
        </div>
      </Part>
    </>
  );
}

const SEA_ART: Partial<Record<SceneKind, (s: Shown) => ReactNode>> = {
  duikboot: () => <Submarine />,
  haai: () => <Shark />,
  vlot: (s) => <Raft s={s} />,
  schip: () => <Ship />,
  walvis: () => <Whale />,
  dolfijnen: () => <Dolphins />,
  flessenpost: () => <Bottle />,
};

/** Eén tafereel, op zijn plek en met zijn duur (los te tekenen voor tests). */
export function SceneView({ s }: { s: Shown }) {
  const def = SCENES[s.kind];
  if (def.layer === 'lucht') {
    const f = s.flight!;
    const style = {
      ['--ms' as string]: `${s.ms}ms`,
      ['--fx' as string]: `${f.from.x}px`,
      ['--fy' as string]: `${f.from.y}px`,
      ['--tx' as string]: `${f.to.x}px`,
      ['--ty' as string]: `${f.to.y}px`,
    } as CSSProperties;
    return (
      <div className={`sky-scene sky-${s.kind}`} style={style} data-scene={s.kind}>
        <div className="sky-size" style={s.scale === 1 ? undefined : { transform: `scale(${s.scale})` }}>
          {s.kind === 'vliegtuig' ? <Plane s={s} /> : <Gulls s={s} />}
        </div>
      </div>
    );
  }
  const style = {
    left: s.x,
    top: s.y,
    width: def.w,
    height: def.h,
    ['--ms' as string]: `${s.ms}ms`,
    transform: s.scale === 1 ? undefined : `scale(${s.scale})`,
  } as CSSProperties;
  return (
    <div className={`sea-scene sea-${s.kind}`} style={style} data-scene={s.kind}>
      <div className={`sea-stage${s.flip ? ' sea-flip' : ''}`}>{SEA_ART[s.kind]!(s)}</div>
    </div>
  );
}

/**
 * Is hier open zee te zien? Alleen als het bovenste element doorzichtig is: de pagina zelf, een lege
 * container zonder achtergrond of tekst, of het bord op een plek zonder getekende inhoud.
 */
export function seeThrough(el: Element): boolean {
  if (el === document.documentElement || el === document.body) return true;
  if (el.namespaceURI === 'http://www.w3.org/2000/svg') return el.tagName.toLowerCase() === 'svg' && el.classList.contains('board');
  if (el.matches('button, input, textarea, select, a, img, video, canvas, iframe, label, [role="button"]')) return false;
  for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return false;
  const css = getComputedStyle(el);
  const clear = css.backgroundColor === 'transparent' || /rgba\(.*,\s*0\)$/.test(css.backgroundColor);
  return clear && css.backgroundImage === 'none';
}

/** Vakjes van 20 pixels; per beeld hooguit een paar milliseconden meten. */
const CELL = 20;
const SLICE_MS = 5;

/**
 * Kies een plek en de details voor een tafereel; `null` als er nu geen open zee voor is (of als `alive`
 * intussen nee zegt). Het meten van open zee gaat in stukjes, tussen de beelden door.
 */
export async function placeScene(
  kind: SceneKind,
  id: number,
  names: string[],
  rng: Rng,
  alive: () => boolean = () => true,
  message: SkyMessage | null = null,
): Promise<Shown | null> {
  const def = SCENES[kind];
  const view = { w: window.innerWidth, h: window.innerHeight };
  const big = sizeFor(view);
  if (def.layer === 'lucht') {
    const text = kind === 'vliegtuig' ? (message?.text ?? bannerText(names, rng)) : undefined;
    const from = kind === 'vliegtuig' ? message?.from : undefined;
    const length = (kind === 'vliegtuig' ? 130 + (text!.length + (from ? from.length * 0.75 + 2 : 0)) * 8 : 100) * big;
    const flight = flightPath(view, length, def.speed! * big, rng);
    return { id, kind, ms: flight.ms, x: 0, y: 0, scale: big, flip: false, flight, text, ...(from ? { from } : {}) };
  }
  const seen = new Map<Element, boolean>();
  const isOpen = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y);
    if (!el) return false;
    let open = seen.get(el);
    if (open === undefined) seen.set(el, (open = seeThrough(el)));
    return open;
  };
  const grid = emptyGrid(view, CELL);
  let next = 0;
  while (next < grid.open.length) {
    const until = performance.now() + SLICE_MS;
    next = measureCells(grid, next, isOpen, () => performance.now() > until);
    await new Promise((done) => setTimeout(done, 16));
    if (!alive()) return null;
  }
  const spot = findSpot(def, grid, rng, big);
  if (!spot) return null;
  const text = kind === 'vlot' ? RAFT_CALLS[Math.floor(rng() * RAFT_CALLS.length)] : undefined;
  return { id, kind, ms: def.ms, ...spot, flip: rng() < 0.5, text };
}

interface Props {
  /** Namen van de spelers (voor het spandoek: "Hup Erik!"). */
  names: string[];
  /** Berichten van spelers op het spandoek (online): die vliegen meteen en daarna geregeld langs. */
  messages?: SkyMessage[];
  /** Geluid aan: dan hoor je het vliegtuigje overkomen. */
  sound?: boolean;
}

/** De twee lagen (water en lucht) en de planning: één tafereel tegelijk, met rust ertussen. */
export function SeaLife({ names, messages = [], sound = false }: Props) {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [shown, setShown] = useState<Shown | null>(null);
  const nameRef = useRef(names);
  nameRef.current = names;
  const messageRef = useRef(messages);
  messageRef.current = messages;
  /** Een nieuw bericht: niet de hele rust afwachten (gezet door de planning hieronder). */
  const nudgeRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (reduced) return;
    const forced = forcedScene(window.location.search);
    const rng = Math.random;
    let bag: SceneKind[] = [];
    let last: SceneKind | null = null;
    let id = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    /** Er speelt nu iets (of het wordt geplaatst): dan niet voordringen. */
    let busy = false;
    /** Per bericht wanneer het hier voor het laatst vloog, en hoeveel taferelen er sindsdien waren. */
    const flown = new Map<string, number>();
    let since = 0;
    const wait = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void tick(), ms);
    };
    nudgeRef.current = () => {
      if (!busy && hasFreshMessage(messageRef.current, flown, Date.now())) wait(1500);
    };
    async function tick() {
      // In een andere tab of met de telefoon op slot: niets afspelen, straks weer kijken.
      if (document.visibilityState === 'hidden') return wait(5000);
      busy = true;
      const now = Date.now();
      let message = forced && forced !== 'vliegtuig' ? null : pickMessage(messageRef.current, flown, forced ? Infinity : since, now);
      let kind: SceneKind;
      if (forced) kind = forced;
      else if (message) kind = 'vliegtuig';
      else {
        if (bag.length === 0) bag = fillBag(rng, last);
        kind = bag.shift()!;
        // Het vliegtuigje komt toch langs: dan met een bericht, als er een rondvliegt.
        if (kind === 'vliegtuig') message = pickMessage(messageRef.current, flown, Infinity, now);
      }
      const scene = await placeScene(kind, ++id, nameRef.current, rng, () => alive, message);
      if (!alive) return;
      // Geen open zee voor dit tafereel (bijv. een klein scherm): zo meteen het volgende.
      if (!scene) {
        busy = false;
        return wait(forced ? 1500 : 4000);
      }
      last = kind;
      if (message) {
        flown.set(message.id, now);
        since = 0;
      } else since++;
      setShown(scene);
      timer = setTimeout(() => {
        setShown(null);
        busy = false;
        wait(forced ? 1200 : nextGap(rng, false));
      }, scene.ms + 200);
    }
    wait(forced ? 600 : nextGap(rng, true));
    return () => {
      alive = false;
      nudgeRef.current = () => {};
      clearTimeout(timer);
      setShown(null);
    };
  }, [reduced]);

  // Het vliegtuigje komt over: zijn motor, zolang het vliegt. Geluid uit of de tab weg: meteen stil. Wordt het
  // geluid halverwege aangezet, dan wacht het op het volgende vliegtuigje (anders klopt de plek niet).
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const stopPlaneRef = useRef<() => void>(() => {});
  const plane = shown?.kind === 'vliegtuig' ? shown : null;
  useEffect(() => {
    if (!plane?.flight || !soundRef.current) return;
    const stop = playPlane(plane.flight, window.innerWidth);
    stopPlaneRef.current = stop;
    const onHide = () => {
      if (document.visibilityState === 'hidden') stop();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      stop();
      stopPlaneRef.current = () => {};
      document.removeEventListener('visibilitychange', onHide);
    };
    // Eén keer per vlucht.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plane?.id]);
  useEffect(() => {
    if (!sound) stopPlaneRef.current();
  }, [sound]);

  // Een nieuw bericht (ook je eigen, net verstuurd): binnen een paar tellen in de lucht.
  const messageKey = messages.map((m) => m.id).join(' ');
  useEffect(() => nudgeRef.current(), [messageKey]);

  const layer = shown ? SCENES[shown.kind].layer : null;
  return (
    <>
      <div className="sea-life" aria-hidden>
        {shown && layer === 'zee' && <SceneView key={shown.id} s={shown} />}
      </div>
      <div className="sky-life" aria-hidden>
        {shown && layer === 'lucht' && <SceneView key={shown.id} s={shown} />}
      </div>
    </>
  );
}
