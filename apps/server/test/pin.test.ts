import { cleanSeatKeys, MAX_SEAT_LOOKUP, PIN_FREE_TRIES, PIN_RETRY_MS, parseClientMessage, type ClientMessage, type ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { hashPin, randomPin, verifyPin } from '../src/pin.js';
import { RoomManager, type Connection } from '../src/rooms.js';
import { MemoryStore } from '../src/store.js';

type Msg<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

let nextId = 1;
class FakeConn implements Connection {
  readonly id = nextId++;
  messages: ServerMessage[] = [];
  closed = false;
  send(m: ServerMessage) {
    this.messages.push(JSON.parse(JSON.stringify(m)));
  }
  close() {
    this.closed = true;
  }
  last<T extends ServerMessage['type']>(type: T): Msg<T> | undefined {
    return this.messages.filter((m): m is Msg<T> => m.type === type).at(-1);
  }
}

function setup(options: { now?: () => number; store?: MemoryStore } = {}) {
  const manager = new RoomManager(options);
  const anna = new FakeConn();
  const bram = new FakeConn();
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(anna, { type: 'create', name: 'Anna', pin: '1234' });
  const code = anna.last('welcome')!.code;
  send(bram, { type: 'join', code, name: 'Bram', pin: '0042' });
  return { manager, anna, bram, send, code, room: () => manager.rooms.get(code)! };
}

describe('pincode: hash', () => {
  it('bewaart geen leesbare pincode en herkent alleen de goede', () => {
    const hash = hashPin('1234');
    expect(hash).not.toContain('1234');
    expect(hashPin('1234')).not.toBe(hash); // eigen zout
    expect(verifyPin('1234', hash)).toBe(true);
    expect(verifyPin('1235', hash)).toBe(false);
    expect(verifyPin('1234', undefined)).toBe(false);
    expect(verifyPin('1234', 'onzin')).toBe(false);
    expect(randomPin()).toMatch(/^[0-9]{4}$/);
  });
});

describe('pincode: protocol', () => {
  it('pincode bij aanmelden is optioneel, maar als hij er is precies 4 cijfers', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'create', name: 'Anna', pin: '0123' }))).toEqual({ type: 'create', name: 'Anna', pin: '0123' });
    expect(parseClientMessage(JSON.stringify({ type: 'join', code: 'ABCDE', name: 'Anna' }))).toEqual({ type: 'join', code: 'ABCDE', name: 'Anna' });
    for (const pin of ['123', '12345', 'abcd', 1234, '12 3']) {
      expect(parseClientMessage(JSON.stringify({ type: 'join', code: 'ABCDE', name: 'Anna', pin }))).toBeNull();
      expect(parseClientMessage(JSON.stringify({ type: 'setPin', pin }))).toBeNull();
    }
    expect(parseClientMessage(JSON.stringify({ type: 'setPin', pin: '9999' }))).toEqual({ type: 'setPin', pin: '9999' });
    expect(parseClientMessage(JSON.stringify({ type: 'resetPin', player: 1 }))).toEqual({ type: 'resetPin', player: 1 });
  });
});

describe('pincode: je plek terugnemen', () => {
  it('met naam (hoofdletters maken niet uit) en de goede pincode krijg je je token', () => {
    const { manager, bram, code } = setup();
    const token = bram.last('welcome')!.token;
    expect(manager.claim(code, '  bram ', '0042')).toEqual({ token });
    expect(manager.claim(code, 'Bram', '1234')).toMatchObject({ reason: 'wrong', left: PIN_FREE_TRIES - 1 });
    expect(manager.claim(code, 'Cem', '0042')).toMatchObject({ reason: 'unknown' });
    expect(manager.claim('ZZZZZ', 'Bram', '0042')).toMatchObject({ reason: 'not-found' });
  });

  it('spelerslijst en uitnodiging laten zien wie een pincode heeft', () => {
    const { manager, anna, send, code } = setup();
    const zonder = new FakeConn();
    send(zonder, { type: 'join', code, name: 'Cem' });
    send(anna, { type: 'addBot' });
    expect(anna.last('room')!.room.players.map((p) => [p.name, p.pin])).toEqual([
      ['Anna', true],
      ['Bram', true],
      ['Cem', false],
      ['Bot Ada', false],
    ]);
    expect(manager.preview(code)!.players.map((p) => p.pin)).toEqual([true, true, false, false]);
    expect(manager.claim(code, 'Cem', '1234')).toMatchObject({ reason: 'no-pin' });
    expect(manager.claim(code, 'Bot Ada', '1234')).toMatchObject({ reason: 'unknown' });
  });

  it('10 foute pogingen mogen; daarna 5 minuten wachten per poging, tot het lukt', () => {
    let now = 1_000_000;
    const { manager, bram, code } = setup({ now: () => now });
    const token = bram.last('welcome')!.token;
    for (let i = 1; i < PIN_FREE_TRIES; i++) {
      expect(manager.claim(code, 'Bram', '9999')).toMatchObject({ reason: 'wrong', left: PIN_FREE_TRIES - i });
    }
    // De tiende foute: nu moet je wachten.
    expect(manager.claim(code, 'Bram', '9999')).toMatchObject({ reason: 'wrong', left: 0, retryIn: PIN_RETRY_MS });
    // Zelfs met de goede pincode: eerst wachten.
    now += PIN_RETRY_MS - 1000;
    expect(manager.claim(code, 'Bram', '0042')).toMatchObject({ reason: 'locked', retryIn: 1000 });
    now += 1000;
    expect(manager.claim(code, 'Bram', '9999')).toMatchObject({ reason: 'wrong', left: 0, retryIn: PIN_RETRY_MS });
    expect(manager.claim(code, 'Bram', '0042')).toMatchObject({ reason: 'locked' });
    now += PIN_RETRY_MS;
    expect(manager.claim(code, 'Bram', '0042')).toEqual({ token });
    // Gelukt: weer 10 vrije pogingen.
    expect(manager.claim(code, 'Bram', '9999')).toMatchObject({ reason: 'wrong', left: PIN_FREE_TRIES - 1 });
  });

  it('het teruggenomen token hervat de plek (ook tijdens het spel); de oude verbinding wordt netjes afgemeld', () => {
    const { manager, anna, bram, send, code, room } = setup();
    send(anna, { type: 'start' });
    const result = manager.claim(code, 'Bram', '0042');
    if (!('token' in result)) throw new Error('geen token');
    const elders = new FakeConn();
    send(elders, { type: 'resume', code, token: result.token });
    expect(elders.last('room')!.room.you).toBe(room().members.find((m) => m.name === 'Bram')!.id);
    expect(elders.last('game')).toBeDefined();
    expect(bram.last('error')!.code).toBe('SESSION_REPLACED');
  });

  it('pincode, foute pogingen en hash overleven een herstart (de pincode zelf staat nergens)', async () => {
    let now = 5_000_000;
    const store = new MemoryStore();
    const { manager, code } = setup({ now: () => now, store });
    for (let i = 0; i < PIN_FREE_TRIES; i++) manager.claim(code, 'Bram', '9999');
    const loaded = await store.load();
    expect(JSON.stringify(loaded)).not.toMatch(/"0042"|"1234"/);
    const fresh = new RoomManager({ now: () => now, store });
    fresh.restore(loaded);
    expect(fresh.claim(code, 'Bram', '0042')).toMatchObject({ reason: 'locked' });
    now += PIN_RETRY_MS;
    expect(fresh.claim(code, 'Bram', '0042')).toHaveProperty('token');
    expect(fresh.claim(code, 'Anna', '1234')).toHaveProperty('token');
  });
});

describe('pincode: instellen en een nieuwe maken', () => {
  it('je eigen pincode instellen of wijzigen', () => {
    const { manager, anna, bram, send, code } = setup();
    const zonder = new FakeConn();
    send(zonder, { type: 'join', code, name: 'Cem' });
    send(zonder, { type: 'setPin', pin: '7777' });
    expect(zonder.last('pinSaved')).toBeDefined();
    expect(anna.last('room')!.room.players.find((p) => p.name === 'Cem')!.pin).toBe(true);
    expect(manager.claim(code, 'Cem', '7777')).toHaveProperty('token');
    send(bram, { type: 'setPin', pin: '1111' });
    expect(manager.claim(code, 'Bram', '0042')).toMatchObject({ reason: 'wrong' });
    expect(manager.claim(code, 'Bram', '1111')).toHaveProperty('token');
    // Toeschouwers hebben geen plek en dus geen pincode.
    send(anna, { type: 'start' });
    const kijker = new FakeConn();
    send(kijker, { type: 'join', code, name: 'Kijker' });
    send(kijker, { type: 'setPin', pin: '1234' });
    expect(kijker.last('error')!.code).toBe('NOT_IN_ROOM');
  });

  it('de host maakt een nieuwe pincode (ook tijdens het spel); alleen de host ziet hem', () => {
    const { manager, anna, bram, send, code, room } = setup();
    send(anna, { type: 'start' });
    for (let i = 0; i < PIN_FREE_TRIES; i++) manager.claim(code, 'Bram', '9999');
    const bramId = room().members.find((m) => m.name === 'Bram')!.id;
    const annaId = room().members.find((m) => m.name === 'Anna')!.id;

    send(bram, { type: 'resetPin', player: annaId });
    expect(bram.last('error')!.code).toBe('NOT_HOST');
    send(anna, { type: 'resetPin', player: annaId });
    expect(anna.last('error')!.code).toBe('INVALID_MESSAGE');

    send(anna, { type: 'resetPin', player: bramId });
    const issued = anna.last('pinIssued')!;
    expect(issued).toEqual({ type: 'pinIssued', player: bramId, pin: expect.stringMatching(/^[0-9]{4}$/) });
    expect(bram.last('pinIssued')).toBeUndefined();
    // Nieuwe pincode: de oude telt niet meer en de wachttijd is voorbij.
    expect(manager.claim(code, 'Bram', issued.pin)).toHaveProperty('token');
    if (issued.pin !== '0042') expect(manager.claim(code, 'Bram', '0042')).toMatchObject({ reason: 'wrong' });
  });
});

describe('pincode: al je spellen ophalen met naam en pincode', () => {
  /** Twee kamers met Bram (pincode 0042), plus een kamer met een andere Bram. */
  function twoRooms(now: () => number = () => 1_000_000) {
    const store = new MemoryStore();
    const first = setup({ now, store });
    const { manager, send } = first;
    const cem = new FakeConn();
    send(cem, { type: 'create', name: 'Cem', pin: '5555' });
    const second = cem.last('welcome')!.code;
    const bram2 = new FakeConn();
    send(bram2, { type: 'join', code: second, name: 'BRAM', pin: '0042' });
    const ander = new FakeConn();
    send(ander, { type: 'create', name: 'Bram', pin: '7777' });
    return { ...first, second, third: ander.last('welcome')!.code, cem, bram2, store };
  }

  it('vindt elke kamer waar je met die naam en pincode zit (hoofdletters maken niet uit), met je token', () => {
    const { manager, bram, bram2, code, second, send, anna } = twoRooms();
    send(anna, { type: 'start' });
    const result = manager.findGames(' bram ', '0042');
    if (!('games' in result)) throw new Error(result.error);
    expect(result.locked).toBeUndefined();
    const byCode = Object.fromEntries(result.games.map((g) => [g.code, g]));
    expect(Object.keys(byCode).sort()).toEqual([code, second].sort());
    expect(byCode[code]).toMatchObject({ token: bram.last('welcome')!.token, status: 'playing', name: 'Bram', others: ['Anna'], turn: 0 });
    expect(byCode[second]).toMatchObject({ token: bram2.last('welcome')!.token, status: 'lobby', name: 'BRAM', others: ['Cem'], turn: null, yourTurn: false });
    // De andere Bram (pincode 7777) staat er niet bij, en omgekeerd.
    const other = manager.findGames('Bram', '7777');
    expect('games' in other && other.games.map((g) => g.name)).toEqual(['Bram']);
    expect('games' in other && other.games[0]!.code).not.toBe(code);
  });

  it('zegt of jij aan zet bent', () => {
    const { manager, send, anna, code, room } = twoRooms();
    send(anna, { type: 'start' });
    const game = room().game!;
    const bramId = room().members.find((m) => m.name === 'Bram')!.id;
    const result = manager.findGames('Bram', '0042');
    if (!('games' in result)) throw new Error(result.error);
    expect(result.games.find((g) => g.code === code)!.yourTurn).toBe(game.currentPlayer === bramId);
  });

  it('niets gevonden: één antwoord, of de naam nu bestaat of niet; bots en afgelopen spellen tellen niet mee', () => {
    const { manager, send, anna } = twoRooms();
    expect(manager.findGames('Bram', '1111')).toEqual({ error: 'Geen spellen gevonden met die naam en pincode.', reason: 'wrong' });
    expect(manager.findGames('Niemand', '0042')).toEqual({ error: 'Geen spellen gevonden met die naam en pincode.', reason: 'wrong' });
    expect(manager.findGames('', '0042')).toMatchObject({ reason: 'invalid' });
    send(anna, { type: 'addBot' });
    expect(manager.findGames('Bot Ada', '0042')).toMatchObject({ reason: 'wrong' });
    // Een spel zonder pincode vind je zo niet terug.
    const zonder = new FakeConn();
    send(zonder, { type: 'create', name: 'Dewi' });
    expect(manager.findGames('Dewi', '0000')).toMatchObject({ reason: 'wrong' });
  });

  it('zonder treffer telt het als foute poging voor elke plek met die naam; na 10 zit alles op slot', () => {
    let now = 1_000_000;
    const { manager, code, second, third } = twoRooms(() => now);
    for (let i = 0; i < PIN_FREE_TRIES; i++) expect(manager.findGames('Bram', '9999')).toMatchObject({ reason: 'wrong' });
    expect(manager.findGames('Bram', '0042')).toMatchObject({ reason: 'locked', retryIn: PIN_RETRY_MS });
    // Ook het terugnemen van één plek zit op slot: dezelfde teller.
    for (const c of [code, second, third]) expect(manager.claim(c, 'Bram', '0042')).toMatchObject({ reason: 'locked' });
    now += PIN_RETRY_MS;
    const result = manager.findGames('Bram', '0042');
    expect('games' in result && result.games.length).toBe(2);
    // Gelukt: die plekken hebben weer 10 vrije pogingen; de andere Bram nog niet.
    expect(manager.claim(code, 'Bram', '9999')).toMatchObject({ reason: 'wrong', left: PIN_FREE_TRIES - 1 });
    expect(manager.claim(third, 'Bram', '9999')).toMatchObject({ reason: 'wrong', left: 0 });
  });

  it('met een treffer telt het niet als fout voor je andere plekken; een plek op slot wordt niet geprobeerd', () => {
    let now = 1_000_000;
    const { manager, third } = twoRooms(() => now);
    // De andere Bram (7777) haalt zijn spel op: dat telt niet tegen de plekken met 0042.
    for (let i = 0; i < 20; i++) expect('games' in manager.findGames('Bram', '7777')).toBe(true);
    const ok = manager.findGames('Bram', '0042');
    expect('games' in ok && ok.games.length).toBe(2);
    // De plek met 7777 op slot zetten via die kamer; daarna haalt 0042 nog steeds zijn twee spellen op, met een seintje.
    for (let i = 0; i < PIN_FREE_TRIES; i++) manager.claim(third, 'Bram', '0000');
    const result = manager.findGames('Bram', '0042');
    expect(result).toMatchObject({ locked: 1 });
    expect('games' in result && result.games.length).toBe(2);
    // Op slot: ook met de goede pincode niet, tot de wachttijd voorbij is.
    expect(manager.findGames('Bram', '7777')).toMatchObject({ reason: 'wrong' });
    now += PIN_RETRY_MS;
    expect('games' in manager.findGames('Bram', '7777')).toBe(true);
  });
});

describe('je kamers bijwerken met de bewaarde plekken (zonder pincode)', () => {
  it('per plek hoe het ervoor staat, in dezelfde volgorde; onbekend of bot valt weg, afgelopen blijft', () => {
    const { manager, anna, bram, send, code } = setup();
    const cem = new FakeConn();
    send(cem, { type: 'create', name: 'Cem', pin: '5555' });
    const tweede = cem.last('welcome')!.code;
    send(anna, { type: 'start' });
    const seats = [
      { code: tweede, token: cem.last('welcome')!.token! },
      { code, token: bram.last('welcome')!.token! },
      { code, token: 'x'.repeat(32) },
      { code: 'ZZZZZ', token: 'y'.repeat(32) },
    ];
    expect(manager.gamesForSeats(seats).map((g) => [g.code, g.name, g.status])).toEqual([
      [tweede, 'Cem', 'lobby'],
      [code, 'Bram', 'playing'],
    ]);
    // Geen pincode nodig, en het telt niet als foute poging.
    expect(manager.claim(code, 'Bram', '0042')).toHaveProperty('token');
    manager.rooms.get(code)!.status = 'finished';
    expect(manager.gamesForSeats(seats).map((g) => [g.code, g.status])).toEqual([
      [tweede, 'lobby'],
      [code, 'finished'],
    ]);
    // Met naam en pincode (nieuw apparaat) alleen wat nog loopt.
    expect(manager.findGames('Bram', '0042')).toMatchObject({ reason: 'wrong' });
  });

  it('meldt welke plekken niet meer bestaan (kamer weg of plek kwijt), maar niet een afgelopen spel', () => {
    const { manager, anna, bram, send, code } = setup();
    send(anna, { type: 'start' });
    const seats = [
      { code, token: bram.last('welcome')!.token! },
      { code, token: 'x'.repeat(32) },
      { code: 'ZZZZZ', token: 'y'.repeat(32) },
    ];
    expect(manager.goneSeats(seats)).toEqual([code, 'ZZZZZ']);
    // Een afgelopen spel is niet verdwenen: dan kun je de uitslag nog zien.
    manager.rooms.get(code)!.status = 'finished';
    expect(manager.goneSeats(seats.slice(0, 1))).toEqual([]);
    // Uit het spel gestapt (een bot nam de plek over): wel verdwenen.
    manager.rooms.get(code)!.status = 'playing';
    send(bram, { type: 'quit' });
    expect(manager.goneSeats(seats.slice(0, 1))).toEqual([code]);
  });

  it('de lijst wordt streng gecontroleerd', () => {
    const token = 'a'.repeat(32);
    expect(cleanSeatKeys([{ code: 'k7m2p', token }])).toEqual([{ code: 'K7M2P', token }]);
    expect(cleanSeatKeys([])).toEqual([]);
    for (const bad of [null, 'K7M2P', [{ code: 'K7M2P' }], [{ code: 'K7M2P', token: 'kort' }], [{ code: 'IIIII', token }], [{ code: 'K7M2P', token: 'a b'.repeat(8) }]]) {
      expect(cleanSeatKeys(bad)).toBeNull();
    }
    expect(cleanSeatKeys(Array.from({ length: MAX_SEAT_LOOKUP + 1 }, () => ({ code: 'K7M2P', token })))).toBeNull();
  });
});
