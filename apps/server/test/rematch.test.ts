import type { ClientMessage, PushPayload, PushSubscriptionData, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { RoomManager, type Connection } from '../src/rooms.js';
import { MemoryStore } from '../src/store.js';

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

const DAY = 24 * 60 * 60;
const sub = (name: string): PushSubscriptionData => ({
  endpoint: `https://push.example.com/${name}`,
  keys: { p256dh: 'BPk3' + name, auth: 'a' + name },
});

/** Anna (host, met pincode), Bram en Cem spelen op hun gemak met twee bots; Bram heeft net gewonnen. */
function finished() {
  const time = { now: 1_000_000 };
  const store = new MemoryStore();
  const sent: { to: string; payload: PushPayload }[] = [];
  const make = () =>
    new RoomManager({
      now: () => time.now,
      botDelayMs: 0,
      store,
      pushKey: 'publieke-sleutel',
      notify: async (s: PushSubscriptionData, payload: PushPayload) => {
        sent.push({ to: s.endpoint.split('/').at(-1)!, payload });
        return 'sent';
      },
    });
  const manager = make();
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  const [anna, bram, cem] = [new FakeConn(), new FakeConn(), new FakeConn()];
  send(anna, { type: 'create', name: 'Anna', pin: '1234' });
  const code = anna.last('welcome')!.code;
  send(bram, { type: 'join', code, name: 'Bram' });
  send(cem, { type: 'join', code, name: 'Cem' });
  send(anna, { type: 'settings', settings: { turnSeconds: DAY, playerCount: 5 } });
  send(anna, { type: 'addBot' });
  send(anna, { type: 'addBot' });
  for (const c of [anna, bram, cem]) send(c, { type: 'push', subscription: sub(c === anna ? 'anna' : c === bram ? 'bram' : 'cem') });
  send(anna, { type: 'start' });
  const room = manager.rooms.get(code)!;
  const idOf = (name: string) => room.members.find((m) => m.name === name)!.id;
  room.status = 'finished';
  room.game!.phase = 'gameOver';
  room.game!.winner = idOf('Bram');
  const token = (c: FakeConn) => c.all('welcome').find((w) => w.code === code)!.token!;
  return { time, store, make, manager, send, anna, bram, cem, code, room, token, sent };
}

describe('nog een potje', () => {
  it('kan pas na afloop', () => {
    const { send, anna, room } = finished();
    room.status = 'playing';
    send(anna, { type: 'rematch' });
    expect(anna.last('error')!.code).toBe('GAME_NOT_STARTED');
  });

  it('wie wil, gaat naar een nieuwe wachtkamer; het afgelopen spel blijft staan voor wie er niet is', () => {
    const { manager, send, anna, bram, cem, code, room, token } = finished();
    manager.disconnect(cem); // Cem is er niet bij
    const game = room.game;

    send(bram, { type: 'rematch' });
    const nextCode = bram.last('welcome')!.code;
    expect(nextCode).not.toBe(code);
    const next = manager.rooms.get(nextCode)!;
    expect(next.status).toBe('lobby');
    expect(next.host!.name).toBe('Bram');
    expect(next.settings).toEqual(room.settings);
    expect(next.members.map((m) => [m.name, m.bot])).toEqual([
      ['Bram', false],
      ['Bot Ada', true],
      ['Bot Bo', true],
    ]);
    expect(bram.last('room')!.room).toMatchObject({ code: nextCode, status: 'lobby' });

    // Het afgelopen spel is niet veranderd: de uitslag staat er nog, voor iedereen.
    expect(room.status).toBe('finished');
    expect(room.game).toBe(game);
    const seen = anna.last('room')!.room;
    expect(seen.code).toBe(code);
    expect(seen.next).toEqual({ host: 'Bram', players: ['Bram', 'Bot Ada', 'Bot Bo'], open: true });
    expect(seen.players.filter((p) => p.rematch).map((p) => p.name)).toEqual(['Bram']);

    // Anna schuift aan in dezelfde wachtkamer.
    send(anna, { type: 'rematch' });
    expect(anna.last('welcome')!.code).toBe(nextCode);
    expect(next.members.map((m) => m.name)).toEqual(['Bram', 'Bot Ada', 'Bot Bo', 'Anna']);
    expect(manager.rooms.get(code)!.status).toBe('finished');

    // Cem komt later terug: hij ziet de uitslag, en wie er al klaarzit.
    const later = new FakeConn();
    send(later, { type: 'resume', code, token: token(cem) });
    expect(later.last('room')!.room).toMatchObject({
      code,
      status: 'finished',
      next: { host: 'Bram', players: ['Bram', 'Bot Ada', 'Bot Bo', 'Anna'], open: true },
    });
    expect(later.last('game')!.view.phase).toBe('gameOver');
    expect(later.last('game')!.view.winner).toBe(room.members.find((m) => m.name === 'Bram')!.id);

    // Bram start het volgende potje zonder Cem: Cem ziet dat het al begonnen is.
    send(bram, { type: 'start' });
    expect(next.status).toBe('playing');
    expect(later.last('room')!.room.next!.open).toBe(false);

    // Wil Cem toch nog een potje, dan begint hij zelf een nieuwe wachtkamer.
    send(later, { type: 'rematch' });
    const third = later.last('welcome')!.code;
    expect(third).not.toBe(nextCode);
    expect(manager.rooms.get(third)!.host!.name).toBe('Cem');
    expect(manager.rooms.get(code)!.next).toBe(third);
  });

  it('wie al aanschoof, gaat terug naar dezelfde plek (ook als het spel al loopt)', () => {
    const { manager, send, anna, bram, code, token } = finished();
    send(anna, { type: 'rematch' });
    const nextCode = anna.last('welcome')!.code;
    const seat = anna.last('welcome')!.token;

    // Later (een nieuwe verbinding) terug naar het afgelopen spel, en nog eens op "Nog een potje".
    const back = new FakeConn();
    send(back, { type: 'resume', code, token: token(anna) });
    expect(back.last('room')!.room.code).toBe(code);
    send(back, { type: 'rematch' });
    expect(back.last('welcome')).toMatchObject({ code: nextCode, token: seat });
    expect(manager.rooms.get(nextCode)!.members.filter((m) => !m.bot)).toHaveLength(1);

    send(bram, { type: 'rematch' });
    send(back, { type: 'start' });
    const again = new FakeConn();
    send(again, { type: 'resume', code, token: token(anna) });
    send(again, { type: 'rematch' });
    expect(again.last('welcome')).toMatchObject({ code: nextCode, token: seat });
    expect(again.last('room')!.room.status).toBe('playing');
  });

  it('wie de wachtkamer weer verlaat, staat niet meer als meedoend', () => {
    const { send, anna, bram, cem } = finished();
    send(anna, { type: 'rematch' });
    send(bram, { type: 'rematch' });
    expect(
      cem
        .last('room')!
        .room.players.filter((p) => p.rematch)
        .map((p) => p.name)
        .sort(),
    ).toEqual(['Anna', 'Bram']);
    send(bram, { type: 'leave' });
    expect(
      cem
        .last('room')!
        .room.players.filter((p) => p.rematch)
        .map((p) => p.name),
    ).toEqual(['Anna']);
    expect(cem.last('room')!.room.next!.players).toEqual(['Anna', 'Bot Ada', 'Bot Bo']);

    // Gaat ook de host weg, dan is de wachtkamer op; nog een potje begint dan een nieuwe.
    send(anna, { type: 'leave' });
    expect(cem.last('room')!.room.next).toBeUndefined();
    send(cem, { type: 'rematch' });
    expect(cem.last('room')!.room.players[0]!.name).toBe('Cem');
  });

  it('pincode en seintjes gaan mee; wie er niet is, krijgt een seintje (één keer)', () => {
    const { manager, send, anna, bram, cem, room, sent } = finished();
    manager.disconnect(cem);
    send(bram, { type: 'presence', visible: false }); // wel verbonden, maar Eiland niet in beeld
    sent.length = 0;

    send(anna, { type: 'rematch' });
    const next = manager.rooms.get(anna.last('welcome')!.code)!;
    const old = room.members.find((m) => m.name === 'Anna')!;
    expect(next.members[0]!.pin).toBe(old.pin);
    expect(next.members[0]!.push).toEqual(sub('anna'));
    expect(sent.map((s) => s.to).sort()).toEqual(['bram', 'cem']);
    expect(sent[0]!.payload).toMatchObject({ body: 'Anna wil nog een potje. Doe je mee?', url: `/?kamer=${room.code}` });

    // Wie daarna aanschuift, maakt geen nieuw seintje.
    send(bram, { type: 'rematch' });
    expect(sent).toHaveLength(2);
    expect(next.members.find((m) => m.name === 'Bram')!.push).toEqual(sub('bram'));
  });

  it('overleeft een herstart', async () => {
    const { store, make, send, anna, cem, code, token } = finished();
    send(anna, { type: 'rematch' });
    const nextCode = anna.last('welcome')!.code;

    const restarted = make();
    restarted.restore(await store.load());
    const c = new FakeConn();
    restarted.handle(c, { type: 'resume', code, token: token(cem) });
    expect(c.last('room')!.room.next).toEqual({ host: 'Anna', players: ['Anna', 'Bot Ada', 'Bot Bo'], open: true });
    expect(c.last('room')!.room.players.find((p) => p.name === 'Anna')!.rematch).toBe(true);
    restarted.handle(c, { type: 'rematch' });
    expect(c.last('welcome')!.code).toBe(nextCode);
    expect(restarted.rooms.get(nextCode)!.members.map((m) => m.name)).toEqual(['Anna', 'Bot Ada', 'Bot Bo', 'Cem']);
  });

  it('Verder spelen toont het afgelopen spel met de winnaar', () => {
    const { manager, code, room, token, anna, bram } = finished();
    const games = manager.gamesForSeats([
      { code, token: token(anna) },
      { code, token: token(bram) },
    ]);
    expect(games.map((g) => [g.status, g.winner, g.turn])).toEqual([
      ['finished', 'Bram', room.game!.turn],
      ['finished', 'Bram', room.game!.turn],
    ]);
    expect(manager.goneSeats([{ code, token: token(anna) }])).toEqual([]);
  });
});
