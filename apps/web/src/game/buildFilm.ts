/**
 * Het bouwfilmpje: bouwt iemand een dorp of stad (niet in de opbouwronde), dan zoomt het bord in op die
 * plek, het huis bouwt zich stap voor stap op in de kleur van de speler, en het bord zoomt weer uit.
 *
 * Hier staat het draaiboek (puur, te testen) en de regisseur: die beslist per reeks nieuwe gebeurtenissen
 * één keer of er een filmpje start, en hoe lang de andere effecten moeten wachten. De effectenlaag, de
 * geluiden en het filmpje zelf vragen het allemaal aan dezelfde regisseur, zodat ze het eens zijn.
 */
import type { GameEvent, GameState, PlayerId, VertexId } from '@catan-online/engine';
import { BUILD_FILM_MS } from '@catan-online/protocol';
import { fxCues, shouldPlay, type FxBoard, type FxCue } from './fxCues';
import type { SfxName } from './sfx';

export type FilmPiece = 'settlement' | 'city';

export interface FilmShot {
  /** Uniek per filmpje: het aantal gebeurtenissen tot en met de bouw. */
  id: number;
  piece: FilmPiece;
  vertex: VertexId;
  player: PlayerId;
}

/** Tijden in seconden. */
export const FILM = {
  /** Inzoomen op de plek. */
  zoomIn: 0.7,
  /** De bouw begint al zo veel vóór het inzoomen klaar is. */
  lead: 0.1,
  /** Zo lang duurt het bouwen. */
  build: { settlement: 1.6, city: 1.8 } satisfies Record<FilmPiece, number>,
  /** Daarna nog even kijken. */
  hold: 0.3,
  /** Weer uitzoomen. */
  zoomOut: 0.65,
  /** Dit deel van het uitzoomen gaat het getekende huis over in het echte stuk. */
  blend: 0.45,
  /** Overslaan, of het spel gaat verder: zo snel terug. */
  cut: 0.35,
  /** Bij *verminderde beweging*: alleen het huis, zonder zoom, zo lang. */
  still: 2.2,
} as const;

/** Waar het huis staat als het bord is ingezoomd (deel van de hoogte van het bordgebied): iets onder het midden, het huis steekt omhoog. */
export const FILM_FOOT = 0.68;

export interface FilmTimes {
  /** Het bouwen begint. */
  build: number;
  /** Uitzoomen begint. */
  out: number;
  /** Het echte stuk wordt weer zichtbaar (het getekende huis vervaagt). */
  reveal: number;
  /** Klaar: het bord is weer zoals het was. */
  end: number;
}

export function filmTimes(piece: FilmPiece): FilmTimes {
  const build = FILM.zoomIn - FILM.lead;
  const out = build + FILM.build[piece] + FILM.hold;
  const end = out + FILM.zoomOut;
  return { build, out, reveal: round(end - FILM.zoomOut * FILM.blend), end: round(end) };
}

/** De onderdelen van de tekening, elk met het moment waarop het in beeld komt. */
export type SettlementPart =
  | 'ground'
  | 'stake0'
  | 'stake1'
  | 'stake2'
  | 'stake3'
  | 'base'
  | 'frame'
  | 'rafters'
  | 'tool'
  | 'front'
  | 'side'
  | 'roof'
  | 'door'
  | 'toolAway';
export type CityPart =
  | 'scaffold'
  | 'tool'
  | 'dust'
  | 'swap'
  | 'row0'
  | 'row1'
  | 'row2'
  | 'row3'
  | 'top'
  | 'flag'
  | 'window'
  | 'toolAway'
  | 'unscaffold';

export interface FilmCue {
  at: number;
  sound: SfxName;
  vol: number;
}

export interface FilmScript<P extends string> {
  times: FilmTimes;
  /** Wanneer elk onderdeel in beeld komt (seconden na het begin). */
  parts: Record<P, number>;
  /** Wat er klinkt (seconden na het begin): de klap en het vuurwerk komen daarna, met het echte stuk. */
  sounds: FilmCue[];
}

/**
 * Een dorp: grond, piketpaaltjes, fundering, het houten geraamte, muren, het dak en de deur. Een hamer
 * tikt mee terwijl het geraamte en de muren omhoog gaan.
 */
export function settlementScript(): FilmScript<SettlementPart> {
  const times = filmTimes('settlement');
  const b = times.build;
  const at = (d: number) => round(b + d);
  const parts: Record<SettlementPart, number> = {
    ground: at(0),
    stake0: at(0.06),
    stake1: at(0.13),
    stake2: at(0.2),
    stake3: at(0.27),
    base: at(0.32),
    frame: at(0.45),
    rafters: at(0.6),
    tool: at(0.48),
    front: at(0.72),
    side: at(0.84),
    roof: at(1.18),
    door: at(1.42),
    toolAway: at(1.24),
  };
  const sounds: FilmCue[] = [
    ...[0.06, 0.13, 0.2, 0.27].map((d, i) => ({ at: at(d), sound: 'pick' as const, vol: i === 0 ? 0.36 : 0.3 })),
    { at: at(0.42), sound: 'thud', vol: 0.45 },
    ...[0.56, 0.69, 0.82, 0.95, 1.08].map((d, i) => ({ at: at(d), sound: 'hammer' as const, vol: round(0.72 - i * 0.04) })),
    { at: at(1.36), sound: 'thud', vol: 0.6 },
  ];
  return { times, parts, sounds };
}

/**
 * Een stad: steigers om het dorp, een stofwolk (het dorp wordt het lage deel van de stad), dan stapelen
 * de stenen van de toren zich laag voor laag op, komt de bovenkant erop, gaat het licht aan en waait er
 * een vlaggetje. Een zaag en een hamer werken mee.
 */
export function cityScript(): FilmScript<CityPart> {
  const times = filmTimes('city');
  const b = times.build;
  const at = (d: number) => round(b + d);
  const parts: Record<CityPart, number> = {
    scaffold: at(0),
    tool: at(0.5),
    dust: at(0.36),
    swap: at(0.44),
    row0: at(0.55),
    row1: at(0.7),
    row2: at(0.85),
    row3: at(1.0),
    top: at(1.2),
    flag: at(1.5),
    window: at(1.45),
    toolAway: at(1.25),
    unscaffold: at(1.55),
  };
  const sounds: FilmCue[] = [
    { at: at(0.04), sound: 'saw', vol: 0.6 },
    { at: at(0.4), sound: 'thud', vol: 0.4 },
    { at: at(0.6), sound: 'stones', vol: 0.6 },
    ...[0.74, 0.89, 1.04].map((d, i) => ({ at: at(d), sound: 'hammer' as const, vol: round(0.68 - i * 0.05) })),
    { at: at(0.95), sound: 'stones', vol: 0.45 },
    { at: at(1.36), sound: 'thudHeavy', vol: 0.7 },
  ];
  return { times, parts, sounds };
}

export function filmScript(piece: FilmPiece): FilmScript<string> {
  return piece === 'city' ? cityScript() : settlementScript();
}

/** Het filmpje voor nieuwe effecten: het eerste dorp of de eerste stad, niet in de opbouwronde (daar komen er meteen acht). */
export function pickShot(id: number, cues: FxCue[], phase: GameState['phase']): FilmShot | null {
  if (phase === 'setupSettlement' || phase === 'setupRoad') return null;
  const build = cues.find((c) => c.kind === 'build');
  return build ? { id, piece: build.piece, vertex: build.vertex, player: build.player } : null;
}

/** Wat er bij een reeks nieuwe gebeurtenissen gebeurt. */
export interface FilmPlan {
  /** Het filmpje dat nu begint (of niets). */
  shot: FilmShot | null;
  /** Er wordt ingezoomd: de bouw zelf (klap, "+1 punt", vuurwerk) komt pas aan het eind, met het echte stuk. */
  zoom: boolean;
  /** Zo lang (s) wachten de andere effecten van deze reeks: tot het bord weer is uitgezoomd. */
  delay: number;
}

export const NO_FILM: FilmPlan = { shot: null, zoom: false, delay: 0 };

/** De effecten van een reeks, met de gefilmde bouw gemarkeerd (die klinkt en knalt dan zonder bouwvakkers). */
export function filmedCues(cues: FxCue[], plan: FilmPlan): FxCue[] {
  if (!plan.shot || !plan.zoom) return cues;
  const { vertex } = plan.shot;
  let done = false;
  return cues.map((c) => {
    if (done || c.kind !== 'build' || c.vertex !== vertex) return c;
    done = true;
    return { ...c, filmed: true };
  });
}

/** Het filmpje dat nu loopt. Tijden in milliseconden (klok van de regisseur). */
export interface FilmNow {
  shot: FilmShot;
  /** Zonder zoom (verminderde beweging): alleen het huis. */
  still: boolean;
  start: number;
  end: number;
  /** Afgebroken (overslaan, of het spel ging verder): vanaf dan snel terug. */
  cutAt: number | null;
  /** Het echte stuk is weer te zien. */
  revealed: boolean;
}

type FilmBoard = FxBoard & { phase: GameState['phase'] };

/**
 * De regisseur. Elke gebruiker (effectenlaag, geluid, het filmpje) vraagt bij nieuwe gebeurtenissen
 * `plan(...)`; de eerste beslist, de rest krijgt hetzelfde antwoord (per aantal gebeurtenissen).
 *
 * - Loopt er geen filmpje en is er een dorp of stad gebouwd: het filmpje begint, de andere effecten
 *   wachten tot het eind.
 * - Loopt er al een en komt er iets nieuws op het bord: niet opstapelen; het lopende filmpje zoomt snel
 *   uit en de nieuwe effecten komen daarna.
 */
export class FilmDirector {
  /** Bouwfilmpjes aan (menu). */
  enabled = true;
  /** Even niet (bijv. scherm afgedekt bij doorgeven). */
  paused = false;
  /** Verminderde beweging: geen zoom, alleen het huis. */
  still = false;

  private film: FilmNow | null = null;
  private readonly plans = new Map<number, FilmPlan>();
  private lastKey = -1;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly clock: () => number = () => performance.now(),
    private readonly visible: () => boolean = () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  ) {}

  plan(events: GameEvent[], before: number, board: FilmBoard): FilmPlan {
    const key = events.length;
    if (key < this.lastKey) this.plans.clear();
    this.lastKey = key;
    const cached = this.plans.get(key);
    if (cached) return cached;
    const plan = this.decide(events, before, board);
    this.plans.set(key, plan);
    if (this.plans.size > 24) this.plans.delete(this.plans.keys().next().value!);
    return plan;
  }

  private decide(events: GameEvent[], before: number, board: FilmBoard): FilmPlan {
    if (!shouldPlay(before, events.length) || !this.visible()) return NO_FILM;
    const now = this.clock();
    const cues = fxCues(events.slice(before), board);
    const running = this.film && now < this.film.end ? this.film : null;
    if (running) {
      if (cues.length === 0 || running.still) return NO_FILM;
      this.cut(now);
      return { shot: null, zoom: false, delay: Math.max(0, (this.film!.end - now) / 1000) };
    }
    if (!this.enabled || this.paused) return NO_FILM;
    const shot = pickShot(events.length, cues, board.phase);
    if (!shot) return NO_FILM;
    const still = this.still;
    const length = still ? FILM.still : filmTimes(shot.piece).end;
    this.film = { shot, still, start: now, end: now + length * 1000, cutAt: null, revealed: still };
    this.emit();
    // Zonder zoom staat het bord stil: de effecten hoeven niet te wachten.
    return still ? { shot, zoom: false, delay: 0 } : { shot, zoom: true, delay: length };
  }

  /** Tik op het filmpje: snel terug. */
  skip() {
    this.cut(this.clock());
  }

  private cut(now: number) {
    const f = this.film;
    if (!f || f.cutAt !== null || now >= f.end) return;
    const end = Math.min(f.end, now + FILM.cut * 1000);
    this.film = { ...f, cutAt: now, end, revealed: true };
    this.emit();
  }

  /** Het echte stuk mag weer te zien zijn. */
  reveal(id: number) {
    if (!this.film || this.film.shot.id !== id || this.film.revealed) return;
    this.film = { ...this.film, revealed: true };
    this.emit();
  }

  /** Het filmpje is klaar. */
  finish(id: number) {
    if (!this.film || this.film.shot.id !== id) return;
    this.film = null;
    this.emit();
  }

  current = (): FilmNow | null => this.film;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit() {
    for (const l of this.listeners) l();
  }
}

/** Zo lang wachten bots na een dorp of stad; het filmpje moet daarbinnen klaar zijn. */
export const FILM_BUDGET_MS = BUILD_FILM_MS;

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
