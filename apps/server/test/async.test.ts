import { legalActions } from '@catan-online/engine';
import type { ClientMessage, PushPayload, PushSubscriptionData, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { formatDuration, RoomManager, waitingFor, type Connection, type PushResult } from '../src/rooms.js';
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

const DAY = 24 * 3600;
const sub = (name: string): PushSubscriptionData => ({
  endpoint: `https://push.example.com/${name}`,
  keys: { p256dh: 'BPk3' + name, auth: 'a' + name },
});

function setup({ humans = 2, turnSeconds = DAY as number | null, store = new MemoryStore(), result = 'sent' as PushResult } = {}) {
  const time = { now: 1_000_000 };
  const sent: { to: string; payload: PushPayload }[] = [];
  const opts = {
    now: () => time.now,
    botDelayMs: 0,
    store,
    pushKey: 'publieke-sleutel',
    notify: async (s: PushSubscriptionData, payload: PushPayload) => {
      sent.push({ to: s.endpoint.split('/').at(-1)!, payload });
      return result;
    },
  };
  const manager = new RoomManager(opts);
  const names = ['Anna', 'Bram', 'Cem', 'Dewi', 'Eva', 'Fenna'];
  const conns = Array.from({ length: humans }, () => new FakeConn());
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna' });
  const code = conns[0]!.last('welcome')!.code;
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: names[i + 1]! }));
  send(conns[0]!, { type: 'settings', settings: { turnSeconds } });
  const room = () => manager.rooms.get(code)!;
  const you = (c: FakeConn) => c.last('room')!.room.you!;
  const connFor = (id: number) => conns.find((c) => you(c) === id)!;
  const nameOf = (c: FakeConn) => c.last('room')!.room.players.find((p) => p.id === you(c))!.name;
  return { manager, conns, send, code, room, time, connFor, nameOf, sent, opts, store };
}

describe('op je gemak spelen (offline)', () => {
  it('beurttijd tot 24 uur; het spel loopt door zonder iemand online en wie weg is krijgt geen bot', () => {
    const { manager, conns, send, room, time } = setup({ humans: 5 });
    send(conns[0]!, { type: 'start' });
    const game = room().game!;
    expect(game.board.hexes).toHaveLength(30); // 5 spelers: groot bord…
    expect(game.config.buildPhase).toBe(false); // …maar geen bouwronde (die zou elke beurt op iedereen wachten)
    const timer = conns[0]!.last('game')!.timer!;
    expect(timer.deadline - timer.serverTime).toBe(DAY * 1000);

    for (const c of conns) manager.disconnect(c);
    time.now += 6 * 3600_000; // zes uur later: nog steeds niemand vervangen, spel niet gepauzeerd
    manager.tick();
    expect(room().paused).toBe(false);
    expect(room().game!.version).toBe(game.version);

    time.now += 18 * 3600_000 + 1000; // de dag is om: standaardzet
    manager.tick();
    expect(room().game!.version).toBeGreaterThan(game.version);
  });

  it('vrij gekozen beurttijd: 15 minuten is op je gemak, 5 minuten samen online', () => {
    const slow = setup({ turnSeconds: 15 * 60 });
    slow.send(slow.conns[0]!, { type: 'start' });
    const timer = slow.conns[0]!.last('game')!.timer!;
    expect(timer.deadline - timer.serverTime).toBe(15 * 60_000);
    const version = slow.room().game!.version;
    for (const c of slow.conns) slow.manager.disconnect(c);
    slow.time.now += 10 * 60_000;
    slow.manager.tick();
    expect(slow.room().paused).toBe(false);
    expect(slow.room().game!.version).toBe(version); // niemand vervangen na 10 minuten weg
    slow.time.now += 5 * 60_000 + 1000;
    slow.manager.tick();
    expect(slow.room().game!.version).toBeGreaterThan(version); // de tijd is om: de bot doet de zet

    const quick = setup({ turnSeconds: 5 * 60 });
    quick.send(quick.conns[0]!, { type: 'start' });
    for (const c of quick.conns) quick.manager.disconnect(c);
    quick.time.now += 60_000;
    quick.manager.tick();
    expect(quick.room().paused).toBe(true); // samen online: niemand meer verbonden → pauze
  });

  it('wie twee beurten achter elkaar de tijd laat verlopen, krijgt (pas dan) een invaller', () => {
    const { manager, conns, send, room, time } = setup();
    send(conns[0]!, { type: 'start' });
    for (const c of conns) manager.disconnect(c);
    const member = (id: number) => room().members.find((m) => m.id === id)!;
    const first = room().game!.currentPlayer;
    time.now += DAY * 1000 + 1000;
    manager.tick(); // één verlopen beurt (dorp én weg door de bot): nog geen invaller
    expect(member(first).timeouts).toBe(1);
    expect(member(first).away).toBe(false);
    const second = room().game!.currentPlayer;
    expect(second).not.toBe(first);
    // In de opbouw is de tweede speler twee keer na elkaar aan de beurt.
    for (let i = 0; i < 2; i++) {
      time.now += DAY * 1000 + 1000;
      manager.tick();
    }
    expect(member(second).away).toBe(true);
    expect(member(first).away).toBe(false);
  });

  it('de deadline overleeft een herstart (geen extra tijd)', async () => {
    const store = new MemoryStore();
    const { send, conns, room, time } = setup({ store });
    send(conns[0]!, { type: 'start' });
    const deadline = room().deadline!;
    time.now += 5 * 3600_000;
    const restarted = new RoomManager({ now: () => time.now, store });
    restarted.restore(await store.load());
    expect(restarted.rooms.get(room().code)!.deadline).toBe(deadline);
    expect(restarted.rooms.get(room().code)!.clock).toEqual(room().clock);
  });

  it('in de lobby blijven plekken en de kamer lang bewaard', () => {
    const { manager, conns, send, room, time, code } = setup();
    manager.disconnect(conns[1]!);
    time.now += 3 * 3600_000;
    manager.sweep();
    expect(room().members).toHaveLength(2);
    manager.disconnect(conns[0]!);
    time.now += 10 * DAY * 1000;
    manager.sweep();
    expect(manager.rooms.has(code)).toBe(true);
    time.now += 12 * DAY * 1000;
    manager.sweep();
    expect(manager.rooms.has(code)).toBe(false);
    void send;
  });

  it('formatDuration', () => {
    expect(formatDuration(DAY * 1000)).toBe('nog 24 uur');
    expect(formatDuration(90 * 60_000)).toBe('nog 2 uur');
    expect(formatDuration(59 * 60_000)).toBe('nog 59 minuten');
    expect(formatDuration(1)).toBe('nog 1 minuut');
  });
});

describe('seintjes (pushmeldingen)', () => {
  it('wie aan zet is en niet online, krijgt één seintje per beurt; wie online is niet', async () => {
    const { manager, conns, send, room, connFor, nameOf, sent, code } = setup();
    expect(conns[0]!.last('welcome')!.pushKey).toBe('publieke-sleutel');
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    expect(sent).toEqual([]); // de eerste speler is online

    const first = room().game!.currentPlayer;
    const second = 1 - first;
    manager.disconnect(connFor(second));
    const play = (p: number) => {
      const legal = legalActions(room().game!, p);
      send(connFor(p), { type: 'action', seq: 1, action: legal[0]! });
    };
    play(first); // dorp
    expect(sent).toEqual([]);
    play(first); // weg → de ander is aan de beurt
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(room().members.find((m) => m.id === second)!.name);
    expect(sent[0]!.payload).toEqual({
      title: `Eiland · kamer ${code}`,
      body: 'Jij mag je dorp en weg plaatsen. Je hebt nog 24 uur.',
      url: `/?kamer=${code}`,
      tag: `eiland-${code}`,
    });
    // Niet nog eens bij dezelfde beurt.
    manager.tick();
    expect(sent).toHaveLength(1);
  });

  it('na afloop krijgt wie weg is de uitslag; uitzetten en verlopen abonnementen werken', async () => {
    const { manager, conns, send, room, connFor, nameOf, sent } = setup({ result: 'gone' });
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const second = 1 - first;
    manager.disconnect(connFor(second));
    const legal = () => legalActions(room().game!, first);
    send(connFor(first), { type: 'action', seq: 1, action: legal()[0]! });
    send(connFor(first), { type: 'action', seq: 2, action: legal()[0]! });
    expect(sent).toHaveLength(1);
    await Promise.resolve();
    await Promise.resolve();
    // De pushdienst zei "bestaat niet meer": abonnement vergeten.
    expect(room().members.find((m) => m.id === second)!.push).toBeNull();

    // Uitzetten via het protocol.
    send(connFor(first), { type: 'push', subscription: null });
    expect(room().members.find((m) => m.id === first)!.push).toBeNull();
  });

  it('alleen bij spellen op je gemak', () => {
    const { manager, conns, send, room, connFor, nameOf, sent } = setup({ turnSeconds: 120 });
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    manager.disconnect(connFor(1 - first));
    for (let i = 0; i < 2; i++) send(connFor(first), { type: 'action', seq: i, action: legalActions(room().game!, first)[0]! });
    expect(waitingFor(room().game!)).toEqual([1 - first]);
    expect(sent).toEqual([]);
  });

  it('toeschouwers kunnen geen seintjes aanzetten', () => {
    const { conns, send, code } = setup();
    send(conns[0]!, { type: 'start' });
    const kijker = new FakeConn();
    send(kijker, { type: 'join', code, name: 'Kijker' });
    send(kijker, { type: 'push', subscription: sub('kijker') });
    expect(kijker.last('error')!.code).toBe('NOT_IN_ROOM');
  });
});
