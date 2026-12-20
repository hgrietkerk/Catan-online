import { chooseBotAction, createRandom, legalActions, mustDiscard, rollDie, seedRng, type TradeOffer } from '@catan-online/engine';
import type { ClientMessage, PushPayload, PushSubscriptionData, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { formatDuration, RoomManager, tradeReplies, waitingFor, type Connection, type PushResult } from '../src/rooms.js';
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
      title: 'Eiland · Spel van Anna',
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

  it('reacties op je ruilvoorstel: wie ja of nee zegt of een tegenbod doet, en wat je nu kunt', () => {
    const none = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
    const offer = (responses: TradeOffer['responses']): TradeOffer => ({ id: 3, from: 0, give: { ...none, wood: 1 }, receive: { ...none, brick: 1 }, responses });
    const names = ['Anna', 'Bram', 'Cem', 'Dewi'];
    expect(tradeReplies(offer([null, 'pending', 'pending', 'pending']), names)).toBeNull();
    expect(tradeReplies(offer([null, 'rejected', 'pending', 'pending']), names)!.body).toBe('Je ruilvoorstel: Bram zegt nee. Nog 2 antwoorden open.');
    expect(tradeReplies(offer([null, 'rejected', 'accepted', 'pending']), names)!.body).toBe(
      'Je ruilvoorstel: Cem wil ruilen, Bram zegt nee. Ruil je met Cem? Nog 1 antwoord open.',
    );
    expect(tradeReplies(offer([null, 'countered', 'accepted', 'accepted']), names)!.body).toBe(
      'Je ruilvoorstel: Cem en Dewi willen ruilen, Bram doet een tegenbod. Kies met wie je ruilt.',
    );
    expect(tradeReplies(offer([null, 'rejected', 'rejected', 'rejected']), names)!.body).toBe(
      'Je ruilvoorstel: Bram, Cem en Dewi zeggen nee. Niemand wil ruilen.',
    );
    // Bij een vraag ("ik wil een steen"): wat ieder ervoor wil.
    const request: TradeOffer = {
      ...offer([null, 'countered', 'rejected', 'countered']),
      give: { ...none },
      counters: [null, { give: { ...none, brick: 1 }, receive: { ...none, wood: 1 } }, null, { give: { ...none, brick: 1 }, receive: { ...none, ore: 2 } }],
    };
    expect(tradeReplies(request, names)!.body).toBe(
      'Je vraag om 1 baksteen: Bram wil er 1 hout voor, Dewi wil er 2 erts voor, Cem zegt nee. Kies met wie je ruilt.',
    );
    // Elke nieuwe reactie geeft een ander kenmerk (en dus een nieuw seintje).
    const sigs = [
      offer([null, 'rejected', 'pending', 'pending']),
      offer([null, 'rejected', 'accepted', 'pending']),
      offer([null, 'rejected', 'accepted', 'countered']),
    ].map((o) => tradeReplies(o, names)!.sig);
    expect(new Set(sigs).size).toBe(3);
  });

  /** Drie spelers op je gemak met seintjes aan, in de hoofdfase; de speler aan de beurt doet een ruilvoorstel en gaat weg. */
  function offerAndLeave() {
    const t = setup({ humans: 3 });
    const { manager, conns, send, room, connFor, nameOf, sent } = t;
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    const random = createRandom(5);
    const act = (p: number, action = chooseBotAction(room().game!, p, random)!) =>
      send(connFor(p), { type: 'action', seq: room().game!.version, action });
    while (room().game!.phase.startsWith('setup')) act(room().game!.currentPlayer);
    act(room().game!.currentPlayer, { type: 'rollDice' });
    while (room().game!.phase !== 'main') {
      const g = room().game!;
      act(g.players.find((pl) => mustDiscard(g, pl.id) > 0)?.id ?? g.currentPlayer);
    }
    const me = room().game!.currentPlayer;
    const [first, second] = [0, 1, 2].filter((p) => p !== me) as [number, number];
    room().game!.players[me]!.hand.wood += 1;
    for (const p of [first, second]) room().game!.players[p]!.hand.brick += 1;
    act(me, { type: 'offerTrade', give: { wood: 1 }, receive: { brick: 1 } });
    manager.disconnect(connFor(me));
    sent.length = 0;
    const name = (p: number) => room().members.find((m) => m.id === p)!.name;
    const offerId = room().game!.tradeOffer!.id;
    return { ...t, act, me, first, second, name, offerId };
  }

  it('wie een ruilvoorstel deed en weg is, krijgt bij elke reactie een seintje', () => {
    const { act, me, first, second, name, offerId, sent, code } = offerAndLeave();
    act(first, { type: 'respondTrade', offerId, accept: false });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(name(me));
    // Nog wachten op de ander: jouw klok staat stil, dus geen "je hebt nog …".
    expect(sent[0]!.payload).toEqual({
      title: 'Eiland · Spel van Anna',
      body: `Je ruilvoorstel: ${name(first)} zegt nee. Nog 1 antwoord open.`,
      url: `/?kamer=${code}`,
      tag: `eiland-${code}`,
    });
    act(second, { type: 'respondTrade', offerId, accept: true });
    expect(sent).toHaveLength(2);
    // Nu loopt je klok weer: erbij hoeveel tijd je nog hebt.
    expect(sent[1]!.payload.body).toBe(`Je ruilvoorstel: ${name(second)} wil ruilen, ${name(first)} zegt nee. Ruil je met ${name(second)}? Je hebt nog 24 uur.`);
    expect(sent.every((s) => s.to === name(me))).toBe(true);
  });

  it('geen antwoord op tijd: één seintje voor alle "nee"s samen, en daarna geen "jij bent aan zet" meer', () => {
    const { manager, me, first, second, name, sent, time, room } = offerAndLeave();
    time.now += DAY * 1000 + 1;
    manager.tick();
    expect(room().game!.tradeOffer!.responses.filter((r) => r === 'rejected')).toHaveLength(2);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(name(me));
    const both = [name(first), name(second)];
    expect(sent[0]!.payload.body).toMatch(new RegExp(`^Je ruilvoorstel: (${both[0]} en ${both[1]}|${both[1]} en ${both[0]}) zeggen nee\\. Niemand wil ruilen\\. Je hebt nog `));
    // Ook als de bot daarna je beurt afmaakt (voorstel intrekken, beëindigen): geen tweede seintje aan jou.
    time.now += DAY * 1000 + 1;
    manager.tick();
    expect(room().game!.currentPlayer).not.toBe(me);
    expect(sent.filter((s) => s.to === name(me))).toHaveLength(1);
  });

  it('wie online is, krijgt geen seintje over reacties', () => {
    const { act, first, offerId, sent, send, room, me } = offerAndLeave();
    // Terug in de kamer (opnieuw verbinden met het eigen token).
    const back = new FakeConn();
    const token = room().members.find((m) => m.id === me)!.token;
    send(back, { type: 'resume', code: room().code, token });
    expect(back.last('error')).toBeUndefined();
    act(first, { type: 'respondTrade', offerId, accept: false });
    expect(sent).toEqual([]);
  });

  it('bij elke zet die je moet doen een seintje: opbouw, dobbelen, afleggen bij een 7, de rover, een ruilvoorstel en de reacties', () => {
    const { conns, send, room, connFor, nameOf, sent } = setup({ humans: 3 });
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    // Iedereen heeft Eiland open, maar niet in beeld (andere tab, telefoon op slot): dat telt als weg.
    const hide = (p: number, hidden = true) => send(connFor(p), { type: 'presence', visible: !hidden });
    for (const p of [0, 1, 2]) hide(p);
    const random = createRandom(9);
    // Wie een zet doet, kijkt op dat moment wel.
    const act = (p: number, action = chooseBotAction(room().game!, p, random)!) => {
      hide(p, false);
      send(connFor(p), { type: 'action', seq: room().game!.version, action });
      hide(p);
    };
    const name = (p: number) => room().members.find((m) => m.id === p)!.name;
    const to = (p: number) => sent.filter((x) => x.to === name(p)).map((x) => x.payload.body);
    const latest = (p: number) => to(p).at(-1) ?? '';

    // Opbouw: wie daarna mag plaatsen, krijgt het te horen.
    const setupTurns: number[] = [];
    while (room().game!.phase.startsWith('setup')) {
      const p = room().game!.currentPlayer;
      if (setupTurns.at(-1) !== p) setupTurns.push(p);
      act(p);
    }
    for (const p of [0, 1, 2]) expect(to(p).filter((b) => b.startsWith('Jij mag je dorp en weg plaatsen.')).length).toBeGreaterThan(0);

    // De eerste speler plaatst als laatste en gooit meteen daarna: dat ziet hij zelf, geen seintje.
    const me = room().game!.currentPlayer;
    expect(setupTurns.at(-1)).toBe(me);
    expect(to(me).some((b) => b.includes('gooi de dobbelstenen'))).toBe(false);

    // Een 7, en twee anderen met te veel kaarten.
    const [a, b] = [0, 1, 2].filter((p) => p !== me) as [number, number];
    for (const p of [a, b]) room().game!.players[p]!.hand = { wood: 9, brick: 0, wool: 0, grain: 0, ore: 0 };
    for (let i = 0; ; i++) {
      const rng = seedRng(`zeven-${i}`);
      const probe = structuredClone(rng);
      if (rollDie(probe) + rollDie(probe) === 7) {
        room().game!.rng = rng;
        break;
      }
    }
    act(me, { type: 'rollDice' });
    expect(room().game!.phase).toBe('discard');
    expect(latest(a)).toMatch(/^Er is een 7 gegooid: leg 4 kaarten af\. Je hebt nog /);
    expect(latest(b)).toMatch(/^Er is een 7 gegooid: leg 4 kaarten af\. /);

    // Als iedereen heeft afgelegd: jij weer, met de rover.
    act(a);
    expect(latest(me)).not.toContain('rover');
    act(b);
    expect(room().game!.phase).toBe('moveRobber');
    expect(latest(me)).toMatch(/^Jij mag de rover verzetten\. Je hebt nog /);
    while (room().game!.phase !== 'main') act(me);

    // Een ruilvoorstel aan de anderen, en de reacties terug.
    room().game!.players[me]!.hand.ore += 1;
    for (const p of [a, b]) room().game!.players[p]!.hand.grain += 1;
    act(me, { type: 'offerTrade', give: { ore: 1 }, receive: { grain: 1 } });
    for (const p of [a, b]) expect(latest(p)).toBe(`${name(me)} doet je een ruilvoorstel. Je hebt nog 24 uur.`);
    // Een tegenbod dat de aanbieder afwijst: wie het deed, hoort dat het voorstel nog staat.
    room().game!.players[a]!.hand.wool += 1;
    act(a, { type: 'counterTrade', offerId: room().game!.tradeOffer!.id, give: { wool: 1 }, receive: { ore: 1 } });
    act(me, { type: 'declineCounter', offerId: room().game!.tradeOffer!.id, partner: a });
    expect(latest(a)).toBe(`${name(me)} wil je tegenbod niet; het voorstel staat nog. Je hebt nog 24 uur.`);
    act(a, { type: 'respondTrade', offerId: room().game!.tradeOffer!.id, accept: true });
    expect(latest(me)).toMatch(new RegExp(`^Je ruilvoorstel: ${name(a)} wil ruilen\\. Ruil je met ${name(a)}\\? Nog 1 antwoord open\\.`));
    act(me, { type: 'cancelTrade' });

    // Beurt voorbij: de volgende moet dobbelen.
    act(me, { type: 'endTurn' });
    const next = room().game!.currentPlayer;
    expect(latest(next)).toMatch(/^Jij bent aan de beurt: gooi de dobbelstenen\./);
  });

  it('wie Eiland in beeld heeft, krijgt geen seintje; dat telt als gezien, ook als hij daarna weggaat', () => {
    const { manager, conns, send, room, connFor, nameOf, sent } = setup();
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const second = 1 - first;
    const play = () => send(connFor(first), { type: 'action', seq: 1, action: legalActions(room().game!, first)[0]! });
    play();
    play(); // de ander is aan de beurt en kijkt
    expect(sent).toEqual([]);
    // Hij legt zijn telefoon weg en sluit Eiland: geen seintje meer voor deze beurt.
    send(connFor(second), { type: 'presence', visible: false });
    manager.disconnect(connFor(second));
    manager.tick();
    expect(sent).toEqual([]);
  });

  it('tijd om: de bot maakt je beurt af zonder dat jij nog "aan zet" krijgt; de volgende wel', () => {
    const { manager, conns, send, room, connFor, nameOf, sent, time } = setup();
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const second = 1 - first;
    // De eerste ziet zijn beurt, maar gaat weg zonder te spelen; de ander is ook weg.
    for (const p of [first, second]) manager.disconnect(connFor(p));
    time.now += DAY * 1000 + 1;
    manager.tick();
    expect(room().game!.currentPlayer).toBe(second);
    const name = (p: number) => room().members.find((m) => m.id === p)!.name;
    expect(sent.filter((x) => x.to === name(first))).toEqual([]);
    expect(sent.filter((x) => x.to === name(second)).map((x) => x.payload.body)).toEqual([expect.stringMatching(/^Jij mag je dorp en weg plaatsen\./)]);
  });

  it('wie de bot ruilvoorstellen laat beantwoorden, krijgt daarover geen seintje', () => {
    const { manager, conns, send, room, connFor, nameOf, sent } = setup({ humans: 3 });
    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    const g = room().game!;
    const me = g.currentPlayer;
    const [helped, other] = [1, 2].map((i) => (me + i) % 3) as [number, number];
    g.phase = 'main';
    g.turn = 3;
    g.setupIndex = g.setupOrder.length;
    g.hasRolled = true;
    g.players[me]!.hand.wood += 1;
    g.bank.wood -= 1;
    send(connFor(helped), { type: 'botMode', mode: 'trade' });
    manager.disconnect(connFor(helped));
    manager.disconnect(connFor(other));
    sent.length = 0;
    send(connFor(me), { type: 'action', seq: 1, action: { type: 'offerTrade', give: { wood: 1 }, receive: { brick: 1 } } });
    expect(sent.map((m) => m.to)).toEqual([room().members.find((m) => m.id === other)!.name]);
  });

  it('een ruilvoorstel van een bot geeft geen seintje (hij trekt het na een paar seconden in)', () => {
    const { manager, conns, send, room, connFor, nameOf, sent } = setup({ humans: 1 });
    send(conns[0]!, { type: 'addBot' });
    send(conns[0]!, { type: 'push', subscription: sub(nameOf(conns[0]!)) });
    send(conns[0]!, { type: 'start' });
    const me = conns[0]!.last('room')!.room.you!;
    const bot = 1 - me;
    send(connFor(me), { type: 'presence', visible: false });
    sent.length = 0;
    const g = room().game!;
    g.phase = 'main';
    g.currentPlayer = bot;
    const none = { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
    g.tradeOffer = { id: 1, from: bot, give: { ...none, wood: 1 }, receive: { ...none, ore: 1 }, responses: bot === 0 ? [null, 'pending'] : ['pending', null] };
    (manager as unknown as { notifyWaiting(room: unknown): void }).notifyWaiting(room());
    expect(sent).toEqual([]);
  });

  it('is het gekozen aantal spelers compleet terwijl de host weg is, dan krijgt de host een seintje om te starten', () => {
    const { manager, conns, send, room, code, sent } = setup({ humans: 1 });
    const host = conns[0]!;
    send(host, { type: 'settings', settings: { playerCount: 3 } });
    send(host, { type: 'push', subscription: sub('Anna') });
    manager.disconnect(host);
    const join = (name: string) => send(new FakeConn(), { type: 'join', code, name });
    join('Bram');
    expect(sent).toEqual([]); // nog niet compleet
    join('Cem');
    expect(room().status).toBe('lobby'); // start niet vanzelf
    expect(sent).toEqual([
      {
        to: 'Anna',
        payload: { title: 'Eiland · Spel van Anna', body: 'Iedereen is er (Bram, Cem): start het spel.', url: `/?kamer=${code}`, tag: `eiland-${code}` },
      },
    ]);
  });

  it('de host die Eiland in beeld heeft, krijgt geen seintje als de kamer vol is', () => {
    const { conns, send, code, sent } = setup({ humans: 1 });
    send(conns[0]!, { type: 'settings', settings: { playerCount: 2 } });
    send(conns[0]!, { type: 'push', subscription: sub('Anna') });
    send(new FakeConn(), { type: 'join', code, name: 'Bram' });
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

describe('naam van het spel', () => {
  it('de host kiest een naam: iedereen ziet hem, hij staat boven de seintjes en blijft na een herstart', async () => {
    const { manager, conns, send, room, code, sent, connFor, nameOf, opts, store } = setup();
    send(conns[1]!, { type: 'settings', settings: { name: 'Stiekem' } });
    expect(conns[1]!.last('error')!.code).toBe('NOT_HOST');
    send(conns[0]!, { type: 'settings', settings: { name: '  Familie Jansen ' } });
    expect(conns[1]!.last('room')!.room.settings.name).toBe('Familie');
    expect(manager.gamesForSeats([{ code, token: conns[1]!.last('welcome')!.token! }])[0]).toMatchObject({ title: 'Familie', host: 'Anna' });

    for (const c of conns) send(c, { type: 'push', subscription: sub(nameOf(c)) });
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    manager.disconnect(connFor(1 - first));
    for (let i = 0; i < 2; i++) send(connFor(first), { type: 'action', seq: 1, action: legalActions(room().game!, first)[0]! });
    expect(sent.at(-1)!.payload.title).toBe('Eiland · Familie');

    const restarted = new RoomManager(opts);
    restarted.restore(await store.load());
    expect(restarted.rooms.get(code)!.settings.name).toBe('Familie');
  });

  it('leeg maken haalt de naam weg; tijdens het spel kan het niet', () => {
    const { conns, send, room, code } = setup();
    send(conns[0]!, { type: 'settings', settings: { name: 'Club' } });
    send(conns[0]!, { type: 'settings', settings: { name: '' } });
    expect(room().settings.name).toBeUndefined();
    expect('name' in conns[1]!.last('room')!.room.settings).toBe(false);
    send(conns[0]!, { type: 'start' });
    send(conns[0]!, { type: 'settings', settings: { name: 'Later' } });
    expect(conns[0]!.last('error')!.code).toBe('ALREADY_STARTED');
    expect(room().settings.name).toBeUndefined();
    expect(code).toHaveLength(5);
  });
});
