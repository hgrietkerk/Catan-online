import { MAX_LIVE_GAMES, type ClientMessage, type ServerMessage } from '@catan-online/protocol';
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
  const time = { now: 1_000_000 };
  const store = new MemoryStore();
  const manager = new RoomManager({ now: () => time.now, store, botDelayMs: 0 });
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  const hans = new FakeConn();
  send(hans, { type: 'create', name: 'Hans', pin: '1234' });
  const code = hans.last('welcome')!.code;
  const anna = new FakeConn();
  send(anna, { type: 'join', code, name: 'Anna', pin: '4321' });
  const bram = new FakeConn();
  send(bram, { type: 'join', code, name: 'Bram', pin: '5555' });
  return { manager, send, store, time, hans, anna, bram, code, room: () => manager.rooms.get(code)! };
}

describe('uit het spel stappen', () => {
  it('een bot neemt de plek voorgoed over; terugkomen kan niet meer en het spel staat niet meer in je lijst', async () => {
    const { manager, send, store, hans, anna, code, room } = setup();
    send(hans, { type: 'start' });
    const token = anna.last('welcome')!.token!;
    const seat = anna.last('room')!.room.you!;

    send(anna, { type: 'quit' });
    const annaNow = room().member(seat)!;
    expect(annaNow).toMatchObject({ name: 'Anna', bot: true, conn: null, pin: undefined });
    expect(annaNow.token).not.toBe(token);
    // Iedereen ziet een bot op Anna's plek, en een regel in de chat.
    const seen = hans.last('room')!.room.players.find((p) => p.id === seat)!;
    expect(seen).toMatchObject({ name: 'Anna', bot: true, connected: true, pin: false });
    expect(hans.last('chat')!.messages).toEqual([
      { from: 'Eiland', player: null, text: 'Anna is uit het spel gestapt. Een bot speelt verder.', at: expect.any(Number) },
    ]);
    // Weg uit de kamer: geen berichten meer, en terug met de oude sleutel of pincode lukt niet.
    send(anna, { type: 'chat', text: 'hoi' });
    expect(anna.last('error')!.code).toBe('NOT_IN_ROOM');
    const again = new FakeConn();
    send(again, { type: 'resume', code, token });
    expect(again.last('error')!.code).toBe('INVALID_SESSION');
    expect(manager.gamesForSeats([{ code, token }])).toEqual([]);
    expect(manager.findGames('Anna', '4321')).toMatchObject({ reason: 'wrong' });
    expect(manager.claim(code, 'Anna', '4321')).toMatchObject({ reason: 'unknown' });
    // Ook na een herstart is het een bot.
    await store.flush();
    const saved = (await store.load())[0]!.room.members.find((m) => m.id === seat)!;
    expect(saved).toMatchObject({ name: 'Anna', bot: true });
    expect(saved.pin).toBeUndefined();
  });

  it('de bot speelt de beurten van wie uitstapte', () => {
    const { send, hans, anna, bram, room, manager } = setup();
    send(hans, { type: 'start' });
    const seat = anna.last('room')!.room.you!;
    send(anna, { type: 'quit' });
    // Hans en Bram laten ook de bot spelen, zodat het spel vanzelf doorloopt.
    send(hans, { type: 'botMode', mode: 'all' });
    send(bram, { type: 'botMode', mode: 'all' });
    let annaMoves = 0;
    for (let i = 0; i < 40; i++) {
      const before = room().game!;
      manager.tick();
      if (before.currentPlayer === seat && room().game!.version > before.version) annaMoves++;
    }
    expect(annaMoves).toBeGreaterThan(0);
  });

  it('de host kan niet uitstappen; in de wachtkamer en als toeschouwer ook niet', () => {
    const { send, hans, anna, code, room } = setup();
    send(anna, { type: 'quit' });
    expect(anna.last('error')!.code).toBe('GAME_NOT_STARTED');
    send(hans, { type: 'start' });
    send(hans, { type: 'quit' });
    expect(hans.last('error')).toMatchObject({ code: 'INVALID_MESSAGE', message: 'De host kan niet uitstappen, wel het spel voor iedereen stoppen.' });
    expect(room().members.every((m) => !m.bot)).toBe(true);
    const kijker = new FakeConn();
    send(kijker, { type: 'watch', code });
    send(kijker, { type: 'quit' });
    expect(kijker.last('error')!.code).toBe('SPECTATOR');
  });
});

describe('meekijken vanaf het startscherm', () => {
  it('in een lopend spel kijk je mee als toeschouwer, met je naam in de chat', () => {
    const { send, hans, code } = setup();
    send(hans, { type: 'start' });
    const kijker = new FakeConn();
    send(kijker, { type: 'watch', code, name: 'Oma' });
    expect(kijker.last('welcome')!.token).toBeNull();
    expect(kijker.last('room')!.room).toMatchObject({ you: null, spectators: 1 });
    expect(kijker.last('game')!.legal).toEqual([]);
    send(kijker, { type: 'chat', text: 'Succes!' });
    expect(hans.last('chat')!.messages[0]).toEqual({ from: 'Oma', player: null, text: 'Succes!', at: expect.any(Number), watcher: true });
    // Een speler krijgt dat kenmerk niet.
    send(hans, { type: 'chat', text: 'Dank je!' });
    expect(hans.last('chat')!.messages[0]).not.toHaveProperty('watcher');
    const naamloos = new FakeConn();
    send(naamloos, { type: 'watch', code });
    send(naamloos, { type: 'chat', text: 'Hoi' });
    expect(hans.last('chat')!.messages[0]).toMatchObject({ from: 'Toeschouwer', text: 'Hoi', watcher: true });
  });

  it('nooit meedoen: in de wachtkamer kan meekijken niet, en een onbekende kamer geeft een fout', () => {
    const { send, code, room } = setup();
    const kijker = new FakeConn();
    send(kijker, { type: 'watch', code, name: 'Oma' });
    expect(kijker.last('error')).toMatchObject({ code: 'GAME_NOT_STARTED' });
    expect(room().members).toHaveLength(3);
    expect(room().spectators.size).toBe(0);
    send(kijker, { type: 'watch', code: 'ZZZZZ' });
    expect(kijker.last('error')!.code).toBe('ROOM_NOT_FOUND');
  });
});

describe('lopende spellen voor het startscherm', () => {
  it('alleen spellen die bezig zijn, met namen, zichtbare punten en wie aan zet is; de laatst actieve eerst', () => {
    const { manager, send, time, hans, code, room } = setup();
    send(hans, { type: 'settings', settings: { name: 'Familie', turnSeconds: 86_400 } });
    send(hans, { type: 'start' });
    const kijker = new FakeConn();
    send(kijker, { type: 'watch', code });

    // Een tweede spel, later actief; en een wachtkamer die niet meetelt.
    time.now += 5_000;
    const eva = new FakeConn();
    send(eva, { type: 'create', name: 'Eva' });
    send(eva, { type: 'addBot' });
    send(eva, { type: 'start' });
    const evaCode = eva.last('welcome')!.code;
    const lobby = new FakeConn();
    send(lobby, { type: 'create', name: 'Fenna' });

    const games = manager.liveGames();
    expect(games.map((g) => g.code)).toEqual([evaCode, code]);
    const names = room().members.slice().sort((a, b) => a.id - b.id).map((m) => m.name);
    expect(games[1]).toEqual({
      code,
      title: 'Familie',
      host: 'Hans',
      players: names.map((name) => ({ name, bot: false, points: 0 })),
      current: room().game!.currentPlayer,
      turn: 0,
      async: true,
      watchers: 1,
      at: expect.any(Number),
    });
    expect(games[0]).toMatchObject({ async: false, watchers: 0 });
    // Zonder eigen naam: de host, zodat het startscherm "Spel van Eva" kan tonen in plaats van de code.
    expect(games[0]!.title).toBeUndefined();
    expect(games[0]!.host).toBe('Eva');
    expect(games[0]!.players.filter((p) => p.bot)).toHaveLength(1);
  });

  it('hooguit een vast aantal', () => {
    const manager = new RoomManager({ botDelayMs: 0 });
    for (let i = 0; i < MAX_LIVE_GAMES + 3; i++) {
      const c = new FakeConn();
      manager.handle(c, { type: 'create', name: `Speler ${i}` });
      manager.handle(c, { type: 'addBot' });
      manager.handle(c, { type: 'start' });
    }
    expect(manager.liveGames()).toHaveLength(MAX_LIVE_GAMES);
  });
});
