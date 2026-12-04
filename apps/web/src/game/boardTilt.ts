/**
 * Gekanteld bord (groot scherm): het bord ligt als een voorwerp op tafel, schuin van voren bekeken.
 *
 * Alles hangt af van één kantelhoek: de draaiing van het vlak, de tegendraaiing van de staande stukken
 * en de maat en verschuiving van het podium. Ga niet verder dan 50°, anders worden de cijfers op de
 * fiches slecht leesbaar.
 */
export const TILT_DEG = 40;

/** Perspectief als veelvoud van de breedte van het podium. */
export const PERSPECTIVE = 1.6;

/** Pas vanaf deze vensterbreedte kan het bord kantelen; daaronder altijd plat. */
export const TILT_MIN_WIDTH = 900;

/** Speling rond het gekantelde bord (deel van de breedte): ruimte voor de dikte en de schaduw. */
const SLACK = 0.04;

const round = (n: number) => Math.round(n * 100) / 100;

export interface StageGeometry {
  /** Breedte van het podium (CSS, in container-eenheden). */
  width: string;
  /** Verticale verschuiving in procenten van de eigen hoogte (`translate(-50%, shift%)`). */
  shift: number;
  /** Perspectief (CSS). */
  perspective: string;
}

/**
 * Maat en plek van het podium voor een bord van `w` × `h`, plat of gekanteld.
 *
 * Plat past het bord precies in het bordgebied. Gekanteld wordt het bord door het perspectief onder
 * breder en boven smaller; de hoogte die het dan inneemt bepaalt hoe breed het mag zijn, en omdat het
 * iets naar beneden zakt schuift het podium wat omhoog.
 */
export function stageGeometry(w: number, h: number, tilted: boolean, deg = TILT_DEG): StageGeometry {
  const H = h / w;
  if (!tilted) {
    const width = `min(100cqw, ${round(100 / H)}cqh)`;
    return { width, shift: -50, perspective: `calc(${width} * ${PERSPECTIVE})` };
  }
  const t = (deg * Math.PI) / 180;
  const z = (H / 2) * Math.sin(t);
  const below = ((H / 2) * Math.cos(t) * PERSPECTIVE) / (PERSPECTIVE - z);
  const above = ((H / 2) * Math.cos(t) * PERSPECTIVE) / (PERSPECTIVE + z);
  const width = `min(100cqw, ${round(100 / (below + above + SLACK))}cqh)`;
  return { width, shift: round(-50 - ((below - above) / 2 / H) * 100), perspective: `calc(${width} * ${PERSPECTIVE})` };
}

/**
 * Een vaste "toevallige" waarde tussen 0 en 1 per stuk (`id`) en eigenschap (`k`): zo staat elk stuk
 * net iets scheef, maar bij elke render op dezelfde manier.
 */
export function wobble(id: number, k: number): number {
  const x = Math.sin(id * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

let support: boolean | null = null;

/** Kan deze browser het (container-eenheden en echte 3D)? Zo niet, dan blijft het bord plat. */
export function canTilt(): boolean {
  if (support === null) {
    support =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('width', '1cqw') &&
      CSS.supports('transform-style', 'preserve-3d');
  }
  return support;
}

const KEY = 'eiland.boardTilt';

/** Gekanteld of plat, per apparaat bewaard. Standaard gekanteld. */
export function loadTilt(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'flat';
  } catch {
    return true;
  }
}

export function saveTilt(tilted: boolean) {
  try {
    localStorage.setItem(KEY, tilted ? 'tilt' : 'flat');
  } catch {
    // alleen een gemak
  }
}
