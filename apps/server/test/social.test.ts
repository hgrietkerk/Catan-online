import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { RoomManager, waitingFor, type Connection } from '../src/rooms.js';

type Msg<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

let nextId = 1;
class FakeConn implements Connection {
  readonly id = nextId++;
  messages: ServerMessage[] = [];
  send(m: ServerMessage) {
    this.messages.push(JSON.parse(JSON.stringify(m)));
  }
  close() {}
  all<T extends ServerMessage['type']>(type: T): Msg<T>[] {
    return this.messages.filter((m): m is Msg<T> => m.type === type);
  }
  last<T extends ServerMessage['type']>(type: T): Msg<T> | undefined {
    return this.all(type).at(-1);
  }
}

function setup(humans = 3) {
  const time = { now: 1_000_000 };
  const manager = new RoomManager({ now: () => time.now, botDelayMs: 0 });
  const conns = Array.from({ length: humans }, () => new FakeConn());
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna' });
  const code = conns[0]!.last('welcome')!.code;
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: ['Bram', 'Cem', 'Dewi', 'Eva', 'Fenna'][i]! }));
  const room = () => manager.rooms.get(code)!;
  const you = (c: FakeConn) => c.last('room')!.room.you!;
  const connFor = (id: number) => conns.find((c) => you(c) === id)!;
  return { manager, conns, send, code, room, time, you, connFor };
}

describe('reacties', () => {
  it('gaan naar iedereen, met een korte afkoeltijd per speler', () => {
    const { conns, send, time } = setup(2);
    send(conns[1]!, { type: 'react', emoji: '😂' });
    for (const c of conns) expect(c.last('reaction')).toEqual({ type: 'reaction', player: 1, emoji: '😂' });
    send(conns[1]!, { type: 'react', emoji: '👍' }); // te snel: genegeerd
    expect(conns[0]!.all('reaction')).toHaveLength(1);
    time.now += 1000;
    send(conns[1]!, { type: 'react', emoji: '👍' });
    expect(conns[0]!.all('reaction')).toHaveLength(2);
  });

  it('toeschouwers kunnen niet reageren', () => {
    const { conns, send, code } = setup(2);
    send(conns[0]!, { type: 'start' });
    const kijker = new FakeConn();
    send(kijker, { type: 'join', code, name: 'Kijker' });
    send(kijker, { type: 'react', emoji: '👏' });
    expect(kijker.last('error')!.code).toBe('SPECTATOR');
    expect(conns[0]!.all('reaction')).toHaveLength(0);
  });
});

describe('scheldwoordfilter', () => {
  it('staat standaard aan en kan door de host uit', () => {
    const { conns, send } = setup(2);
    send(conns[1]!, { type: 'chat', text: 'wat een kankerzooi' });
    expect(conns[0]!.last('chat')!.messages[0]!.text).toBe('wat een k*********');
    send(conns[0]!, { type: 'settings', settings: { chatFilter: false } });
    send(conns[1]!, { type: 'chat', text: 'wat een kankerzooi' });
    expect(conns[0]!.last('chat')!.messages[0]!.text).toBe('wat een kankerzooi');
  });
});

describe('porren', () => {
  it('pas na even wachten, alleen wie aan zet is, en niet te vaak', () => {
    const { conns, send, room, time, connFor } = setup(3);
    send(conns[0]!, { type: 'start' });
    const current = room().game!.currentPlayer;
    const other = connFor((current + 1) % 3);
    const third = connFor((current + 2) % 3);

    send(other, { type: 'poke', player: current });
    expect(other.last('error')).toMatchObject({ code: 'TOO_SOON' });

    time.now += 16_000;
    send(other, { type: 'poke', player: (current + 2) % 3 }); // die hoeft niets te doen
    expect(other.last('error')!.code).toBe('INVALID_MESSAGE');
    send(other, { type: 'poke', player: (current + 1) % 3 }); // zichzelf
    expect(other.last('error')!.code).toBe('INVALID_MESSAGE');

    send(other, { type: 'poke', player: current });
    for (const c of conns) expect(c.last('poked')).toEqual({ type: 'poked', by: (current + 1) % 3, player: current });

    send(other, { type: 'poke', player: current }); // afkoeltijd
    expect(other.last('error')).toMatchObject({ code: 'TOO_SOON', message: expect.stringContaining('net al') });
    send(third, { type: 'poke', player: current }); // een ander mag wel
    expect(conns[0]!.all('poked')).toHaveLength(2);
  });
});

describe('nog een potje', () => {
  it('als alle verbonden spelers willen, terug naar de lobby; daarna een nieuw spel met lege geschiedenis', () => {
    const { manager, conns, send, room } = setup(3);
    send(conns[0]!, { type: 'start' });
    send(conns[1]!, { type: 'rematch', ready: true });
    expect(conns[1]!.last('error')!.code).toBe('GAME_NOT_STARTED'); // spel loopt nog

    room().status = 'finished';
    room().game!.phase = 'gameOver';
    manager.disconnect(conns[2]!); // wie weg is, telt niet mee

    send(conns[1]!, { type: 'rematch', ready: true });
    const info = conns[0]!.last('room')!.room;
    expect(info.status).toBe('finished');
    expect(info.players.filter((p) => p.rematch).map((p) => p.name)).toEqual(['Bram']);

    send(conns[0]!, { type: 'rematch', ready: true });
    expect(room().status).toBe('lobby');
    expect(room().game).toBeNull();
    expect(conns[0]!.last('room')!.room.status).toBe('lobby');
    expect(conns[0]!.last('room')!.room.players.every((p) => !p.rematch)).toBe(true);
    expect(room().members).toHaveLength(3); // plekken blijven; de host kan iemand verwijderen

    conns[0]!.messages = [];
    send(conns[0]!, { type: 'start' });
    expect(room().status).toBe('playing');
    expect(conns[0]!.all('events')[0]).toEqual({ type: 'events', events: [], replay: true });
    expect(conns[0]!.last('game')!.view.turn).toBe(0);
  });

  it('van gedachten veranderen kan', () => {
    const { conns, send, room } = setup(2);
    send(conns[0]!, { type: 'start' });
    room().status = 'finished';
    send(conns[0]!, { type: 'rematch', ready: true });
    send(conns[0]!, { type: 'rematch', ready: false });
    send(conns[1]!, { type: 'rematch', ready: true });
    expect(room().status).toBe('finished');
  });
});

describe('tegenbod via de server', () => {
  it('gaat naar iedereen; wie een tegenbod deed, hoeft niet meer te reageren', () => {
    const { conns, send, room, connFor } = setup(2);
    send(conns[0]!, { type: 'start' });
    const game = room().game!;
    Object.assign(game, { phase: 'main', turn: 3, hasRolled: true, setupIndex: game.setupOrder.length });
    const a = game.currentPlayer;
    const b = 1 - a;
    game.players[a]!.hand = { wood: 2, brick: 0, wool: 0, grain: 0, ore: 0 };
    game.players[b]!.hand = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 };
    send(connFor(a), { type: 'action', seq: 1, action: { type: 'offerTrade', give: { wood: 1 }, receive: { ore: 1 } } });
    const offerId = room().game!.tradeOffer!.id;
    expect(waitingForIds(room())).toEqual([a, b]);

    send(connFor(b), { type: 'action', seq: 1, action: { type: 'counterTrade', offerId, give: { ore: 1 }, receive: { wood: 2 } } });
    expect(connFor(a).last('events')!.events[0]).toMatchObject({ type: 'tradeCountered', player: b });
    expect(waitingForIds(room())).toEqual([a]);
    expect(connFor(b).last('game')!.legal).toEqual([]);

    send(connFor(a), { type: 'action', seq: 2, action: { type: 'confirmTrade', offerId, partner: b } });
    expect(room().game!.players[a]!.hand.ore).toBe(1);
    expect(room().game!.players[b]!.hand.wood).toBe(2);
  });
});

function waitingForIds(room: { game: import('@catan-online/engine').GameState | null }) {
  return waitingFor(room.game!);
}

describe('spraak en video', () => {
  const offer = { kind: 'description' as const, description: { type: 'offer' as const, sdp: 'v=0\r\n' } };

  it('meedoen is zichtbaar voor iedereen; signalering alleen tussen deelnemers', () => {
    const { conns, send, manager } = setup(3);
    const keys = conns[0]!.last('room')!.room.players.map((p) => p.key);
    expect(new Set(keys).size).toBe(3);
    for (const k of keys) expect(k).toMatch(/^[a-f0-9]{16}$/);

    // Nog niet in het gesprek: signalering wordt genegeerd.
    send(conns[0]!, { type: 'signal', to: keys[1]!, data: offer });
    expect(conns[1]!.all('signal')).toHaveLength(0);

    send(conns[0]!, { type: 'call', joined: true, mic: true, cam: false });
    send(conns[1]!, { type: 'call', joined: true, mic: false, cam: true });
    expect(conns[2]!.last('room')!.room.players.map((p) => p.call)).toEqual([
      { mic: true, cam: false },
      { mic: false, cam: true },
      null,
    ]);

    send(conns[0]!, { type: 'signal', to: keys[1]!, data: offer });
    expect(conns[1]!.last('signal')).toEqual({ type: 'signal', from: keys[0], data: offer });
    // Niet naar wie niet meedoet, niet naar jezelf, niet naar onbekende sleutels.
    send(conns[0]!, { type: 'signal', to: keys[2]!, data: offer });
    send(conns[0]!, { type: 'signal', to: keys[0]!, data: offer });
    send(conns[0]!, { type: 'signal', to: 'ffffffffffffffff', data: offer });
    expect(conns[2]!.all('signal')).toHaveLength(0);
    expect(conns[0]!.all('signal')).toHaveLength(0);

    // Wie de verbinding verliest, hangt op.
    manager.disconnect(conns[1]!);
    expect(conns[0]!.last('room')!.room.players[1]!.call).toBeNull();
    send(conns[0]!, { type: 'signal', to: keys[1]!, data: offer });
    expect(conns[1]!.all('signal')).toHaveLength(1);
  });

  it('de sleutels blijven gelijk als de volgorde bij de start wordt geloot', () => {
    const { conns, send } = setup(3);
    const before = new Map(conns[0]!.last('room')!.room.players.map((p) => [p.name, p.key]));
    send(conns[0]!, { type: 'start' });
    const after = new Map(conns[0]!.last('room')!.room.players.map((p) => [p.name, p.key]));
    expect(after).toEqual(before);
  });

  it('toeschouwers doen niet mee; welcome bevat de ICE-servers', () => {
    const manager = new RoomManager({ iceServers: [{ urls: ['stun:stun.example.org:3478'] }] });
    const a = new FakeConn();
    manager.handle(a, { type: 'create', name: 'Anna' });
    expect(a.last('welcome')!.iceServers).toEqual([{ urls: ['stun:stun.example.org:3478'] }]);
    const b = new FakeConn();
    manager.handle(b, { type: 'join', code: a.last('welcome')!.code, name: 'Bram' });
    manager.handle(a, { type: 'start' });
    const kijker = new FakeConn();
    manager.handle(kijker, { type: 'join', code: a.last('welcome')!.code, name: 'Kijker' });
    manager.handle(kijker, { type: 'call', joined: true, mic: true, cam: false });
    expect(kijker.last('error')!.code).toBe('SPECTATOR');
  });
});

describe('tempo van de bots', () => {
  function botGame(botSpeed: 'fast' | 'normal' | 'slow') {
    const time = { now: 1_000_000 };
    const manager = new RoomManager({ now: () => time.now, botDelayMs: 1000 });
    const anna = new FakeConn();
    manager.handle(anna, { type: 'create', name: 'Anna' });
    manager.handle(anna, { type: 'addBot' });
    manager.handle(anna, { type: 'settings', settings: { botSpeed, turnSeconds: null } });
    manager.handle(anna, { type: 'start' });
    const room = manager.rooms.get(anna.last('welcome')!.code)!;
    // Zorg dat de bot begint.
    const bot = room.members.find((m) => m.bot)!;
    room.game!.currentPlayer = bot.id;
    room.game!.setupOrder = room.game!.setupOrder.map((_, i) => (i === 0 || i === 3 ? bot.id : 1 - bot.id));
    room.lastChange = time.now;
    return { manager, room, time };
  }
  const actionsAfter = (ms: number, speed: 'fast' | 'normal' | 'slow') => {
    const { manager, room, time } = botGame(speed);
    time.now += ms;
    manager.tick();
    return room.events.length;
  };

  it('normaal: na ±1,2 s de eerste zet; snel en rustig schalen mee', () => {
    expect(actionsAfter(1100, 'normal')).toBe(0);
    expect(actionsAfter(1300, 'normal')).toBeGreaterThan(0);
    expect(actionsAfter(700, 'fast')).toBeGreaterThan(0);
    expect(actionsAfter(2000, 'slow')).toBe(0);
    expect(actionsAfter(2300, 'slow')).toBeGreaterThan(0);
  });
});

describe('5–6 spelers', () => {
  it('kamer tot 6 spelers met groot bord; in de bouwronde krijgt elke bouwer even tijd en anders gaat het door', () => {
    const { manager, conns, send, room, time, connFor, code } = setup(6);
    const zevende = new FakeConn();
    send(zevende, { type: 'join', code, name: 'Gijs' });
    expect(zevende.last('error')!.code).toBe('ROOM_FULL');
    send(conns[0]!, { type: 'settings', settings: { turnSeconds: 120 } });
    send(conns[0]!, { type: 'start' });
    const game = room().game!;
    expect(game.board.hexes).toHaveLength(30);
    expect(game.config.buildPhase).toBe(true);

    // Naar de hoofdfase; de volgende speler kan een ontwikkelingskaart kopen.
    Object.assign(game, { phase: 'main', turn: 3, hasRolled: true, setupIndex: game.setupOrder.length });
    const current = game.currentPlayer;
    const builder = (current + 1) % 6;
    game.players[builder]!.hand = { wood: 0, brick: 0, wool: 1, grain: 1, ore: 1 };
    send(connFor(current), { type: 'action', seq: 1, action: { type: 'endTurn' } });
    expect(room().game!.phase).toBe('specialBuild');
    expect(waitingFor(room().game!)).toEqual([builder]);
    const timer = connFor(builder).last('game')!.timer!;
    expect(timer.deadline - timer.serverTime).toBe(30_000);
    expect(connFor(builder).last('game')!.legal).toContainEqual({ type: 'buyDevCard' });

    time.now += 31_000;
    manager.tick();
    expect(room().game!.phase).toBe('roll');
    expect(room().game!.currentPlayer).toBe(builder);
  });
});
