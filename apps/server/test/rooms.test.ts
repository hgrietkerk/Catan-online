import { chooseRandomAction, createRandom, mustDiscard, type GameState } from '@catan-online/engine';
import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { RoomManager, type Connection } from '../src/rooms.js';

type Msg<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

let nextId = 1;
class FakeConn implements Connection {
  readonly id = nextId++;
  messages: ServerMessage[] = [];
  closed = false;
  send(m: ServerMessage) {
    this.messages.push(JSON.parse(JSON.stringify(m))); // zoals over de lijn
  }
  close() {
    this.closed = true;
  }
  all<T extends ServerMessage['type']>(type: T): Msg<T>[] {
    return this.messages.filter((m): m is Msg<T> => m.type === type);
  }
  last<T extends ServerMessage['type']>(type: T): Msg<T> | undefined {
    return this.all(type).at(-1);
  }
  clear() {
    this.messages = [];
  }
}

function setup(players = 3, options = {}) {
  const manager = new RoomManager(options);
  const conns = Array.from({ length: players }, () => new FakeConn());
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna' });
  const code = conns[0]!.last('welcome')!.code;
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: ['Bram', 'Cem', 'Dewi', 'Eva', 'Fenna'][i]! }));
  return { manager, conns, send, code, room: () => manager.rooms.get(code)! };
}

describe('lobby', () => {
  it('maakt een kamer met code en sessietoken; de maker is host', () => {
    const { conns, code } = setup(1);
    const welcome = conns[0]!.last('welcome')!;
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect(welcome.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const room = conns[0]!.last('room')!.room;
    expect(room).toMatchObject({ code, status: 'lobby', you: 0, spectators: 0 });
    expect(room.players).toEqual([{ id: 0, name: 'Anna', connected: true, isHost: true, bot: false, autopilot: false, rematch: false, key: expect.any(String), call: null, pin: false }]);
  });

  it('meedoen: iedereen ziet de spelerslijst en zijn eigen plek', () => {
    const { conns } = setup(3);
    expect(conns[2]!.last('room')!.room.you).toBe(2);
    expect(conns[0]!.last('room')!.room.players.map((p) => p.name)).toEqual(['Anna', 'Bram', 'Cem']);
  });

  it('dubbele namen krijgen een nummer', () => {
    const { send, code, conns } = setup(1);
    const c = new FakeConn();
    send(c, { type: 'join', code, name: 'anna' });
    expect(conns[0]!.last('room')!.room.players.map((p) => p.name)).toEqual(['Anna', 'anna 2']);
  });

  it('onbekende kamer en volle kamer (6 plekken)', () => {
    const { send, code } = setup(6);
    const c = new FakeConn();
    send(c, { type: 'join', code: 'ZZZZZ', name: 'X' });
    expect(c.last('error')!.code).toBe('ROOM_NOT_FOUND');
    send(c, { type: 'join', code, name: 'X' });
    expect(c.last('error')!.code).toBe('ROOM_FULL');
  });

  it('host vertrekt: de volgende wordt host; laatste vertrekt: kamer weg', () => {
    const { manager, conns, send, code } = setup(2);
    send(conns[0]!, { type: 'leave' });
    const room = conns[1]!.last('room')!.room;
    expect(room.players).toEqual([{ id: 0, name: 'Bram', connected: true, isHost: true, bot: false, autopilot: false, rematch: false, key: expect.any(String), call: null, pin: false }]);
    expect(room.you).toBe(0);
    send(conns[1]!, { type: 'leave' });
    expect(manager.rooms.has(code)).toBe(false);
  });

  it('alleen de host start, met minstens 2 spelers', () => {
    const one = setup(1);
    one.send(one.conns[0]!, { type: 'start' });
    expect(one.conns[0]!.last('error')!.code).toBe('NOT_ENOUGH_PLAYERS');

    const { conns, send } = setup(3);
    send(conns[1]!, { type: 'start' });
    expect(conns[1]!.last('error')!.code).toBe('NOT_HOST');
  });
});

describe('spel', () => {
  function started(players = 3) {
    const s = setup(players);
    s.send(s.conns[0]!, { type: 'start' });
    return s;
  }

  it('na de start krijgt iedereen zijn eigen gefilterde weergave', () => {
    const { conns } = started(3);
    const ids = conns.map((c) => c.last('room')!.room.you);
    expect([...ids].sort()).toEqual([0, 1, 2]); // beurtvolgorde is geschud
    for (const c of conns) {
      const { view, legal } = c.last('game')!;
      const you = c.last('room')!.room.you;
      expect(c.last('room')!.room.status).toBe('playing');
      expect(view.viewer).toBe(you);
      expect(view.me!.id).toBe(you);
      expect(JSON.stringify(view)).not.toContain('"rng"');
      expect(JSON.stringify(view)).not.toContain('"devDeck"');
      // Alleen wie aan de beurt is heeft acties.
      expect(legal.length > 0).toBe(view.currentPlayer === you);
    }
  });

  it('acties: fout van de verkeerde speler, en updates naar iedereen', () => {
    const { conns, send, room } = started(3);
    const byId = (id: number) => conns.find((c) => c.last('room')!.room.you === id)!;
    const current = byId(room().game!.currentPlayer);
    const other = byId((room().game!.currentPlayer + 1) % 3);
    const vertex = (current.last('game')!.legal[0] as { vertex: number }).vertex;

    send(other, { type: 'action', seq: 7, action: { type: 'placeSettlement', vertex } });
    expect(other.last('rejected')).toEqual({
      type: 'rejected',
      seq: 7,
      error: { code: 'NOT_YOUR_TURN', message: 'Je bent niet aan de beurt.' },
    });

    conns.forEach((c) => c.clear());
    send(current, { type: 'action', seq: 1, action: { type: 'placeSettlement', vertex } });
    for (const c of conns) {
      expect(c.last('events')!.events).toEqual([{ type: 'settlementPlaced', player: room().game!.currentPlayer, vertex }]);
      expect(c.last('game')!.view.vertices[vertex]).not.toBeNull();
    }
  });

  it('rare invoer laat de server niet crashen', () => {
    const { conns, send, room } = started(3);
    const current = conns.find((c) => c.last('room')!.room.you === room().game!.currentPlayer)!;
    const weird = [
      { type: 'discard', resources: null },
      { type: 'offerTrade', give: 5, receive: 'x', to: 'iedereen' },
      { type: 'playYearOfPlenty', resources: 'ore' },
      { type: 'placeRoad', edge: -1 },
      { type: 'placeSettlement', vertex: 1e9 },
      { type: 'respondTrade', offerId: {}, accept: 'ja' },
      { type: '__proto__' },
      { type: 'constructor' },
    ];
    weird.forEach((action, seq) => send(current, { type: 'action', seq, action: action as never }));
    expect(current.all('rejected')).toHaveLength(weird.length);
  });

  it('toeschouwers zien het spel zonder handen en kunnen niet meespelen', () => {
    const { send, code } = started(3);
    const spectator = new FakeConn();
    send(spectator, { type: 'join', code, name: 'Kijker' });
    expect(spectator.last('welcome')!.token).toBeNull();
    expect(spectator.last('room')!.room).toMatchObject({ you: null, spectators: 1 });
    const { view, legal } = spectator.last('game')!;
    expect(view.me).toBeNull();
    expect(legal).toEqual([]);
    send(spectator, { type: 'action', seq: 1, action: { type: 'rollDice' } });
    expect(spectator.last('error')!.code).toBe('SPECTATOR');
  });

  it('opnieuw verbinden met het token: geschiedenis, status en chat komen terug', () => {
    const { manager, conns, send, code, room } = started(3);
    const a = conns[0]!;
    const token = a.last('welcome')!.token!;
    const you = a.last('room')!.room.you!;
    send(a, { type: 'chat', text: 'hallo' });

    // Een actie zodat er geschiedenis is.
    const current = conns.find((c) => c.last('room')!.room.you === room().game!.currentPlayer)!;
    send(current, { type: 'action', seq: 1, action: current.last('game')!.legal[0]! });

    manager.disconnect(a);
    expect(conns[1]!.last('room')!.room.players.find((p) => p.id === you)!.connected).toBe(false);

    const fresh = new FakeConn();
    send(fresh, { type: 'resume', code, token });
    expect(fresh.last('welcome')).toMatchObject({ code, token });
    expect(fresh.last('room')!.room.you).toBe(you);
    expect(fresh.all('events')[0]).toMatchObject({ replay: true });
    expect(fresh.all('events')[0]!.events.length).toBeGreaterThan(0);
    expect(fresh.last('game')!.view.me!.id).toBe(you);
    expect(fresh.all('chat')[0]).toMatchObject({ replay: true, messages: [{ from: 'Anna', text: 'hallo' }] });
    expect(conns[1]!.last('room')!.room.players.find((p) => p.id === you)!.connected).toBe(true);
  });

  it('hervatten in een tweede venster sluit het eerste', () => {
    const { conns, send, code } = setup(2);
    const token = conns[0]!.last('welcome')!.token!;
    const second = new FakeConn();
    send(second, { type: 'resume', code, token });
    expect(conns[0]!.last('error')!.code).toBe('SESSION_REPLACED');
    expect(conns[0]!.closed).toBe(true);
    // Nogmaals hervatten op dezelfde verbinding mag de plek niet kosten.
    send(second, { type: 'resume', code, token });
    expect(second.last('room')!.room.players).toHaveLength(2);
  });

  it('ongeldig token', () => {
    const { send, code } = setup(1);
    const c = new FakeConn();
    send(c, { type: 'resume', code, token: 'x'.repeat(32) });
    expect(c.last('error')!.code).toBe('INVALID_SESSION');
  });

  it('chat uit de lobby volgt de nieuwe beurtvolgorde na de start', () => {
    const { conns, send } = setup(4);
    send(conns[1]!, { type: 'chat', text: 'hoi' }); // Bram, lobby-id 1
    send(conns[0]!, { type: 'start' });
    const bramId = conns[1]!.last('room')!.room.you;
    for (const c of conns) expect(c.last('chat')).toMatchObject({ replay: true, messages: [{ from: 'Bram', player: bramId }] });
  });

  it('chat gaat naar iedereen in de kamer', () => {
    const { conns, send } = setup(3);
    send(conns[1]!, { type: 'chat', text: 'wie begint?' });
    for (const c of conns) expect(c.last('chat')!.messages).toEqual([expect.objectContaining({ from: 'Bram', player: 1, text: 'wie begint?' })]);
  });
});

describe('opruimen', () => {
  const HOUR = 60 * 60_000;

  it('een wachtkamer blijft minstens 24 uur staan, ook als niemand hem open heeft', () => {
    let now = 0;
    const { manager, conns, code } = setup(1, { now: () => now });
    manager.disconnect(conns[0]!);
    now = 23 * HOUR;
    expect(manager.sweep()).toBe(0);
    now = 24 * HOUR - 1;
    expect(manager.sweep()).toBe(0);
    now = 24 * HOUR + 60_000;
    expect(manager.sweep()).toBe(1);
    expect(manager.rooms.has(code)).toBe(false);
  });

  it('elke activiteit zet de klok opnieuw: een inschrijving na 20 uur geeft weer 24 uur', () => {
    let now = 0;
    const { manager, conns, code, send } = setup(1, { now: () => now });
    manager.disconnect(conns[0]!);
    now = 20 * HOUR;
    const late = new FakeConn();
    send(late, { type: 'join', code, name: 'Bram' });
    manager.disconnect(late);
    now = 40 * HOUR;
    expect(manager.sweep()).toBe(0);
    now = 44 * HOUR + 60_000;
    expect(manager.sweep()).toBe(1);
  });

  it('wie zich heeft ingeschreven, houdt zijn plek, ook met het scherm dicht (de host ziet "offline")', () => {
    let now = 0;
    const { manager, conns } = setup(3, { now: () => now });
    manager.disconnect(conns[1]!);
    manager.disconnect(conns[2]!);
    now = 5 * HOUR;
    manager.sweep();
    // De host komt terug (of had het scherm nog open): iedereen staat er nog.
    const players = conns[0]!.last('room')!.room.players;
    expect(players.map((p) => p.name)).toEqual(['Anna', 'Bram', 'Cem']);
    expect(players.map((p) => p.connected)).toEqual([true, false, false]);
  });

  it('een afgelopen spel zonder iemand online verdwijnt na 30 minuten', () => {
    let now = 0;
    const { manager, conns, room } = setup(1, { now: () => now });
    room().status = 'finished';
    manager.disconnect(conns[0]!);
    now = 29 * 60_000;
    expect(manager.sweep()).toBe(0);
    now = 31 * 60_000;
    expect(manager.sweep()).toBe(1);
  });
});

describe('volledig spel via de server', () => {
  it.each([3, 4, 5, 6])('%i bots spelen een heel spel; geheime info lekt nooit', (players) => {
    const { conns, send, room, code } = setup(players);
    const spectator = new FakeConn();
    send(conns[0]!, { type: 'start' });
    send(spectator, { type: 'join', code, name: 'Kijker' });
    const connOf = new Map(conns.map((c) => [c.last('room')!.room.you!, c]));
    const random = createRandom(players);

    let steps = 0;
    while (room().status === 'playing' && steps++ < 20_000) {
      const game: GameState = room().game!;
      // Wie moet er handelen? Afleggers eerst, dan open ruilreacties, dan de actieve speler.
      let actor = game.currentPlayer;
      const discarding = game.players.find((p) => mustDiscard(game, p.id) > 0);
      if (discarding) actor = discarding.id;
      else if (game.phase === 'specialBuild') actor = game.buildQueue![0]!;
      else if (game.tradeOffer) {
        const pending = game.tradeOffer.responses.findIndex((r) => r === 'pending');
        if (pending >= 0) actor = pending;
      }
      const action = chooseRandomAction(game, actor, random);
      if (!action) throw new Error(`geen actie voor ${actor} in ${game.phase}`);
      send(connOf.get(actor)!, { type: 'action', seq: steps, action });
    }

    expect(room().status).toBe('finished');
    for (const c of conns) {
      expect(c.all('rejected')).toEqual([]);
      expect(c.last('room')!.room.status).toBe('finished');
      const me = c.last('room')!.room.you!;
      for (const m of c.all('events')) {
        for (const e of m.events) {
          if (e.type === 'stolen' && e.thief !== me && e.victim !== me) expect(e.resource).toBeNull();
          if (e.type === 'devCardBought' && e.player !== me) expect(e.card).toBeNull();
        }
      }
      // Elke spelweergave bevat alleen de eigen hand.
      for (const g of c.all('game')) expect(g.view.me!.id).toBe(me);
    }
    for (const m of spectator.all('events')) {
      for (const e of m.events) {
        if (e.type === 'stolen') expect(e.resource).toBeNull();
        if (e.type === 'devCardBought') expect(e.card).toBeNull();
      }
    }
    const final = spectator.last('game')!.view;
    expect(final.winner).not.toBeNull();
    expect(final.players[final.winner!]!.finalPoints).toBeGreaterThanOrEqual(10);
  });
});
