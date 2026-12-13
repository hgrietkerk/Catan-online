import { chooseBotAction, createRandom, mustDiscard, STANDARD_GRAPH, type GameState } from '@catan-online/engine';
import { DEFAULT_SETTINGS, type ClientMessage, type RoomSettings, type ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { restoredSettings, RoomManager, waitingFor, type Connection } from '../src/rooms.js';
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

/** Klok die we zelf vooruit zetten. */
function clock(start = 1_000_000) {
  const c = { now: start, advance: (ms: number) => (c.now += ms) };
  return c;
}

function setup({ humans = 2, bots = 0, turnSeconds = 60 as number | null, store = new MemoryStore(), time = clock() } = {}) {
  const manager = new RoomManager({ now: () => time.now, store, botDelayMs: 0, autopilotGraceMs: 30_000 });
  const conns = Array.from({ length: humans }, () => new FakeConn());
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna' });
  const code = conns[0]!.last('welcome')!.code;
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: ['Bram', 'Cem', 'Dewi'][i]! }));
  for (let i = 0; i < bots; i++) send(conns[0]!, { type: 'addBot' });
  send(conns[0]!, { type: 'settings', settings: { turnSeconds } });
  return { manager, conns, send, code, store, time, room: () => manager.rooms.get(code)! };
}

const connFor = (conns: FakeConn[], id: number) => conns.find((c) => c.last('room')!.room.you === id);

describe('lobby: instellingen en bots', () => {
  it('de host stelt de beurttijd in en voegt bots toe of verwijdert ze', () => {
    const { conns, send } = setup({ humans: 2, bots: 2, turnSeconds: 90 });
    const room = conns[1]!.last('room')!.room;
    expect(room.settings).toEqual({ turnSeconds: 90, playerCount: null, victoryPoints: 10, discardLimit: 7, botLevel: 'normal', botSpeed: 'normal', chatFilter: true, training: false });
    expect(room.players.map((p) => [p.name, p.bot])).toEqual([
      ['Anna', false],
      ['Bram', false],
      ['Bot Ada', true],
      ['Bot Bo', true],
    ]);
    send(conns[0]!, { type: 'addBot' });
    send(conns[0]!, { type: 'addBot' }); // 6 plekken
    expect(conns[0]!.last('error')).toBeUndefined();
    send(conns[0]!, { type: 'addBot' });
    expect(conns[0]!.last('error')!.code).toBe('ROOM_FULL');
    send(conns[0]!, { type: 'removePlayer', player: 5 });
    send(conns[0]!, { type: 'removePlayer', player: 4 });
    send(conns[0]!, { type: 'removePlayer', player: 2 });
    expect(conns[0]!.last('room')!.room.players.map((p) => p.name)).toEqual(['Anna', 'Bram', 'Bot Bo']);
  });

  it('huisregels gaan mee in het spel', () => {
    const { conns, send, room } = setup({ humans: 2 });
    send(conns[0]!, { type: 'settings', settings: { victoryPoints: 12, discardLimit: 9 } });
    expect(conns[1]!.last('room')!.room.settings).toEqual({ turnSeconds: 60, playerCount: null, victoryPoints: 12, discardLimit: 9, botLevel: 'normal', botSpeed: 'normal', chatFilter: true, training: false });
    send(conns[0]!, { type: 'start' });
    expect(room().game!.config).toMatchObject({ victoryPointsToWin: 12, discardLimit: 9 });
    expect(room().game!.config).not.toHaveProperty('friendlyRobber');
    expect(conns[1]!.last('game')!.view.config).toMatchObject({ victoryPointsToWin: 12 });
  });

  it('alleen de host, en alleen in de lobby', () => {
    const { conns, send } = setup({ humans: 2 });
    send(conns[1]!, { type: 'addBot' });
    expect(conns[1]!.last('error')!.code).toBe('NOT_HOST');
    send(conns[0]!, { type: 'removePlayer', player: 0 });
    expect(conns[0]!.last('error')!.code).toBe('INVALID_SETTINGS');
    send(conns[0]!, { type: 'start' });
    send(conns[0]!, { type: 'settings', settings: { turnSeconds: 180 } });
    expect(conns[0]!.last('error')!.code).toBe('ALREADY_STARTED');
  });

  it('een verwijderde speler krijgt bericht en is zijn plek kwijt', () => {
    const { conns, send } = setup({ humans: 3 });
    send(conns[0]!, { type: 'removePlayer', player: 2 });
    expect(conns[2]!.last('error')!.code).toBe('REMOVED');
    expect(conns[0]!.last('room')!.room.players).toHaveLength(2);
  });

  it('bots tellen mee voor het minimum, en de kamer verdwijnt als de laatste mens vertrekt', () => {
    const { manager, conns, send, code } = setup({ humans: 1, bots: 1 });
    send(conns[0]!, { type: 'leave' });
    expect(manager.rooms.has(code)).toBe(false);
  });
});

describe('beurttimer', () => {
  it('de tijd geldt voor de hele beurt; is die om, dan maakt een bot hem af; twee beurten = automatische piloot', () => {
    const { manager, conns, send, time, room } = setup({ humans: 2, turnSeconds: 60 });
    send(conns[0]!, { type: 'start' });
    const game = () => room().game!;
    const member = (id: number) => room().members.find((m) => m.id === id)!;
    const first = game().currentPlayer;
    const timer = connFor(conns, first)!.last('game')!.timer!;
    expect(timer.deadline - timer.serverTime).toBe(60_000);
    expect(timer.waitingFor).toEqual([first]);
    expect(timer.kind).toBe('turn');

    // Zelf een dorp plaatsen: voor de weg komt er geen nieuwe minuut bij.
    time.advance(40_000);
    send(connFor(conns, first)!, { type: 'action', seq: 1, action: chooseBotAction(game(), first, createRandom(1))! });
    expect(game().phase).toBe('setupRoad');
    const after = connFor(conns, first)!.last('game')!.timer!;
    expect(after.deadline - after.serverTime).toBe(20_000);

    time.advance(21_000);
    manager.tick(); // verlopen: de bot plaatst de weg en de beurt is voorbij
    expect(game().currentPlayer).not.toBe(first);
    expect(member(first).timeouts).toBe(1);
    expect(member(first).away).toBe(false);

    // De ander laat twee beurten achter elkaar verlopen (in de opbouw komt die twee keer na elkaar).
    const second = game().currentPlayer;
    time.advance(61_000);
    manager.tick();
    expect(member(second).timeouts).toBe(1);
    expect(game().currentPlayer).toBe(second);
    time.advance(61_000);
    manager.tick();
    const info = conns[0]!.last('room')!.room.players.find((p) => p.id === second)!;
    expect(info.autopilot).toBe(true);

    // "Ik speel zelf weer"
    send(connFor(conns, second)!, { type: 'back' });
    expect(conns[0]!.last('room')!.room.players.find((p) => p.id === second)!.autopilot).toBe(false);
  });

  it('in de hoofdfase: open aanbod intrekken en beurt beëindigen', () => {
    const { manager, conns, send, time, room } = setup({ humans: 2, turnSeconds: 60 });
    send(conns[0]!, { type: 'start' });
    // Opbouw snel afronden met de bot als hulp.
    const random = createRandom(1);
    while (room().game!.phase.startsWith('setup')) {
      const g = room().game!;
      send(connFor(conns, g.currentPlayer)!, { type: 'action', seq: 1, action: chooseBotAction(g, g.currentPlayer, random)! });
    }
    const current = room().game!.currentPlayer;
    send(connFor(conns, current)!, { type: 'action', seq: 2, action: { type: 'rollDice' } });
    // Bij een 7 eerst de rover afhandelen tot we in de hoofdfase zijn.
    while (room().game!.phase !== 'main') {
      const g = room().game!;
      const p = g.players.find((pl) => mustDiscard(g, pl.id) > 0)?.id ?? g.currentPlayer;
      send(connFor(conns, p)!, { type: 'action', seq: 3, action: chooseBotAction(g, p, random)! });
    }
    time.advance(60_001);
    manager.tick();
    expect(room().game!.currentPlayer).not.toBe(current);
    expect(room().game!.phase).toBe('roll');
  });

  it('zonder limiet is er geen timer', () => {
    const { conns, send } = setup({ humans: 2, turnSeconds: null });
    send(conns[0]!, { type: 'start' });
    expect(conns[0]!.last('game')!.timer).toBeNull();
  });
});

describe('automatische piloot', () => {
  it('neemt het over van wie wegvalt (na de wachttijd) en geeft de controle terug', () => {
    const { manager, conns, send, time, room } = setup({ humans: 2, turnSeconds: 120 });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const away = connFor(conns, first)!;
    const token = away.last('welcome')!.token!;
    manager.disconnect(away);

    time.advance(10_000);
    manager.tick();
    expect(room().game!.phase).toBe('setupSettlement'); // nog binnen de wachttijd

    time.advance(25_000);
    manager.tick();
    expect(room().game!.phase).toBe('setupRoad'); // de bot speelt
    const other = conns.find((c) => c !== away)!;
    expect(other.last('room')!.room.players.find((p) => p.id === first)!.autopilot).toBe(true);

    const back = new FakeConn();
    send(back, { type: 'resume', code: room().code, token });
    manager.tick();
    expect(back.last('room')!.room.players.find((p) => p.id === first)!.autopilot).toBe(false);
  });

  it('zonder tijdslimiet valt er nooit een bot in: het spel wacht op wie weg is', () => {
    const { manager, conns, send, time, room } = setup({ humans: 2, turnSeconds: null });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const away = connFor(conns, first)!;
    const version = room().game!.version;
    manager.disconnect(away);
    for (let i = 0; i < 30; i++) {
      time.advance(60 * 60_000); // dertig uur
      manager.tick();
    }
    expect(room().game!.version).toBe(version);
    expect(room().game!.currentPlayer).toBe(first);
    const other = conns.find((c) => c !== away)!;
    expect(other.last('room')!.room.players.find((p) => p.id === first)!.autopilot).toBe(false);
  });

  it('zelf de bot aanzetten: hij speelt meteen, ook zonder tijdslimiet, tot je zelf weer speelt', async () => {
    const store = new MemoryStore();
    const { manager, conns, send, time, room } = setup({ humans: 2, turnSeconds: null, store });
    send(conns[1]!, { type: 'away' });
    expect(conns[1]!.last('error')!.code).toBe('GAME_NOT_STARTED'); // niet in de wachtkamer
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const mine = connFor(conns, first)!;
    const other = conns.find((c) => c !== mine)!;
    const info = () => other.last('room')!.room.players.find((p) => p.id === first)!;
    expect(info().autopilot).toBe(false);

    send(mine, { type: 'away' });
    expect(info().autopilot).toBe(true);
    expect(info().selfBot).toBe(true);
    expect(mine.last('room')!.room.players.find((p) => p.id === first)!.selfBot).toBe(true);
    // De bot zet meteen het dorp en de weg, terwijl ik gewoon verbonden ben.
    const version = room().game!.version;
    for (let i = 0; i < 2; i++) {
      time.advance(1_000);
      manager.tick();
    }
    expect(room().game!.version).toBe(version + 2);
    expect(room().game!.currentPlayer).not.toBe(first);

    // Bewaard bij een herstart van de server.
    const restarted = new RoomManager({ now: () => time.now, store, botDelayMs: 0, autopilotGraceMs: 30_000 });
    restarted.restore(await store.load());
    const back = restarted.rooms.get(room().code)!.members.find((m) => m.id === first)!;
    expect(back.away).toBe(true);
    expect(back.selfBot).toBe(true);

    // Zelf weer spelen.
    send(mine, { type: 'back' });
    expect(info().autopilot).toBe(false);
    expect(info().selfBot).toBeUndefined();
    expect((await store.load())[0]!.room.members.find((m) => m.id === first)!.away).toBe(false);
  });

  it('wie zelf de bot aanzette en dan een zet doet, speelt weer zelf', () => {
    const { conns, send, room } = setup({ humans: 2, turnSeconds: 120 });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const mine = connFor(conns, first)!;
    send(mine, { type: 'away' });
    expect(room().members.find((m) => m.id === first)!.selfBot).toBe(true);
    send(mine, { type: 'action', seq: 1, action: chooseBotAction(room().game!, first, createRandom(3))! });
    const member = room().members.find((m) => m.id === first)!;
    expect(member.away).toBe(false);
    expect(member.selfBot).toBe(false);
    expect(mine.last('room')!.room.players.find((p) => p.id === first)!.autopilot).toBe(false);
  });

  describe('bot voor mij: alleen bij ruilen', () => {
    /** Drie mensen op je gemak, in de hoofdfase van `a`. `b` kan met graan een dorp bouwen; `c` heeft er niets aan. */
    function tradeTable() {
      const store = new MemoryStore();
      const t = setup({ humans: 3, turnSeconds: null, store });
      t.send(t.conns[0]!, { type: 'start' });
      const g = t.room().game!;
      const a = g.currentPlayer;
      const [b, c] = [1, 2].map((i) => (a + i) % 3) as [number, number];
      g.phase = 'main';
      g.turn = 3;
      g.setupIndex = g.setupOrder.length;
      g.hasRolled = true;
      g.edges[STANDARD_GRAPH.hexes[0]!.edges[0]!] = b; // een weg met plek voor een dorp
      const give = (p: number, amount: Partial<Record<'wood' | 'brick' | 'wool' | 'grain' | 'ore', number>>) => {
        for (const [r, n] of Object.entries(amount) as ['wood', number][]) {
          g.bank[r] -= n;
          g.players[p]!.hand[r] += n;
        }
      };
      give(a, { grain: 1 });
      give(b, { wood: 1, brick: 1, wool: 1, ore: 1 });
      give(c, { ore: 1 });
      const conn = (p: number) => connFor(t.conns, p)!;
      const offer = () => {
        t.send(conn(a), { type: 'action', seq: 1, action: { type: 'offerTrade', give: { grain: 1 }, receive: { ore: 1 } } });
        t.manager.tick(); // de server ziet het voorstel
        return t.room().game!.tradeOffer!;
      };
      const response = (p: number) => t.room().game!.tradeOffer?.responses[p];
      return { ...t, store, a, b, c, conn, offer, response };
    }

    it('ja na een paar tellen als het een dorp oplevert, anders pas na een minuut nee', async () => {
      const { manager, send, time, store, a, b, c, conn, offer, response } = tradeTable();
      send(conn(b), { type: 'botMode', mode: 'trade' });
      send(conn(c), { type: 'botMode', mode: 'trade' });
      // Alleen jij ziet dat de bot je ruilvoorstellen beantwoordt.
      expect(conn(b).last('room')!.room.tradeBot).toBe(true);
      expect(conn(a).last('room')!.room.tradeBot).toBeUndefined();
      expect(conn(a).last('room')!.room.players.find((p) => p.id === b)).toMatchObject({ autopilot: false });
      expect(conn(a).last('room')!.room.players.find((p) => p.id === b)!.selfBot).toBeUndefined();

      offer();
      time.advance(4_000);
      manager.tick();
      expect(response(b)).toBe('pending'); // niet meteen: dan zie je dat het een bot is
      time.advance(3_000);
      manager.tick();
      expect(response(b)).toBe('accepted');
      expect(response(c)).toBe('pending');
      time.advance(50_000);
      manager.tick();
      expect(response(c)).toBe('pending');
      time.advance(4_000);
      manager.tick();
      expect(response(c)).toBe('rejected');
      expect(manager.rooms.get(conn(a).last('room')!.room.code)!.game!.tradeOffer!.from).toBe(a);

      // Bewaard (ook na een herstart), en weer uit te zetten.
      const saved = (await store.load())[0]!.room.members;
      expect(saved.find((m) => m.id === b)!.tradeBot).toBe(true);
      send(conn(b), { type: 'botMode', mode: 'off' });
      expect(conn(b).last('room')!.room.tradeBot).toBeUndefined();
      expect((await store.load())[0]!.room.members.find((m) => m.id === b)!.tradeBot).toBeUndefined();
    });

    it('op een vraag ("ik wil erts") doet de bot een bod: het erts voor het graan dat nog ontbreekt', () => {
      const { manager, send, time, a, b, c, conn, response, room } = tradeTable();
      send(conn(b), { type: 'botMode', mode: 'trade' });
      send(conn(c), { type: 'botMode', mode: 'trade' });
      send(conn(a), { type: 'action', seq: 1, action: { type: 'offerTrade', give: {}, receive: { ore: 1 } } });
      manager.tick();
      const id = room().game!.tradeOffer!.id;
      time.advance(7_000);
      manager.tick();
      expect(response(b)).toBe('countered');
      expect(room().game!.tradeOffer!.counters![b]).toEqual({
        give: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 },
        receive: { wood: 0, brick: 0, wool: 0, grain: 1, ore: 0 },
      });
      // c heeft er niets aan: na een minuut nee.
      expect(response(c)).toBe('pending');
      time.advance(54_000);
      manager.tick();
      expect(response(c)).toBe('rejected');
      // De vrager kiest het bod van b.
      send(conn(a), { type: 'action', seq: 2, action: { type: 'confirmTrade', offerId: id, partner: b } });
      expect(room().game!.players[a]!.hand).toMatchObject({ grain: 0, ore: 1 });
      expect(room().game!.players[b]!.hand).toMatchObject({ grain: 1, ore: 0 });
    });

    it('wie zelf eerder antwoordt, gaat voor; zonder ruilhulp antwoordt de bot niet', () => {
      const { manager, send, time, b, c, conn, offer, response } = tradeTable();
      send(conn(b), { type: 'botMode', mode: 'trade' });
      const { id } = offer();
      send(conn(b), { type: 'action', seq: 2, action: { type: 'respondTrade', offerId: id, accept: false } });
      time.advance(120_000);
      manager.tick();
      expect(response(b)).toBe('rejected');
      expect(response(c)).toBe('pending'); // c heeft de ruilhulp niet aan
    });

    it('Alles en weer zelf spelen: de ruilhulp blijft zoals hij stond; Uit of Ruilen haalt de bot ook weg', () => {
      const { send, room, b, conn } = tradeTable();
      const member = () => room().members.find((m) => m.id === b)!;
      send(conn(b), { type: 'botMode', mode: 'trade' });
      send(conn(b), { type: 'botMode', mode: 'all' });
      expect(member()).toMatchObject({ away: true, selfBot: true, tradeBot: true });
      send(conn(b), { type: 'back' });
      expect(member()).toMatchObject({ away: false, tradeBot: true });
      // De bot nam het over omdat de tijd verliep: Uit zet hem ook uit.
      member().away = true;
      send(conn(b), { type: 'botMode', mode: 'off' });
      expect(member()).toMatchObject({ away: false, tradeBot: false });
      send(conn(b), { type: 'botMode', mode: 'all' });
      send(conn(b), { type: 'botMode', mode: 'trade' });
      expect(member()).toMatchObject({ away: false, selfBot: false, tradeBot: true });
    });
  });

  it('een bot met een ruilvoorstel wacht niet eeuwig op een mens', () => {
    const { manager, conns, send, time, room } = setup({ humans: 1, bots: 1, turnSeconds: null });
    send(conns[0]!, { type: 'settings', settings: { botLevel: 'hard' } });
    send(conns[0]!, { type: 'start' });
    const r = room();
    const bot = r.members.find((m) => m.bot)!.id;
    const human = r.members.find((m) => !m.bot)!.id;
    // Zet het spel in de hoofdfase van de bot, met een open aanbod van de bot aan de mens.
    const g = r.game!;
    g.phase = 'main';
    g.turn = 3;
    g.currentPlayer = bot;
    g.hasRolled = true;
    g.players[bot]!.hand.wood = 1;
    g.bank.wood--;
    g.tradeOffer = {
      id: 1,
      from: bot,
      give: { wood: 1, brick: 0, wool: 0, grain: 0, ore: 0 },
      receive: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 },
      responses: g.players.map((p) => (p.id === human ? 'pending' : null)),
    };
    time.advance(5_000);
    manager.tick();
    expect(room().game!.tradeOffer).not.toBeNull(); // wacht nog op de mens
    time.advance(11_000);
    manager.tick();
    expect(room().game!.tradeOffer).toBeNull(); // na 15 s ingetrokken
  });

  it('pauzeert als er geen mens meer verbonden is', () => {
    const { manager, conns, send, time, room } = setup({ humans: 1, bots: 1, turnSeconds: 60 });
    send(conns[0]!, { type: 'start' });
    manager.disconnect(conns[0]!);
    const version = room().game!.version;
    for (let i = 0; i < 20; i++) {
      time.advance(70_000);
      manager.tick();
    }
    expect(room().game!.version).toBe(version);
  });

  it.each(['easy', 'normal', 'hard'] as const)('één mens en drie bots (%s) spelen een heel spel uit', (botLevel) => {
    const { manager, conns, send, time, room } = setup({ humans: 1, bots: 3, turnSeconds: 120 });
    send(conns[0]!, { type: 'settings', settings: { botLevel } });
    send(conns[0]!, { type: 'start' });
    const me = conns[0]!.last('room')!.room.you!;
    const random = createRandom(7);
    for (let step = 0; step < 20_000 && room().status === 'playing'; step++) {
      const g = room().game!;
      if (waitingFor(g).includes(me)) {
        const action = chooseBotAction(g, me, random);
        if (action) send(conns[0]!, { type: 'action', seq: step, action });
      }
      time.advance(1000);
      manager.tick();
    }
    expect(room().status).toBe('finished');
    expect(conns[0]!.last('game')!.view.winner).not.toBeNull();
    expect(conns[0]!.messages.filter((m) => m.type === 'rejected')).toEqual([]);
  });
});

describe('opslag en herstel', () => {
  it('een nieuwe server herstelt kamers; spelers hervatten met hun token en spelen verder', () => {
    const store = new MemoryStore();
    const time = clock();
    const first = setup({ humans: 2, store, time });
    first.send(first.conns[0]!, { type: 'chat', text: 'hallo' });
    first.send(first.conns[0]!, { type: 'start' });
    const g = first.room().game!;
    const actor = connFor(first.conns, g.currentPlayer)!;
    const action = actor.last('game')!.legal[0]!;
    first.send(actor, { type: 'action', seq: 1, action });
    const tokens = first.conns.map((c) => c.last('welcome')!.token!);
    const before = structuredClone(first.room().game!) as GameState;

    // "Herstart": nieuwe manager met dezelfde opslag.
    const second = new RoomManager({ now: () => time.now, store, botDelayMs: 0 });
    return store.load().then(async (loaded) => {
      expect(second.restore(loaded)).toBe(1);
      const room = second.rooms.get(first.code)!;
      expect(room.game).toEqual(before);
      expect(room.events).toEqual(first.room().events);
      expect(room.settings).toMatchObject({ turnSeconds: 60 });

      const conn = new FakeConn();
      second.handle(conn, { type: 'resume', code: first.code, token: tokens[0]! });
      expect(conn.last('welcome')!.token).toBe(tokens[0]);
      expect(conn.last('events')!.events.length).toBeGreaterThan(0);
      expect(conn.last('chat')!.messages.map((m) => m.text)).toEqual(['hallo']);
      expect(conn.last('game')!.view.vertices.filter(Boolean)).toHaveLength(1);

      // Het actielog bevat de actie, zodat het spel opnieuw af te spelen is.
      expect(await store.actions(first.code)).toEqual([{ seq: 1, player: g.currentPlayer, action }]);
    });
  });

  it('een opgeslagen kamer met de vroegere vriendelijke rover: die instelling valt weg, de rest blijft', async () => {
    const store = new MemoryStore();
    const { code } = setup({ humans: 2, store });
    const [loaded] = await store.load();
    const old = { ...loaded!.room.settings, victoryPoints: 12, friendlyRobber: true } as RoomSettings;
    const second = new RoomManager({ now: () => 0, store, botDelayMs: 0 });
    second.restore([{ ...loaded!, room: { ...loaded!.room, settings: old } }]);
    expect(second.rooms.get(code)!.settings).toEqual({ ...DEFAULT_SETTINGS, turnSeconds: 60, victoryPoints: 12 });
    // Instellingen die er nog niet waren, krijgen de standaardwaarde.
    expect(restoredSettings({ turnSeconds: 90 })).toEqual({ ...DEFAULT_SETTINGS, turnSeconds: 90 });
  });

  it('verwijderde kamers verdwijnen ook uit de opslag', async () => {
    const store = new MemoryStore();
    const { conns, send } = setup({ humans: 1, store });
    send(conns[0]!, { type: 'leave' });
    expect(await store.load()).toEqual([]);
  });
});
