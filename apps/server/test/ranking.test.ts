import { RANKING_START, type ClientMessage, type ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { buildRanking, places, RANKING_K, type GameResult } from '../src/ranking.js';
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

type Seat = GameResult['players'][number];
let at = 0;
/** Een uitslag; de volgorde van `seats` is de eindstand (de eerste wint), tenzij punten iets anders zeggen. */
const game = (...seats: (string | Partial<Seat>)[]): GameResult => ({
  code: `K${++at}`,
  at,
  players: seats.map((s, i) => {
    const seat = typeof s === 'string' ? { name: s } : s;
    return { name: seat.name ?? `Bot ${i}`, points: 10 - i, won: i === 0, ...seat } as Seat;
  }),
});
const row = (r: ReturnType<typeof buildRanking>, name: string) => r.players.find((p) => p.name === name)!;

describe('ranglijst: berekening', () => {
  it('plekken: de winnaar bovenaan, gelijke punten delen een plek, wie uitstapte onderaan', () => {
    expect(places(game('A', 'B', 'C').players)).toEqual([1, 2, 3]);
    expect(
      places([
        { name: 'A', points: 7, won: false },
        { name: 'B', points: 10, won: true },
        { name: 'C', points: 7, won: false },
        { name: 'D', points: 9, won: false, quit: true },
      ]),
    ).toEqual([2, 1, 2, 4]);
  });

  it('iedereen begint op 1000; wat de winnaar wint, verliezen de anderen', () => {
    const r = buildRanking([game('Anna', 'Bram', 'Cem', 'Dewi')]);
    expect(r.games).toBe(1);
    expect(r.players.map((p) => p.name)).toEqual(['Anna', 'Bram', 'Cem', 'Dewi']);
    expect(row(r, 'Anna').rating).toBe(RANKING_START + RANKING_K / 2);
    expect(row(r, 'Dewi').rating).toBe(RANKING_START - RANKING_K / 2);
    expect(r.players.reduce((sum, p) => sum + p.rating, 0)).toBe(4 * RANKING_START);
    expect(row(r, 'Anna')).toMatchObject({ games: 1, wins: 1 });
    expect(row(r, 'Bram')).toMatchObject({ games: 1, wins: 0 });
  });

  it('veel spelen levert niets op: wie even vaak wint als verliest, blijft rond 1000', () => {
    const results: GameResult[] = [];
    for (let i = 0; i < 40; i++) results.push(i % 2 ? game('Bram', 'Cem') : game('Cem', 'Bram'));
    results.push(game('Anna', 'Dewi'));
    const r = buildRanking(results);
    expect(row(r, 'Bram').games).toBe(40);
    expect(Math.abs(row(r, 'Bram').rating - RANKING_START)).toBeLessThan(RANKING_K);
    // Eén keer winnen zet Anna boven Bram, die veertig keer speelde.
    expect(r.players[0]!.name).toBe('Anna');
  });

  it('een sterke tegenstander verslaan levert meer op dan een zwakke', () => {
    const history: GameResult[] = [];
    // Eva wint steeds van Fenna: Eva staat hoog, Fenna laag.
    for (let i = 0; i < 10; i++) history.push(game('Eva', 'Fenna'));
    const before = buildRanking(history);
    expect(row(before, 'Eva').rating).toBeGreaterThan(RANKING_START);
    expect(row(before, 'Fenna').rating).toBeLessThan(RANKING_START);
    const vsWeak = buildRanking([...history, game('Gijs', 'Fenna')]);
    const vsStrong = buildRanking([...history, game('Hans', 'Eva')]);
    expect(row(vsStrong, 'Hans').rating - RANKING_START).toBeGreaterThan(row(vsWeak, 'Gijs').rating - RANKING_START);
  });

  it('bots tellen niet mee: winnen van bots levert niets op en bots staan er niet op', () => {
    const farm: GameResult[] = [];
    for (let i = 0; i < 30; i++) farm.push(game('Anna', { bot: 'easy' }), game('Anna', { bot: 'easy' }, { bot: 'easy' }));
    expect(buildRanking(farm)).toEqual({ players: [], games: 0 });
    // Een bot wint, Ivo wordt tweede, Jet derde: alleen Ivo boven Jet telt; niemand heeft gewonnen.
    const r = buildRanking([...farm, game({ name: 'Bot Anna', bot: 'ultra' }, 'Ivo', { bot: 'normal' }, 'Jet')]);
    expect(r.games).toBe(1);
    expect(r.players).toEqual([
      expect.objectContaining({ name: 'Ivo', rating: RANKING_START + RANKING_K / 2, games: 1, wins: 0 }),
      expect.objectContaining({ name: 'Jet', rating: RANKING_START - RANKING_K / 2, games: 1, wins: 0 }),
    ]);
    expect(r.players.some((p) => 'bot' in p)).toBe(false);
  });

  it('wie uitstapt, eindigt onderaan en wint niet, ook als de bot op zijn plek won', () => {
    const r = buildRanking([game({ name: 'Joost', quit: true }, 'Kim')]);
    expect(row(r, 'Joost')).toMatchObject({ wins: 0, rating: RANKING_START - RANKING_K / 2 });
    expect(row(r, 'Kim')).toMatchObject({ wins: 0, rating: RANKING_START + RANKING_K / 2 });
  });

  it('dezelfde naam met andere hoofdletters is dezelfde speler; de laatste schrijfwijze blijft', () => {
    const r = buildRanking([game('lisa', 'Mo'), game('Mo', 'Lisa')]);
    expect(r.players.map((p) => p.name).sort()).toEqual(['Lisa', 'Mo']);
    expect(row(r, 'Lisa').games).toBe(2);
  });

  it('een potje met maar één speler (de rest bots) of alleen bots telt niet', () => {
    expect(buildRanking([game('Kees', { bot: 'hard' }), game({ bot: 'hard' }, { bot: 'ultra' })])).toEqual({ players: [], games: 0 });
  });
});

/** Een spel van Anna en Bram met een bot, waarin de bots alles doen; wie in de opbouw 2 punten haalt, wint. */
function quickGame(settings: Partial<{ training: boolean; botLevel: 'easy' | 'ultra' }> = {}) {
  const time = { now: 1_000_000 };
  const store = new MemoryStore();
  const make = () => new RoomManager({ now: () => time.now, store, botDelayMs: 0 });
  const manager = make();
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  const [anna, bram] = [new FakeConn(), new FakeConn()];
  send(anna, { type: 'create', name: 'Anna' });
  const code = anna.last('welcome')!.code;
  send(bram, { type: 'join', code, name: 'Bram' });
  send(anna, { type: 'settings', settings: settings });
  send(anna, { type: 'addBot' });
  send(anna, { type: 'start' });
  const room = manager.rooms.get(code)!;
  room.game!.config.victoryPointsToWin = 2;
  send(anna, { type: 'away' });
  send(bram, { type: 'away' });
  for (let i = 0; i < 2000 && room.status !== 'finished'; i++) {
    time.now += 10_000;
    manager.tick();
  }
  return { time, store, make, manager, send, anna, bram, code, room };
}

describe('ranglijst: uitslagen bewaren', () => {
  it('een afgelopen potje komt op de ranglijst; de bot wordt bewaard (met zijn niveau) maar staat er niet op', async () => {
    const { manager, store, room, code } = quickGame({ botLevel: 'ultra' });
    expect(room.status).toBe('finished');
    const [result] = await store.results();
    expect(result!.code).toBe(code);
    expect(result!.players.map((p) => p.bot ?? p.name)).toEqual(room.members.map((m) => (m.bot ? 'ultra' : m.name)));
    expect(result!.players.filter((p) => p.won)).toHaveLength(1);
    const ranking = await manager.ranking();
    expect(ranking.games).toBe(1);
    expect(ranking.players.map((p) => p.name).sort()).toEqual(['Anna', 'Bram']);
  });

  it('een trainingspotje telt niet mee', async () => {
    const { store, room } = quickGame({ training: true });
    expect(room.status).toBe('finished');
    expect(await store.results()).toEqual([]);
  });

  it('wie uitstapte, staat er zelf in (als uitgestapt), niet als bot', async () => {
    const time = { now: 1_000_000 };
    const store = new MemoryStore();
    const manager = new RoomManager({ now: () => time.now, store, botDelayMs: 0 });
    const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
    const [anna, bram] = [new FakeConn(), new FakeConn()];
    send(anna, { type: 'create', name: 'Anna' });
    const code = anna.last('welcome')!.code;
    send(bram, { type: 'join', code, name: 'Bram' });
    send(anna, { type: 'start' });
    send(bram, { type: 'quit' });
    const room = manager.rooms.get(code)!;
    room.game!.config.victoryPointsToWin = 2;
    send(anna, { type: 'away' });
    for (let i = 0; i < 2000 && room.status !== 'finished'; i++) {
      time.now += 10_000;
      manager.tick();
    }
    const [result] = await store.results();
    expect(result!.players.find((p) => p.name === 'Bram')).toMatchObject({ quit: true });
    expect(result!.players.find((p) => p.name === 'Bram')!.bot).toBeUndefined();
    const ranking = await manager.ranking();
    expect(ranking.players.map((p) => p.name)).toEqual(['Anna', 'Bram']);
  });

  it('na een herstart: afgelopen kamers worden alsnog bewaard, maar niet dubbel', async () => {
    const { store, make, code } = quickGame();
    const restarted = make();
    restarted.restore(await store.load());
    restarted.restore(await store.load());
    expect((await store.results()).map((r) => r.code)).toEqual([code]);
    // Ook een kamer die afliep voordat er een ranglijst was.
    const old = new MemoryStore();
    const [loaded] = await store.load();
    const fresh = new RoomManager({ store: old });
    fresh.restore([loaded!]);
    expect((await old.results()).map((r) => r.code)).toEqual([code]);
    expect((await fresh.ranking()).games).toBe(1);
  });

  it('de ranglijst blijft een minuut staan, tenzij er op deze server een potje afloopt', async () => {
    const { manager, store, time } = quickGame();
    expect((await manager.ranking()).games).toBe(1);
    store.saveResult(game('Nina', 'Olaf'));
    expect((await manager.ranking()).games).toBe(1);
    time.now += 61_000;
    expect((await manager.ranking()).games).toBe(2);
  });
});
