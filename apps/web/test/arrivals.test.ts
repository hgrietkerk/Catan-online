import { createGame, viewFor, type GameEvent } from '@catan-online/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARRIVAL_SLACK_MS, CardArrivals, cardLandings, incomingFor, withIncoming } from '../src/game/arrivals';
import type { FxCue } from '../src/game/fxCues';
import { FX_TIMING as T } from '../src/game/fxTiming';
import { EVENTS_WAIT_MS, OnlineClient, type OnlineSnapshot } from '../src/online/client';

type Produce = Extract<FxCue, { kind: 'produce' }>;
const cue: Produce = {
  kind: 'produce',
  hexes: [{ hex: 3, resource: 'wood' }],
  cards: [
    { hex: 3, resource: 'wood', player: 0 },
    { hex: 3, resource: 'wood', player: 1 },
    { hex: 5, resource: 'grain', player: 0 },
  ],
};

describe('oogstkaarten onderweg: wanneer landen ze', () => {
  it('in dezelfde volgorde als de vliegende kaarten, op het moment dat ze in je hand aankomen', () => {
    const landings = cardLandings(cue);
    expect(landings.map((l) => [l.player, l.resource])).toEqual([
      [0, 'wood'],
      [1, 'wood'],
      [0, 'grain'],
    ]);
    const first = Math.round((T.produceDelay + T.cardStart + T.cardFlight) * 1000);
    expect(landings.map((l) => l.inMs)).toEqual([first, first + T.cardGap * 1000, first + 2 * T.cardGap * 1000]);
  });

  it('wacht de oogst op een bouwfilmpje, dan landen ze zo veel later', () => {
    const now = cardLandings(cue);
    const later = cardLandings(cue, 1.5);
    later.forEach((l, i) => expect(l.inMs).toBe(now[i]!.inMs + 1500));
  });
});

describe('oogstkaarten onderweg: de stand zoals je hem ziet', () => {
  const state = createGame({ playerCount: 3, seed: 'onderweg' });
  state.players[0]!.hand = { wood: 3, brick: 0, wool: 0, grain: 1, ore: 0 };
  state.players[1]!.hand = { wood: 1, brick: 1, wool: 0, grain: 0, ore: 0 };
  const view = viewFor(state, 0);
  const list = [
    { id: 1, player: 0, resource: 'wood' as const, until: 9 },
    { id: 2, player: 1, resource: 'wood' as const, until: 9 },
    { id: 3, player: 0, resource: 'grain' as const, until: 9 },
  ];

  it('je hand en de tellers bij de stoelen tellen de kaarten die nog vliegen nog niet mee', () => {
    const shown = withIncoming(view, list);
    expect(shown.me!.hand).toEqual({ wood: 2, brick: 0, wool: 0, grain: 0, ore: 0 });
    expect(shown.players[0]!.resourceCount).toBe(2);
    expect(shown.players[1]!.resourceCount).toBe(1);
    expect(shown.players[2]!.resourceCount).toBe(view.players[2]!.resourceCount);
    // De echte stand blijft zoals hij was.
    expect(view.me!.hand.wood).toBe(3);
  });

  it('niets onderweg: dezelfde stand; nooit onder nul (al uitgegeven voor hij landde)', () => {
    expect(withIncoming(view, [])).toBe(view);
    const spent = withIncoming(view, [...list, { id: 4, player: 0, resource: 'ore', until: 9 }]);
    expect(spent.me!.hand.ore).toBe(0);
  });

  it('per grondstof hoeveel er nog naar een speler vliegen', () => {
    expect(incomingFor(list, 0)).toEqual({ wood: 1, grain: 1 });
    expect(incomingFor(list, 2)).toEqual({});
  });
});

describe('oogstkaarten onderweg: de wachtrij', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('een kaart telt mee zodra hij landt', () => {
    const q = new CardArrivals(() => Date.now());
    const changes: number[] = [];
    q.subscribe(() => changes.push(q.current().length));
    const ids = q.hold(cardLandings(cue));
    expect(q.current()).toHaveLength(3);
    q.land(ids[1]!);
    expect(q.current().map((a) => a.id)).toEqual([ids[0], ids[2]]);
    q.land(ids[1]!);
    q.land(ids[0]!);
    q.land(ids[2]!);
    expect(q.current()).toEqual([]);
    expect(changes).toEqual([3, 2, 1, 0]);
  });

  it('vangnet: landt een kaart niet (tekenlus gestopt), dan komt hij kort na de geplande tijd alsnog', () => {
    const q = new CardArrivals(() => Date.now());
    const [first] = cardLandings(cue);
    q.hold(cardLandings(cue));
    vi.advanceTimersByTime(first!.inMs + ARRIVAL_SLACK_MS - 10);
    expect(q.current()).toHaveLength(3);
    vi.advanceTimersByTime(20);
    expect(q.current()).toHaveLength(2);
    vi.advanceTimersByTime(1000);
    expect(q.current()).toEqual([]);
  });

  it('alles meteen bij; niets klaarzetten is geen verandering', () => {
    const q = new CardArrivals(() => Date.now());
    const listener = vi.fn();
    q.subscribe(listener);
    expect(q.hold([])).toEqual([]);
    q.clear();
    expect(listener).not.toHaveBeenCalled();
    q.hold(cardLandings(cue));
    q.clear();
    expect(q.current()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

/** Een nep-WebSocket: wat de server stuurt, sturen we zelf. */
class FakeSocket {
  static last: FakeSocket | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  readyState = 1;
  sent: string[] = [];
  constructor() {
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
  receive(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

describe('online: nieuwe gebeurtenissen komen samen met de nieuwe stand', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', Object.assign(FakeSocket, { OPEN: 1 }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const view = viewFor(createGame({ playerCount: 3, seed: 'samen' }), 0);
  const rolled: GameEvent = { type: 'diceRolled', player: 0, dice: [3, 4] };
  const none = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
  const produced: GameEvent = { type: 'resourcesProduced', roll: 8, gains: [{ ...none, wood: 1 }, none, none] };

  function client() {
    const snaps: OnlineSnapshot[] = [];
    const c = new OnlineClient({ kind: 'resume', code: 'ABCD', token: 't' }, (s) => snaps.push(s), 'ws://test');
    const ws = FakeSocket.last!;
    return { c, ws, snaps };
  }

  it('events en daarna game: één verandering, met beide', () => {
    const { ws, snaps } = client();
    ws.receive({ type: 'events', events: [rolled], replay: true });
    const before = snaps.length;
    ws.receive({ type: 'events', events: [produced] });
    expect(snaps.length).toBe(before);
    ws.receive({ type: 'game', view, legal: [], timer: null });
    expect(snaps.length).toBe(before + 1);
    const last = snaps.at(-1)!;
    expect(last.events).toEqual([rolled, produced]);
    expect(last.view).toEqual(view);
  });

  it('komt er geen stand, dan komen de gebeurtenissen na even toch door', () => {
    const { ws, snaps } = client();
    ws.receive({ type: 'events', events: [rolled] });
    expect(snaps.at(-1)?.events ?? []).toEqual([]);
    vi.advanceTimersByTime(EVENTS_WAIT_MS + 1);
    expect(snaps.at(-1)!.events).toEqual([rolled]);
  });

  it('een replay (hervatten) vervangt alles meteen, ook wat nog wachtte', () => {
    const { ws, snaps } = client();
    ws.receive({ type: 'events', events: [produced] });
    ws.receive({ type: 'events', events: [rolled], replay: true });
    expect(snaps.at(-1)!.events).toEqual([rolled]);
    vi.advanceTimersByTime(EVENTS_WAIT_MS + 1);
    ws.receive({ type: 'game', view, legal: [], timer: null });
    expect(snaps.at(-1)!.events).toEqual([rolled]);
  });
});
