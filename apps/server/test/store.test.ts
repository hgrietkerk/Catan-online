import { applyAction, chooseBotAction, createRandom, type GameState } from '@catan-online/engine';
import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RoomManager, waitingFor, type Connection } from '../src/rooms.js';
import { MemoryStore, PostgresStore, type StoredRoom } from '../src/store.js';

const DATABASE_URL = process.env.TEST_DATABASE_URL;

const room = (code: string, extra: Partial<StoredRoom> = {}): StoredRoom => ({
  code,
  status: 'lobby',
  hostToken: 'host-token',
  settings: { turnSeconds: 90, playerCount: null, victoryPoints: 10, discardLimit: 7, botLevel: 'normal', botSpeed: 'normal', chatFilter: true, training: false },
  members: [{ token: 'host-token', name: 'Anna', id: 0, bot: false, away: false }],
  chat: [{ from: 'Anna', player: 0, text: 'hoi', at: 1 }],
  game: null,
  initialGame: null,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...extra,
});

describe('MemoryStore', () => {
  it('bewaart kamers en events, en geeft kopieën terug', async () => {
    const store = new MemoryStore();
    store.save(room('AAAAA'));
    store.save(room('AAAAA', { status: 'playing' }), { fromSeq: 0, events: [{ type: 'roadPlaced', player: 0, edge: 1 }] });
    store.save(room('AAAAA', { status: 'playing' }), { fromSeq: 1, events: [{ type: 'roadPlaced', player: 0, edge: 2 }] });
    const [loaded] = await store.load();
    expect(loaded!.room.status).toBe('playing');
    expect(loaded!.events).toHaveLength(2);
    loaded!.events.length = 0;
    expect((await store.load())[0]!.events).toHaveLength(2);
    store.remove('AAAAA');
    expect(await store.load()).toEqual([]);
  });
});

describe.skipIf(!DATABASE_URL)('PostgresStore (echte database)', () => {
  let store: PostgresStore;

  beforeAll(async () => {
    const client = new pg.Client({ connectionString: DATABASE_URL });
    await client.connect();
    await client.query('DROP TABLE IF EXISTS room_actions, room_events, rooms, app_config, game_results');
    await client.end();
    store = new PostgresStore(DATABASE_URL!, () => undefined);
    await store.init();
    await store.init(); // idempotent
  });

  afterAll(() => store?.close());

  it('bewaart uitslagen voor de ranglijst, ook als de kamer weg is, en niet dubbel', async () => {
    const result = (code: string, at: number, winner = 'Anna') => ({
      code,
      at,
      players: [
        { name: 'Anna', points: winner === 'Anna' ? 10 : 6, won: winner === 'Anna' },
        { name: 'Bot Bram', bot: 'ultra' as const, points: winner === 'Anna' ? 7 : 10, won: winner !== 'Anna' },
      ],
    });
    store.save(room('UUUUU', { status: 'finished' }));
    store.saveResult(result('UUUUU', 2_000));
    store.saveResult(result('VVVVV', 1_000, 'Bot Bram'));
    store.saveResult(result('UUUUU', 3_000, 'Bot Bram')); // dubbel: genegeerd
    store.remove('UUUUU');
    await store.flush();
    expect(await store.results()).toEqual([result('VVVVV', 1_000, 'Bot Bram'), result('UUUUU', 2_000)]);
  });

  it('bewaart serverinstellingen (sleutels voor pushmeldingen) en de beurtdeadline', async () => {
    expect(await store.getConfig('vapid')).toBeNull();
    await store.setConfig('vapid', { publicKey: 'pub', privateKey: 'priv' });
    await store.setConfig('vapid', { publicKey: 'pub2', privateKey: 'priv2' });
    expect(await store.getConfig('vapid')).toEqual({ publicKey: 'pub2', privateKey: 'priv2' });

    const push = { endpoint: 'https://push.example.com/x', keys: { p256dh: 'p', auth: 'a' } };
    const stored = room('DDDDD', { status: 'playing', updatedAt: Date.now(), deadline: 123_456, segment: '0|setupSettlement|1|' });
    stored.members = [{ token: 't'.repeat(20), name: 'Anna', id: 0, bot: false, away: false, push, notified: '0|0|0|beurt' }];
    store.save(stored);
    await store.flush();
    const loaded = (await store.load()).find((r) => r.room.code === 'DDDDD')!;
    expect(loaded.room).toMatchObject({ deadline: 123_456, segment: '0|setupSettlement|1|' });
    expect(loaded.room.members[0]).toMatchObject({ push, notified: '0|0|0|beurt' });
  });

  it('slaat kamers, events en acties op en laadt ze terug', async () => {
    store.save(room('BBBBB'));
    store.save(room('BBBBB', { status: 'playing', updatedAt: Date.now() }), {
      fromSeq: 0,
      events: [
        { type: 'settlementPlaced', player: 0, vertex: 3 },
        { type: 'roadPlaced', player: 0, edge: 4 },
      ],
      action: { seq: 1, player: 0, action: { type: 'placeSettlement', vertex: 3 } },
    });
    const banner = { id: 'abc123', player: 0, from: 'Anna', text: 'Wie ruilt er erts?', at: 1, until: 2 };
    store.save(room('BBBBB', { status: 'playing', updatedAt: Date.now(), banners: [banner] }), {
      fromSeq: 2,
      events: [{ type: 'diceRolled', player: 0, dice: [3, 4] }],
      action: { seq: 2, player: 0, action: { type: 'rollDice' } },
    });
    await store.flush();

    const loaded = (await store.load()).find((l) => l.room.code === 'BBBBB')!;
    expect(loaded.room).toMatchObject({ status: 'playing', settings: { turnSeconds: 90, discardLimit: 7 }, hostToken: 'host-token' });
    expect(loaded.room.chat).toEqual([{ from: 'Anna', player: 0, text: 'hoi', at: 1 }]);
    expect(loaded.room.banners).toEqual([banner]);
    expect(loaded.events.map((e) => e.type)).toEqual(['settlementPlaced', 'roadPlaced', 'diceRolled']);
    expect((await store.actions('BBBBB')).map((a) => a.action.type)).toEqual(['placeSettlement', 'rollDice']);

    // Een nieuw spel in dezelfde kamer ("nog een potje"): het oude actielog verdwijnt.
    store.save(room('BBBBB', { status: 'playing', updatedAt: Date.now() }), { fromSeq: 0, events: [] });
    await store.flush();
    expect(await store.actions('BBBBB')).toEqual([]);

    store.remove('BBBBB');
    await store.flush();
    expect((await store.load()).some((l) => l.room.code === 'BBBBB')).toBe(false);
    expect(await store.actions('BBBBB')).toEqual([]);
  });

  it('een volledig spel met bots overleeft een "herstart" van de server', async () => {
    let now = Date.now();
    const manager = new RoomManager({ now: () => now, store, botDelayMs: 0 });
    const human: Connection & { messages: ServerMessage[] } = {
      id: 1,
      messages: [],
      send(m) {
        this.messages.push(JSON.parse(JSON.stringify(m)));
      },
      close() {},
    };
    const send = (m: ClientMessage) => manager.handle(human, m);
    send({ type: 'create', name: 'Anna' });
    const code = [...manager.rooms.keys()][0]!;
    send({ type: 'addBot' });
    send({ type: 'addBot' });
    send({ type: 'start' });
    const r = manager.rooms.get(code)!;
    const me = r.members.find((m) => !m.bot)!.id;
    const random = createRandom(3);

    // Speel een flink stuk, "herstart" halverwege, en speel dan uit.
    const play = (mgr: RoomManager, steps: number) => {
      const rm = mgr.rooms.get(code)!;
      for (let i = 0; i < steps && rm.status === 'playing'; i++) {
        const g = rm.game!;
        if (waitingFor(g).includes(me)) {
          const action = chooseBotAction(g, me, random);
          if (action) mgr.handle(human, { type: 'action', seq: i, action });
        }
        now += 1000;
        mgr.tick();
      }
    };
    play(manager, 150);
    await store.flush();
    const snapshot = structuredClone(manager.rooms.get(code)!.game) as GameState;

    const restarted = new RoomManager({ now: () => now, store, botDelayMs: 0 });
    restarted.restore(await store.load());
    expect(restarted.rooms.get(code)!.game).toEqual(snapshot);
    restarted.handle(human, { type: 'resume', code, token: r.members.find((m) => !m.bot)!.token });
    play(restarted, 20_000);
    await store.flush();

    const final = restarted.rooms.get(code)!;
    expect(final.status).toBe('finished');

    // Het actielog in de database speelt vanaf de beginstatus exact het hele spel opnieuw af.
    const loaded = (await store.load()).find((l) => l.room.code === code)!;
    let replay = loaded.room.initialGame!;
    for (const { player, action } of await store.actions(code)) {
      const result = applyAction(replay, player, action);
      expect(result.ok).toBe(true);
      if (result.ok) replay = result.state;
    }
    expect(replay).toEqual(final.game);
    expect(loaded.events).toEqual(final.events);

    // De terugblik na afloop komt (ook na de herstart) uit het actielog in de database.
    restarted.handle(human, { type: 'review' });
    await vi.waitFor(() => expect(human.messages.some((m) => m.type === 'review')).toBe(true));
    const answer = human.messages.filter((m): m is Extract<ServerMessage, { type: 'review' }> => m.type === 'review').at(-1)!;
    expect(answer.review?.player).toBe(me);
    expect(answer.luck).toHaveLength(3);
  });
});
