import { chooseBotAction, createGame, createRandom, mustDiscard, type GameState, type TradeResponse } from '@catan-online/engine';
import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { advanceClock, BUILD_PHASE_SECONDS, shiftClock, turnKeyOf } from '../src/clock.js';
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

const MIN = 60_000;

/** Een spel in de hoofdfase van beurt 1, met wat we willen aanpassen. */
function mainPhase(change: (g: GameState) => void = () => {}): GameState {
  const g = createGame({ playerCount: 3, seed: 'klok' });
  const s = structuredClone(g);
  s.phase = 'main';
  s.turn = 1;
  s.hasRolled = true;
  change(s);
  return s;
}

describe('beurtklok (los)', () => {
  it('een nieuwe beurt krijgt de volle tijd; een volgende stap in dezelfde beurt niet', () => {
    const roll = mainPhase((s) => (s.phase = 'roll'));
    const c = advanceClock(null, roll, 120, 0)!;
    expect(c).toMatchObject({ kind: 'turn', deadline: 2 * MIN, span: 2 * MIN, turnKey: turnKeyOf(roll) });
    const main = mainPhase();
    expect(advanceClock(c, main, 120, 30_000)!.deadline).toBe(2 * MIN); // dobbelen geeft geen nieuwe tijd
    const next = mainPhase((s) => {
      s.phase = 'roll';
      s.turn = 2;
      s.currentPlayer = 1;
    });
    expect(advanceClock(c, next, 120, 90_000)!.deadline).toBe(90_000 + 2 * MIN);
  });

  it('afleggen bij een 7: de beurtklok staat stil, wie aflegt krijgt een eigen termijn', () => {
    const c = advanceClock(null, mainPhase((s) => (s.phase = 'roll')), 120, 0)!;
    const discard = mainPhase((s) => {
      s.phase = 'discard';
      s.pendingDiscards = [0, 4, 0];
    });
    const waiting = advanceClock(c, discard, 120, 20_000)!;
    expect(waiting).toMatchObject({ kind: 'discard', left: 100_000, deadline: 20_000 + 2 * MIN, span: 2 * MIN });
    // Een uur later is iedereen klaar: de speler aan de beurt heeft nog steeds 100 seconden.
    const robber = mainPhase((s) => (s.phase = 'moveRobber'));
    expect(advanceClock(waiting, robber, 120, 3_600_000)).toMatchObject({ kind: 'turn', deadline: 3_600_000 + 100_000 });
  });

  it('ruilvoorstel: stil tot iemand ja zegt of een tegenbod doet; hooguit één beurttijd per beurt', () => {
    const offer = (id: number, responses: (TradeResponse | null)[]) =>
      mainPhase((s) => {
        s.tradeOffer = { id, from: 0, give: { wood: 1, brick: 0, wool: 0, grain: 0, ore: 0 }, receive: { wood: 0, brick: 1, wool: 0, grain: 0, ore: 0 }, responses };
      });
    let c = advanceClock(null, mainPhase(), 60, 0)!;
    c = advanceClock(c, offer(1, [null, 'pending', 'pending']), 60, 10_000)!;
    expect(c).toMatchObject({ kind: 'trade', left: 50_000, span: MIN, deadline: 70_000 });
    // Eén weigert: nog steeds wachten op de ander.
    expect(advanceClock(c, offer(1, [null, 'rejected', 'pending']), 60, 20_000)!.deadline).toBe(70_000);
    // De ander zegt ja: de aanbieder kan verder, de beurtklok loopt weer.
    c = advanceClock(c, offer(1, [null, 'rejected', 'accepted']), 60, 30_000)!;
    expect(c).toMatchObject({ kind: 'turn', deadline: 80_000, tradeLeft: 40_000 });
    // Nieuw voorstel: alleen de resterende wachttijd voor ruilen.
    c = advanceClock(c, mainPhase(), 60, 30_000)!;
    c = advanceClock(c, offer(2, [null, 'pending', 'pending']), 60, 30_000)!;
    expect(c).toMatchObject({ kind: 'trade', span: 40_000, deadline: 70_000 });
    c = advanceClock(c, offer(2, [null, 'rejected', 'rejected']), 60, 70_000)!;
    expect(c).toMatchObject({ kind: 'turn', tradeLeft: 0, deadline: 70_000 + 50_000 });
    // Op: een volgend voorstel zet de klok niet meer stil.
    expect(advanceClock(c, offer(3, [null, 'pending', 'pending']), 60, 80_000)!.kind).toBe('turn');
  });

  it('bouwronde kort per bouwer; geen limiet of afgelopen: geen klok; stilstaan verschuift alles', () => {
    const build = mainPhase((s) => {
      s.phase = 'specialBuild';
      s.buildQueue = [1, 2];
    });
    expect(advanceClock(null, build, 3600, 0)).toMatchObject({ kind: 'build', span: BUILD_PHASE_SECONDS * 1000 });
    expect(advanceClock(null, mainPhase(), null, 0)).toBeNull();
    expect(advanceClock(null, mainPhase((s) => (s.phase = 'gameOver')), 60, 0)).toBeNull();
    const c = advanceClock(null, mainPhase(), 60, 0)!;
    expect(shiftClock(c, 5 * MIN).deadline).toBe(6 * MIN);
  });
});

function setup({ humans = 2, turnSeconds = 60 as number | null, store = new MemoryStore() } = {}) {
  const time = { now: 1_000_000 };
  const manager = new RoomManager({ now: () => time.now, store, botDelayMs: 0, autopilotGraceMs: 30_000 });
  const conns = Array.from({ length: humans }, () => new FakeConn());
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna' });
  const code = conns[0]!.last('welcome')!.code;
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: ['Bram', 'Cem'][i]! }));
  send(conns[0]!, { type: 'settings', settings: { turnSeconds } });
  send(conns[0]!, { type: 'start' });
  const room = () => manager.rooms.get(code)!;
  const connFor = (id: number) => conns.find((c) => c.last('room')!.room.you === id)!;
  const random = createRandom(3);
  const act = (p: number, action = chooseBotAction(room().game!, p, random)!) =>
    send(connFor(p), { type: 'action', seq: room().game!.version, action });
  /** Opbouw afronden en de speler aan de beurt laten dobbelen tot de hoofdfase. */
  const toMain = () => {
    while (room().game!.phase.startsWith('setup')) act(room().game!.currentPlayer);
    act(room().game!.currentPlayer, { type: 'rollDice' });
    while (room().game!.phase !== 'main') {
      const g = room().game!;
      act(g.players.find((pl) => mustDiscard(g, pl.id) > 0)?.id ?? g.currentPlayer);
    }
  };
  return { manager, conns, send, room, time, connFor, act, toMain, code, store };
}

describe('beurtklok in een kamer', () => {
  it('wachten op antwoord op je ruilvoorstel kost jou geen tijd; daarna loopt je klok verder', () => {
    const { manager, room, time, connFor, act, toMain } = setup();
    toMain();
    const me = room().game!.currentPlayer;
    const other = 1 - me;
    room().game!.players[me]!.hand.wood += 1;
    // Nieuwe beurt na het dobbelen? Nee: de minuut liep al vanaf het begin van de beurt.
    time.now += 20_000;
    act(me, { type: 'offerTrade', give: { wood: 1 }, receive: { brick: 1 } });
    const timer = connFor(me).last('game')!.timer!;
    expect(timer.kind).toBe('trade');
    expect(timer.waitingFor).toEqual([other]); // de klok wacht op de ander, niet op jou
    expect(timer.paused).toEqual({ player: me, left: 40_000 });

    time.now += 50_000; // langer dan de beurt nog had: er gebeurt niets
    manager.tick();
    expect(room().game!.currentPlayer).toBe(me);
    act(other, { type: 'respondTrade', offerId: room().game!.tradeOffer!.id, accept: false });
    const resumed = connFor(me).last('game')!.timer!;
    expect(resumed.kind).toBe('turn');
    expect(resumed.deadline - resumed.serverTime).toBe(40_000);

    time.now += 41_000;
    manager.tick(); // nu is de beurt om: aanbod weg, beurt beëindigd
    expect(room().game!.currentPlayer).toBe(other);
    expect(room().game!.tradeOffer).toBeNull();
    expect(room().members.find((m) => m.id === me)!.timeouts).toBe(1);
  });

  it('een ruilvoorstel zonder antwoord vervalt (geen strafpunt voor wie niet antwoordde)', () => {
    const { manager, room, time, act, toMain } = setup();
    toMain();
    const me = room().game!.currentPlayer;
    const other = 1 - me;
    room().game!.players[me]!.hand.wood += 1;
    act(me, { type: 'offerTrade', give: { wood: 1 }, receive: { brick: 1 } });
    time.now += 60_001;
    manager.tick();
    expect(room().game!.tradeOffer!.responses[other]).toBe('rejected');
    expect(room().game!.currentPlayer).toBe(me); // de aanbieder heeft zijn eigen tijd nog
    expect(room().clock).toMatchObject({ kind: 'turn', tradeLeft: 0 });
    expect(room().members.find((m) => m.id === other)!.timeouts).toBe(0);
  });

  it('te laat met dobbelen: de bot gooit en beëindigt de beurt (bouwen doet hij niet)', () => {
    const { manager, room, time, act } = setup();
    while (room().game!.phase.startsWith('setup')) act(room().game!.currentPlayer);
    const { currentPlayer, turn } = room().game!;
    time.now += 60_001;
    manager.tick();
    const g = room().game!;
    expect(g.turn).toBe(turn + 1);
    expect(g.currentPlayer).not.toBe(currentPlayer);
    expect(g.phase).toBe('roll');
  });

  it('samen online: staat het spel stil omdat niemand online is, dan loopt de klok daarna verder', () => {
    const { manager, conns, room, time, send, code } = setup();
    const tokens = conns.map((c) => c.last('welcome')!.token!);
    time.now += 20_000;
    for (const c of conns) manager.disconnect(c);
    manager.tick();
    expect(room().paused).toBe(true);
    time.now += 10 * MIN;
    manager.tick();
    const back = new FakeConn();
    send(back, { type: 'resume', code, token: tokens[0]! });
    manager.tick();
    expect(room().paused).toBe(false);
    expect(room().clock!.deadline - time.now).toBe(40_000);
  });

  it('op je gemak, opgeslagen vóór de klok per beurt: de bewaarde deadline blijft gelden', async () => {
    const store = new MemoryStore();
    const { room, time, code } = setup({ turnSeconds: 24 * 3600, store });
    const [{ room: stored }] = await store.load();
    const g = room().game!;
    // Zoals de vorige versie het opsloeg: deadline en beurtfase, geen klok.
    store.save({ ...stored!, clock: undefined, deadline: time.now + 5 * MIN, segment: `${g.turn}|${g.phase}|${g.currentPlayer}|` });
    time.now += MIN;
    const restarted = new RoomManager({ now: () => time.now, store });
    restarted.restore(await store.load());
    expect(restarted.rooms.get(code)!.clock).toMatchObject({ kind: 'turn', deadline: time.now + 4 * MIN });
  });
});
