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
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: ['Bram', 'Cem', 'Dewi'][i]! }));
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
