/**
 * Kaarten die nog onderweg zijn: na een worp vliegen de nieuwe kaarten in een boog van de tegel naar
 * je hand (of naar de stoel van een ander). De teller gaat pas omhoog als de kaart daar landt.
 *
 * De effectenlaag zet de kaarten hier klaar zodra de worp binnenkomt (`hold`) en meldt elke landing
 * (`land`). Gaat er iets mis (het tabblad slaapt, de tekenlus stopt), dan komt elke kaart uiterlijk
 * `ARRIVAL_SLACK_MS` na de geplande landing alsnog bij.
 */
import { RESOURCES, type PlayerId, type PlayerView, type Resource } from '@catan-online/engine';
import type { FxCue } from './fxCues';
import { FX_TIMING as T } from './fxTiming';

export interface Arrival {
  id: number;
  player: PlayerId;
  resource: Resource;
  /** Uiterlijk dan is hij er (ms, klok van de wachtrij). */
  until: number;
}

export interface Landing {
  player: PlayerId;
  resource: Resource;
  /** Zo lang na nu (ms) landt de kaart. */
  inMs: number;
}

/** Zo veel later dan gepland komt een kaart in elk geval bij (als de tekenlus haperde). */
export const ARRIVAL_SLACK_MS = 1500;

type ProduceCue = Extract<FxCue, { kind: 'produce' }>;

/**
 * Wanneer elke vliegende kaart van een oogst landt, in dezelfde volgorde als `cue.cards`. `delay` (s):
 * zo lang wacht de oogst nog (tot een bouwfilmpje klaar is).
 */
export function cardLandings(cue: ProduceCue, delay = 0): Landing[] {
  return cue.cards.map((c, i) => ({
    player: c.player,
    resource: c.resource,
    inMs: Math.round((delay + T.produceDelay + T.cardStart + i * T.cardGap + T.cardFlight) * 1000),
  }));
}

/** Hoeveel kaarten er per grondstof nog onderweg zijn naar `player`. */
export function incomingFor(list: readonly Arrival[], player: PlayerId): Partial<Record<Resource, number>> {
  const out: Partial<Record<Resource, number>> = {};
  for (const a of list) if (a.player === player) out[a.resource] = (out[a.resource] ?? 0) + 1;
  return out;
}

/**
 * De stand zoals je hem ziet: zonder de kaarten die nog onderweg zijn (in je hand en in de tellers bij
 * de stoelen). Nooit onder nul: wie een kaart al uitgeeft voordat hij geland is, ziet gewoon de echte stand.
 */
export function withIncoming(view: PlayerView, list: readonly Arrival[]): PlayerView {
  if (list.length === 0) return view;
  const players = view.players.map((p) => {
    const n = list.filter((a) => a.player === p.id).length;
    return n === 0 ? p : { ...p, resourceCount: Math.max(0, p.resourceCount - n) };
  });
  let me = view.me;
  if (me && view.viewer !== null) {
    const coming = incomingFor(list, view.viewer);
    if (Object.keys(coming).length > 0) {
      const hand = { ...me.hand };
      for (const r of RESOURCES) hand[r] = Math.max(0, hand[r] - (coming[r] ?? 0));
      me = { ...me, hand };
    }
  }
  return { ...view, players, me };
}

/** De wachtrij van kaarten die onderweg zijn (één per spelscherm). */
export class CardArrivals {
  private list: readonly Arrival[] = [];
  private next = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly clock: () => number = () => performance.now()) {}

  /** Deze kaarten zijn vertrokken (of vertrekken zo); geeft per kaart een nummer voor `land`. */
  hold(landings: Landing[]): number[] {
    if (landings.length === 0) return [];
    const now = this.clock();
    const added = landings.map((l) => ({
      id: this.next++,
      player: l.player,
      resource: l.resource,
      until: now + l.inMs + ARRIVAL_SLACK_MS,
    }));
    this.set([...this.list, ...added]);
    return added.map((a) => a.id);
  }

  /** Deze kaart is geland. */
  land(id: number) {
    if (this.list.some((a) => a.id === id)) this.set(this.list.filter((a) => a.id !== id));
  }

  /** Alles meteen bij (bijv. als de effecten niet kunnen spelen). */
  clear() {
    if (this.list.length > 0) this.set([]);
  }

  current = (): readonly Arrival[] => this.list;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(list: readonly Arrival[]) {
    this.list = list;
    this.schedule();
    for (const l of this.listeners) l();
  }

  /** Vangnet: wie te laat is, komt alsnog bij. */
  private schedule() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.list.length === 0) return;
    const first = Math.min(...this.list.map((a) => a.until));
    this.timer = setTimeout(
      () => {
        this.timer = null;
        const now = this.clock();
        const left = this.list.filter((a) => a.until > now);
        if (left.length !== this.list.length) this.set(left);
        else this.schedule();
      },
      Math.max(0, first - this.clock()),
    );
  }
}
