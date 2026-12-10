import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ADMIN_ROOMS_PATH,
  type AdminRoom,
  type ClientMessage,
  type PushPayload,
  type PushSubscriptionData,
  type ServerMessage,
} from '@catan-online/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createKeyGate } from '../src/admin.js';
import { createApp } from '../src/app.js';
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

const KEY = 'zeven-zeemeeuwen-op-een-rij';

describe('beheersleutel', () => {
  it('zonder sleutel, of met een te korte, staat beheer uit', () => {
    expect(createKeyGate(undefined)).toBeNull();
    expect(createKeyGate('   ')).toBeNull();
    expect(createKeyGate('zeemeeu')).toBeNull(); // 7 tekens
    expect(createKeyGate(' zeemeeu ')).toBeNull(); // spaties tellen niet
    expect(createKeyGate('zeemeeuw')).not.toBeNull(); // 8 tekens
  });

  it('alleen de goede sleutel als Bearer; na te veel fouten even helemaal dicht, daarna weer open', () => {
    const clock = { t: 0 };
    const check = createKeyGate(`  ${KEY} `, {
      burst: 3,
      refillMs: 1000,
      now: () => clock.t,
    })!;
    expect(check(`Bearer ${KEY}`)).toBe('ok');
    expect(check(`bearer ${KEY}`)).toBe('ok');
    expect(check(KEY)).toBe('wrong'); // zonder "Bearer"
    // Niets meegestuurd: geen poging, telt niet mee.
    expect(check(undefined)).toBe('missing');
    expect(check('  ')).toBe('missing');
    expect(check(`Bearer ${KEY}x`)).toBe('wrong');
    expect(check('Bearer ')).toBe('wrong');
    // Drie fouten op: ook de goede sleutel wacht nu even.
    expect(check(`Bearer ${KEY}`)).toBe('locked');
    clock.t += 1000;
    expect(check(`Bearer ${KEY}`)).toBe('ok');
  });
});

function setup() {
  const time = { now: 1_000_000 };
  const store = new MemoryStore();
  const sent: { to: string; payload: PushPayload }[] = [];
  const manager = new RoomManager({
    now: () => time.now,
    botDelayMs: 0,
    store,
    notify: async (s: PushSubscriptionData, payload: PushPayload) => {
      sent.push({ to: s.endpoint, payload });
      return 'sent';
    },
  });
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  return { manager, send, store, sent, time };
}

describe('beheer in de kamers', () => {
  it('ziet alle kamers, de laatst actieve eerst, met wie er online is en wie een pincode heeft (geen tokens)', () => {
    const { manager, send, time } = setup();
    const hans = new FakeConn();
    send(hans, { type: 'create', name: 'Hans' }); // oud: zonder pincode
    const oud = hans.last('welcome')!.code;
    send(hans, { type: 'addBot' });
    send(hans, { type: 'start' });
    manager.disconnect(hans);
    time.now += 60_000;
    const anna = new FakeConn();
    send(anna, { type: 'create', name: 'Anna', pin: '1234' });
    const nieuw = anna.last('welcome')!.code;
    send(anna, { type: 'settings', settings: { name: 'Familie' } });

    const rooms = manager.adminRooms();
    expect(rooms.map((r) => r.code)).toEqual([nieuw, oud]);
    expect(rooms[0]).toEqual<AdminRoom>({
      code: nieuw,
      title: 'Familie',
      host: 'Anna',
      status: 'lobby',
      players: [{ name: 'Anna', bot: false, online: true, pin: true }],
      watchers: 0,
      turn: null,
      async: false,
      created: 1_060_000,
      at: expect.any(Number),
    });
    expect(rooms[1]).toMatchObject({
      code: oud,
      host: 'Hans',
      status: 'playing',
      turn: 0,
      created: 1_000_000,
    });
    // De beurtvolgorde is geloot; Hans is weg (niet online) en heeft geen pincode.
    expect(rooms[1]!.players).toHaveLength(2);
    expect(rooms[1]!.players).toContainEqual({
      name: 'Hans',
      bot: false,
      online: false,
      pin: false,
    });
    expect(rooms[1]!.players.find((p) => p.bot)).toMatchObject({
      online: false,
      pin: false,
    });
    expect(JSON.stringify(rooms)).not.toMatch(/token|"pin":"/);
  });

  it('stopt een kamer hard: iedereen eruit (ook kijkers), seintje aan wie weg is, weg uit de opslag', async () => {
    const { manager, send, store, sent } = setup();
    const hans = new FakeConn();
    send(hans, { type: 'create', name: 'Hans' });
    const code = hans.last('welcome')!.code;
    const anna = new FakeConn();
    send(anna, { type: 'join', code, name: 'Anna' });
    send(anna, {
      type: 'push',
      subscription: {
        endpoint: 'https://push.example.com/anna',
        keys: { p256dh: 'BPk3', auth: 'ab' },
      },
    });
    send(hans, { type: 'settings', settings: { name: 'Test' } });
    send(hans, { type: 'start' });
    manager.disconnect(anna);
    const kijker = new FakeConn();
    send(kijker, { type: 'watch', code, name: 'Oma' });

    expect(manager.adminStop(code)).toBe(true);
    expect(manager.rooms.has(code)).toBe(false);
    expect(await store.load()).toEqual([]);
    expect(hans.last('error')).toMatchObject({
      code: 'ROOM_CLOSED',
      message: 'De beheerder heeft het spel Test gestopt.',
    });
    expect(kijker.last('error')!.code).toBe('ROOM_CLOSED');
    expect(sent).toEqual([
      {
        to: 'https://push.example.com/anna',
        payload: {
          title: 'Eiland · Test',
          body: 'De beheerder heeft het spel Test gestopt.',
          url: '/',
          tag: `eiland-${code}`,
        },
      },
    ]);
    send(hans, { type: 'chat', text: 'hallo?' });
    expect(hans.last('error')!.code).toBe('NOT_IN_ROOM');
    expect(manager.adminStop(code)).toBe(false);

    // Een wachtkamer.
    const bram = new FakeConn();
    send(bram, { type: 'create', name: 'Bram' });
    expect(manager.adminStop(bram.last('welcome')!.code)).toBe(true);
    expect(bram.last('error')).toMatchObject({
      code: 'ROOM_CLOSED',
      message: 'De beheerder heeft de wachtkamer opgeheven.',
    });
  });
});

describe('beheer via http', () => {
  let app: ReturnType<typeof createApp>;
  let off: ReturnType<typeof createApp>;
  const ports: Record<string, number> = {};

  beforeAll(async () => {
    const web = mkdtempSync(join(tmpdir(), 'eiland-beheer-'));
    writeFileSync(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
    app = createApp({ webDist: web, heartbeatMs: 60_000, adminKey: KEY });
    off = createApp({ webDist: web, heartbeatMs: 60_000 });
    for (const [name, a] of [
      ['aan', app],
      ['uit', off],
    ] as const) {
      await new Promise<void>((resolve) => a.server.listen(0, '127.0.0.1', resolve));
      ports[name] = (a.server.address() as AddressInfo).port;
    }
  });
  afterAll(async () => {
    await app.close();
    await off.close();
  });

  const call = (which: 'aan' | 'uit', path: string, method = 'GET', key?: string) =>
    new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
      const headers: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
      const req = request({ host: '127.0.0.1', port: ports[which], path, method, headers }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode!, body: JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end();
    });

  it('zonder sleutel op de server: 404; met een foute sleutel: 401; met de goede: alle kamers en hard stoppen', async () => {
    expect((await call('uit', ADMIN_ROOMS_PATH, 'GET', KEY)).status).toBe(404);
    expect((await call('aan', ADMIN_ROOMS_PATH)).status).toBe(401);
    expect(await call('aan', ADMIN_ROOMS_PATH, 'GET', 'fout-fout-fout-fout')).toEqual({
      status: 401,
      body: { error: 'Die beheersleutel klopt niet.', reason: 'wrong' },
    });

    const ws = new WebSocket(`ws://127.0.0.1:${ports.aan}/ws`);
    const messages: ServerMessage[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'create', name: 'HG' }));
    for (let i = 0; i < 100 && !messages.some((m) => m.type === 'welcome'); i++) await new Promise((r) => setTimeout(r, 20));
    const code = (messages.find((m) => m.type === 'welcome') as Msg<'welcome'>).code;

    const list = await call('aan', ADMIN_ROOMS_PATH, 'GET', KEY);
    expect(list.status).toBe(200);
    expect(list.body.rooms).toEqual([expect.objectContaining({ code, host: 'HG', status: 'lobby' })]);
    expect((await call('aan', ADMIN_ROOMS_PATH, 'POST', KEY)).status).toBe(405);
    expect((await call('aan', `${ADMIN_ROOMS_PATH}/${code}`, 'GET', KEY)).status).toBe(405);
    // Zonder sleutel kan stoppen niet, en zie je niet of de kamer bestaat.
    expect((await call('aan', `${ADMIN_ROOMS_PATH}/${code}`, 'DELETE')).status).toBe(401);

    expect(await call('aan', `${ADMIN_ROOMS_PATH}/${code.toLowerCase()}`, 'DELETE', KEY)).toEqual({ status: 200, body: { ok: true } });
    for (let i = 0; i < 100 && !messages.some((m) => m.type === 'error'); i++) await new Promise((r) => setTimeout(r, 20));
    expect(messages.find((m) => m.type === 'error')).toMatchObject({
      code: 'ROOM_CLOSED',
      message: 'De beheerder heeft de wachtkamer opgeheven.',
    });
    expect((await call('aan', `${ADMIN_ROOMS_PATH}/${code}`, 'DELETE', KEY)).status).toBe(404);
    expect((await call('aan', `${ADMIN_ROOMS_PATH}/onzin!`, 'DELETE', KEY)).status).toBe(404);
    expect((await call('aan', ADMIN_ROOMS_PATH, 'GET', KEY)).body.rooms).toEqual([]);
    ws.close();
  });
});
