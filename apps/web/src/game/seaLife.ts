import { useSyncExternalStore } from 'react';

/**
 * Leven op zee: af en toe gebeurt er iets in het open water rond het eiland of in de lucht erboven.
 * Een vliegtuigje met een spandoek, meeuwen, een duikboot die boven komt en weer duikt, een haai die
 * rondjes zwemt, een schipbreukeling op een vlot, een schip dat zinkt (de bemanning roeit weg), een
 * walvis die blaast, springende dolfijnen en flessenpost. Alles eigen getekend, klikken gaan erdoorheen en
 * het staat uit bij *verminderde beweging* of als je het in het menu uitzet. Online kunnen spelers het
 * vliegtuigje een eigen bericht laten slepen (een spandoek): dat vliegt dan geregeld langs.
 *
 * Hier staat de logica (welk tafereel, wanneer en waar); de tekeningen staan in `SeaLife.tsx`.
 */
export type SceneKind = 'vliegtuig' | 'meeuwen' | 'duikboot' | 'haai' | 'vlot' | 'schip' | 'walvis' | 'dolfijnen' | 'flessenpost';

export interface SceneDef {
  /** Op het water (onder het bord, alleen in open zee) of in de lucht (over het scherm, onder de panelen). */
  layer: 'zee' | 'lucht';
  /** Het stuk open zee dat het tafereel nodig heeft, in CSS-pixels (alleen op het water). */
  w: number;
  h: number;
  /** Hoe lang het duurt (ms). In de lucht: snelheid in pixels per seconde (de duur volgt uit de afstand). */
  ms: number;
  speed?: number;
  /** Voor de uitleg. */
  label: string;
}

export const SCENES: Record<SceneKind, SceneDef> = {
  vliegtuig: { layer: 'lucht', w: 0, h: 0, ms: 0, speed: 120, label: 'een vliegtuigje met een spandoek' },
  meeuwen: { layer: 'lucht', w: 0, h: 0, ms: 0, speed: 70, label: 'een zwerm meeuwen' },
  duikboot: { layer: 'zee', w: 150, h: 90, ms: 16000, label: 'een duikboot die boven komt en weer duikt' },
  haai: { layer: 'zee', w: 112, h: 62, ms: 13000, label: 'een haai die rondjes zwemt' },
  vlot: { layer: 'zee', w: 170, h: 80, ms: 24000, label: 'een schipbreukeling op een vlot' },
  schip: { layer: 'zee', w: 190, h: 96, ms: 20000, label: 'een schip dat zinkt (de bemanning roeit weg)' },
  walvis: { layer: 'zee', w: 132, h: 76, ms: 12000, label: 'een walvis die blaast en duikt' },
  dolfijnen: { layer: 'zee', w: 176, h: 74, ms: 7000, label: 'springende dolfijnen' },
  flessenpost: { layer: 'zee', w: 120, h: 44, ms: 20000, label: 'flessenpost' },
};

export const SCENE_KINDS = Object.keys(SCENES) as SceneKind[];

/** Willekeur (0 ≤ x < 1); in tests vast. */
export type Rng = () => number;

/** Hoe lang het stil is: het eerste tafereel na een paar tellen, daarna elke halve minuut ongeveer. */
export function nextGap(rng: Rng, first: boolean): number {
  return Math.round(first ? 5000 + rng() * 6000 : 18000 + rng() * 24000);
}

/**
 * Een zak met alle taferelen in willekeurige volgorde: pas als alles is geweest, begint een nieuwe zak
 * (en die begint niet met het tafereel dat net was).
 */
export function fillBag(rng: Rng, last: SceneKind | null): SceneKind[] {
  const bag = [...SCENE_KINDS];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j]!, bag[i]!];
  }
  if (bag[0] === last) [bag[0], bag[1]] = [bag[1]!, bag[0]!];
  return bag;
}

export interface Spot {
  x: number;
  y: number;
  scale: number;
}

/** Het scherm in vakjes van `cell` pixels: per vakje of er open zee te zien is (gemeten in het midden). */
export interface SeaGrid {
  cols: number;
  rows: number;
  cell: number;
  open: Uint8Array;
}

export function emptyGrid(view: { w: number; h: number }, cell: number): SeaGrid {
  const cols = Math.floor(view.w / cell);
  const rows = Math.floor(view.h / cell);
  return { cols, rows, cell, open: new Uint8Array(cols * rows) };
}

/**
 * Meet vakjes vanaf nummer `from` tot `stop()` zegt dat het genoeg is (of alles gemeten is) en geef terug
 * waar je verder moet. Zo kan de app het meten over een paar beelden verdelen en hapert het spel niet.
 */
export function measureCells(grid: SeaGrid, from: number, isOpen: (x: number, y: number) => boolean, stop: () => boolean): number {
  const { cols, cell, open } = grid;
  let i = from;
  while (i < open.length) {
    open[i] = isOpen((i % cols) * cell + cell / 2, Math.floor(i / cols) * cell + cell / 2) ? 1 : 0;
    i++;
    if (stop()) break;
  }
  return i;
}

/** Het hele raster in één keer (voor tests). */
export function openGrid(view: { w: number; h: number }, cell: number, isOpen: (x: number, y: number) => boolean): SeaGrid {
  const grid = emptyGrid(view, cell);
  measureCells(grid, 0, isOpen, () => false);
  return grid;
}

/**
 * Een plek in open zee voor een tafereel van `w` × `h` (plus een rand van 12 pixels): alle vakjes eronder
 * moeten open zee zijn. Eerst op de maat voor dit scherm (`big`), dan op ware grootte en kleiner
 * (telefoon). Uit alle plekken die passen, kiest het toeval. Niets: `null`.
 */
export function findSpot(size: { w: number; h: number }, grid: SeaGrid, rng: Rng, big = 1): Spot | null {
  const pad = 12;
  const { cols, rows, cell, open } = grid;
  // Optelsom per rechthoek: hoeveel open vakjes er linksboven van (c, r) liggen.
  const sum = new Int32Array((cols + 1) * (rows + 1));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      sum[(r + 1) * (cols + 1) + c + 1] = open[r * cols + c]! + sum[r * (cols + 1) + c + 1]! + sum[(r + 1) * (cols + 1) + c]! - sum[r * (cols + 1) + c]!;
    }
  }
  const area = (c: number, r: number, cw: number, ch: number) =>
    sum[(r + ch) * (cols + 1) + c + cw]! - sum[r * (cols + 1) + c + cw]! - sum[(r + ch) * (cols + 1) + c]! + sum[r * (cols + 1) + c]!;
  for (const scale of [...(big > 1 ? [big] : []), 1, 0.75, 0.55]) {
    const w = size.w * scale;
    const h = size.h * scale;
    const cw = Math.ceil((w + pad * 2) / cell);
    const ch = Math.ceil((h + pad * 2) / cell);
    const fits: number[] = [];
    for (let r = 0; r + ch <= rows; r++) for (let c = 0; c + cw <= cols; c++) if (area(c, r, cw, ch) === cw * ch) fits.push(r * cols + c);
    if (fits.length === 0) continue;
    const at = fits[Math.floor(rng() * fits.length)]!;
    const c = at % cols;
    const r = Math.floor(at / cols);
    return { x: Math.round(c * cell + (cw * cell - w) / 2), y: Math.round(r * cell + (ch * cell - h) / 2), scale };
  }
  return null;
}

/** Op een groot scherm mag alles wat groter (tot 1,6 keer): anders zie je het nauwelijks. */
export function sizeFor(view: { w: number; h: number }): number {
  const k = Math.min(view.w, view.h * 1.6) / 900;
  return Math.round(Math.min(1.6, Math.max(1, k)) * 100) / 100;
}

export interface Flight {
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** 1 = van links naar rechts, -1 = andersom. */
  dir: 1 | -1;
  ms: number;
}

/** Een vlucht dwars over het scherm, in de bovenste helft, van buiten beeld naar buiten beeld. */
export function flightPath(view: { w: number; h: number }, length: number, speed: number, rng: Rng): Flight {
  const dir = rng() < 0.5 ? 1 : -1;
  const y0 = view.h * (0.1 + rng() * 0.38);
  const y1 = Math.max(view.h * 0.06, y0 + (rng() - 0.5) * view.h * 0.3);
  const left = -length - 40;
  const right = view.w + 40;
  const from = { x: Math.round(dir === 1 ? left : right), y: Math.round(y0) };
  const to = { x: Math.round(dir === 1 ? right : left), y: Math.round(y1) };
  const ms = Math.round((Math.hypot(to.x - from.x, to.y - from.y) / speed) * 1000);
  return { from, to, dir, ms };
}

/** Wat er op het spandoek achter het vliegtuigje staat. */
export const BANNERS = [
  'Wie heeft er hout?',
  'Schaap gezocht!',
  'Pas op voor de rover!',
  'Groeten van het vasteland',
  'Gooi eens een 8!',
  'Steen te koop',
  'Fijne spelavond!',
  'Bouwen, bouwen, bouwen!',
  'Graan aan boord?',
];

/** Een tekst voor het spandoek; soms een aanmoediging voor een van de spelers ("Hup Erik!"). */
export function bannerText(names: string[], rng: Rng): string {
  const players = names.map((n) => n.trim()).filter((n) => n.length > 0 && n.length <= 16);
  if (players.length > 0 && rng() < 0.35) return `Hup ${players[Math.floor(rng() * players.length)]}!`;
  return BANNERS[Math.floor(rng() * BANNERS.length)]!;
}

/** Een bericht van een speler op het spandoek (zie `Banner` in het protocol). */
export interface SkyMessage {
  id: string;
  from: string;
  text: string;
  /** Unix-tijd (ms): tot dan vliegt het rond. */
  until: number;
}

/**
 * Zolang er een bericht rondvliegt, komt het vliegtuigje ermee terug na drie andere taferelen: met de rust
 * ertussen zo'n twee à drie minuten. Een nieuw bericht vliegt meteen (en na het openen van Eiland als eerste).
 */
export const MESSAGE_EVERY = 4;

/**
 * Welk bericht er nu moet vliegen, of `null` voor een gewoon tafereel. Eerst wat op dit scherm nog niet
 * gevlogen heeft (het oudste eerst); daarna, als het weer tijd is, het bericht dat hier het langst niet
 * vloog. `flown`: per bericht wanneer het hier voor het laatst vloog; `since`: hoeveel taferelen er sinds
 * het laatste bericht waren (`Infinity`: het vliegtuigje komt toch al, neem een bericht mee als dat er is).
 */
export function pickMessage(messages: SkyMessage[], flown: ReadonlyMap<string, number>, since: number, now: number): SkyMessage | null {
  const active = messages.filter((m) => m.until > now && m.text.length > 0);
  if (active.length === 0) return null;
  const fresh = active.find((m) => !flown.has(m.id));
  if (fresh) return fresh;
  if (since < MESSAGE_EVERY - 1) return null;
  return active.reduce((a, b) => (flown.get(b.id)! < flown.get(a.id)! ? b : a));
}

/** Of er een bericht is dat op dit scherm nog niet gevlogen heeft (dan niet de hele rust afwachten). */
export function hasFreshMessage(messages: SkyMessage[], flown: ReadonlyMap<string, number>, now: number): boolean {
  return messages.some((m) => m.until > now && !flown.has(m.id));
}

/** Wat de schipbreukeling op het vlot roept. */
export const RAFT_CALLS = ['Hoi!', 'Help!', 'Land in zicht!', 'Iemand hout?', 'Mag ik meedoen?'];

/** `?zee=haai` in de adresbalk: dat tafereel meteen en steeds opnieuw (om te bekijken en te testen). */
export function forcedScene(search: string): SceneKind | null {
  const value = new URLSearchParams(search).get('zee');
  return SCENE_KINDS.includes(value as SceneKind) ? (value as SceneKind) : null;
}

const KEY = 'eiland.seaLife';

/** Aan of uit, per apparaat bewaard. Standaard aan. */
export function loadSeaLife(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveSeaLife(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // alleen een gemak
  }
}

let current: boolean | null = null;
const listeners = new Set<() => void>();
const get = () => (current ??= loadSeaLife());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Zet het leven op zee aan of uit (bewaard op dit apparaat); de zee volgt meteen. */
export function setSeaLife(on: boolean) {
  current = on;
  saveSeaLife(on);
  listeners.forEach((l) => l());
}

export function useSeaLife(): { on: boolean; setOn: (on: boolean) => void } {
  const on = useSyncExternalStore(subscribe, get, () => true);
  return { on, setOn: setSeaLife };
}
