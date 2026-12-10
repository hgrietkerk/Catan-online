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
  last<T extends ServerMessage['type']>(type: T): Msg<T> | undefined {
    return this.messages.filter((m): m is Msg<T> => m.type === type).at(-1);
  }
}

function setup() {
  const store = new MemoryStore();
  const sent: { to: string; payload: PushPayload }[] = [];
  const manager = new RoomManager({
    botDelayMs: 0,
    store,
    notify: async (s: PushSubscriptionData, payload: PushPayload) => {
      sent.push({ to: s.endpoint, payload });
      return 'sent';
    },
  });
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  const hans = new FakeConn();
  send(hans, { type: 'create', name: 'Hans' });
  const code = hans.last('welcome')!.code;
  return { manager, send, hans, code, store, sent };
}

describe('spel helemaal stoppen', () => {
  it('de host stopt het spel voor iedereen; de kamer verdwijnt, ook uit de opslag', async () => {
    const { manager, send, hans, code, store, sent } = setup();
    const anna = new FakeConn();
    send(anna, { type: 'join', code, name: 'Anna' });
    const bram = new FakeConn();
    send(bram, { type: 'join', code, name: 'Bram' });
    send(bram, { type: 'push', subscription: { endpoint: 'https://push.example.com/bram', keys: { p256dh: 'BPk3', auth: 'ab' } } });
    send(hans, { type: 'start' });
    manager.disconnect(bram); // Bram heeft Eiland gesloten
    const kijker = new FakeConn();
    send(kijker, { type: 'join', code, name: 'Kijker' });

    send(hans, { type: 'end' });
    expect(manager.rooms.has(code)).toBe(false);
    expect(await store.load()).toEqual([]);
    expect(anna.last('error')).toMatchObject({ code: 'ROOM_CLOSED', message: 'Hans heeft het spel gestopt.' });
    expect(kijker.last('error')!.code).toBe('ROOM_CLOSED');
    expect(hans.last('error')).toBeUndefined();
    expect(sent).toEqual([
      { to: 'https://push.example.com/bram', payload: { title: 'Eiland · Spel van Hans', body: 'Hans heeft het spel gestopt.', url: '/', tag: `eiland-${code}` } },
    ]);
    // Daarna kan niemand de kamer meer in.
    send(anna, { type: 'action', seq: 1, action: { type: 'endTurn' } });
    expect(anna.last('error')!.code).toBe('NOT_IN_ROOM');
  });

  it('een andere speler kan het spel niet voor iedereen stoppen', () => {
    const { manager, send, hans, code } = setup();
    const anna = new FakeConn();
    send(anna, { type: 'join', code, name: 'Anna' });
    send(hans, { type: 'start' });
    send(anna, { type: 'end' });
    expect(anna.last('error')).toMatchObject({ code: 'NOT_HOST', message: 'Alleen Hans kan het spel voor iedereen stoppen.' });
    expect(manager.rooms.has(code)).toBe(true);
  });

  it('in de wachtkamer: de host heft hem op (iedereen weg), of gaat alleen zelf weg (de volgende wordt host)', async () => {
    const { manager, send, hans, code, store } = setup();
    const anna = new FakeConn();
    send(anna, { type: 'join', code, name: 'Anna' });
    send(hans, { type: 'end' });
    expect(manager.rooms.has(code)).toBe(false);
    expect(await store.load()).toEqual([]);
    expect(anna.last('error')).toMatchObject({ code: 'ROOM_CLOSED', message: 'Hans heeft de wachtkamer opgeheven.' });

    const second = setup();
    const bram = new FakeConn();
    second.send(bram, { type: 'join', code: second.code, name: 'Bram' });
    second.send(second.hans, { type: 'leave' });
    const room = second.manager.rooms.get(second.code)!;
    expect(room.members.map((m) => m.name)).toEqual(['Bram']);
    expect(bram.last('room')!.room.players[0]).toMatchObject({ name: 'Bram', isHost: true });
  });

  it('alleen tegen bots: stoppen ruimt de kamer op', () => {
    const { manager, send, hans, code } = setup();
    send(hans, { type: 'addBot' });
    send(hans, { type: 'start' });
    send(hans, { type: 'end' });
    expect(manager.rooms.has(code)).toBe(false);
  });
});
