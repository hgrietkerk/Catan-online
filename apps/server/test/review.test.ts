import { chooseBotAction, createRandom } from '@catan-online/engine';
import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it, vi } from 'vitest';
import { RoomManager, waitingFor, type Connection } from '../src/rooms.js';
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

/** Eén mens (Anna) en drie bots spelen een heel spel uit. */
function finishedGame(store = new MemoryStore()) {
  let now = 1_000_000;
  const manager = new RoomManager({ now: () => now, store, botDelayMs: 0 });
  const anna = new FakeConn();
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(anna, { type: 'create', name: 'Anna' });
  const code = anna.last('welcome')!.code;
  for (let i = 0; i < 3; i++) send(anna, { type: 'addBot' });
  send(anna, { type: 'start' });
  const room = manager.rooms.get(code)!;
  const me = anna.last('room')!.room.you!;
  const random = createRandom(11);
  // Vóór het einde: nog geen terugblik.
  send(anna, { type: 'review' });
  expect(anna.last('error')!.code).toBe('GAME_NOT_STARTED');
  for (let step = 0; step < 20_000 && room.status === 'playing'; step++) {
    const g = room.game!;
    if (waitingFor(g).includes(me)) {
      const action = chooseBotAction(g, me, random);
      if (action) send(anna, { type: 'action', seq: step, action });
    }
    now += 1000;
    manager.tick();
  }
  expect(room.status).toBe('finished');
  return { manager, store, anna, send, code, room, me };
}

describe('terugblik na afloop', () => {
  it('na afloop krijg je je eigen terugblik, plus het geluk van iedereen', async () => {
    const { anna, send, me, room } = finishedGame();
    send(anna, { type: 'review' });
    await vi.waitFor(() => expect(anna.last('review')).toBeDefined());
    const { review, luck } = anna.last('review')!;
    expect(review).not.toBeNull();
    expect(review!.player).toBe(me);
    expect(review!.luckItems[0]!.kind).toBe('dice');
    expect(['pech', 'keuzes', 'beide', 'weinig', 'geluk']).toContain(review!.verdict);
    expect(luck).toHaveLength(4);
    expect(luck[me]).toBe(review!.luck);
    // Eén keer uitgerekend: een tweede verzoek geeft hetzelfde antwoord.
    const first = room.review!.result;
    send(anna, { type: 'review' });
    await vi.waitFor(() => expect(anna.messages.filter((m) => m.type === 'review')).toHaveLength(2));
    expect(room.review!.result).toBe(first);
    expect(anna.last('review')).toEqual({ type: 'review', review, luck });
  });

  it('toeschouwers krijgen geen terugblik', () => {
    const { manager } = finishedGame();
    const watcher = new FakeConn();
    manager.handle(watcher, { type: 'review' });
    expect(watcher.last('error')!.code).toBe('SPECTATOR');
  });

  it('zonder volledig actielog (bijv. een spel van vóór de opslag ervan): netjes geen terugblik', async () => {
    const { anna, send, store, code } = finishedGame();
    vi.spyOn(store, 'actions').mockResolvedValue((await store.actions(code)).slice(1));
    send(anna, { type: 'review' });
    await vi.waitFor(() => expect(anna.last('review')).toBeDefined());
    expect(anna.last('review')).toEqual({ type: 'review', review: null, luck: [] });
  });

  it('nog een potje: het afgelopen spel houdt zijn actielog, het nieuwe begint bij zet 1', async () => {
    const { anna, send, store, code, room } = finishedGame();
    const actions = (await store.actions(code)).length;
    expect(actions).toBe(room.game!.version);
    send(anna, { type: 'rematch' });
    const next = anna.last('welcome')!.code;
    expect(room.status).toBe('finished');
    send(anna, { type: 'start' });
    expect(await store.actions(next)).toEqual([]);
    expect((await store.actions(code)).length).toBe(actions);
  });
});
