import { legalActions } from '@catan-online/engine';
import type { ClientMessage, PushPayload, PushSubscriptionData, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { RoomManager, type Connection } from '../src/rooms.js';
import {
  checkSmsProof,
  dutchHour,
  quietUntil,
  smsProof,
  smsSafe,
  smsSecretFrom,
  smsText,
  SMS_MAX_LENGTH,
  telnyxSender,
  validSender,
  type SmsResult,
} from '../src/sms.js';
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
const MIN = 60_000;
/** 1 juni 2026, 12:00 in Nederland (zomertijd): geen stille uren. */
const NOON = Date.UTC(2026, 5, 1, 10, 0);
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup({
  humans = 2,
  turnSeconds = DAY as number | null,
  store = new MemoryStore(),
  push = false,
  perDay = 100,
  result = 'sent' as SmsResult,
} = {}) {
  const time = { now: NOON };
  const texts: { to: string; text: string }[] = [];
  const pushes: string[] = [];
  const opts = {
    now: () => time.now,
    botDelayMs: 0,
    store,
    smsSecret: 'geheim',
    smsPerDay: perDay,
    publicUrl: 'https://eiland.example',
    sms: async (to: string, text: string) => {
      texts.push({ to, text });
      return result;
    },
    ...(push
      ? {
          pushKey: 'publieke-sleutel',
          notify: async (s: PushSubscriptionData, p: PushPayload) => {
            pushes.push(`${s.endpoint}: ${p.body}`);
            return 'sent' as const;
          },
        }
      : {}),
  };
  const manager = new RoomManager(opts);
  const names = ['Anna', 'Bram', 'Cem'];
  const conns = Array.from({ length: humans }, () => new FakeConn());
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna' });
  const code = conns[0]!.last('welcome')!.code;
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: names[i + 1]! }));
  send(conns[0]!, { type: 'settings', settings: { turnSeconds } });
  const room = () => manager.rooms.get(code)!;
  const you = (c: FakeConn) => c.last('room')!.room.you!;
  const connFor = (id: number) => conns.find((c) => you(c) === id)!;
  const member = (id: number) => room().members.find((m) => m.id === id)!;
  const proof = (phone: string) => smsProof('geheim', phone);
  /** Sms aan voor de speler achter `c` met een bevestigd nummer (zoals de browser dat doorgeeft). */
  const smsOn = (c: FakeConn, phone = '+31612345678') => send(c, { type: 'sms', phone, proof: proof(phone) });
  const play = (p: number) => send(connFor(p), { type: 'action', seq: 1, action: legalActions(room().game!, p)[0]! });
  const later = (ms: number) => {
    time.now += ms;
    manager.tick();
  };
  return { manager, conns, send, code, room, time, connFor, member, texts, pushes, smsOn, play, later, store, opts };
}

describe('sms-tekst', () => {
  it('alleen tekens die in één gewone sms passen', () => {
    expect(smsSafe('Beëindig je beurt ✨ – “nu”…')).toBe('Beeindig je beurt - "nu"...');
    expect(smsSafe('Één café, Zoë 🏆')).toBe('Één café, Zoe'); // É en é staan in de tekenset, ë niet
    expect(smsSafe('Ça va, Jürgen? ñ à é')).toBe('Ça va, Jürgen? ñ à é'); // staan in de sms-tekenset
  });

  it('hooguit 160 tekens; de tekst wordt ingekort, de link blijft heel', () => {
    const link = 'https://eiland.example/?kamer=ABCDE';
    expect(smsText('Kort.', link)).toBe(`Kort. ${link}`);
    const long = smsText('Heel lang verhaal '.repeat(20), link);
    expect(long.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);
    expect(long.endsWith(`... ${link}`)).toBe(true);
    expect(smsText('x'.repeat(200)).length).toBe(SMS_MAX_LENGTH);
  });

  it('bewijs voor een bevestigd nummer', () => {
    const secret = smsSecretFrom('KEY123');
    expect(secret).not.toContain('KEY123');
    const proof = smsProof(secret, '+31612345678');
    expect(proof).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(checkSmsProof(secret, '+31612345678', proof)).toBe(true);
    expect(checkSmsProof(secret, '+31612345679', proof)).toBe(false);
    expect(checkSmsProof(smsSecretFrom('ANDER'), '+31612345678', proof)).toBe(false);
    expect(checkSmsProof(secret, '+31612345678', 'kort')).toBe(false);
  });

  it('stille uren in Nederlandse tijd, ook met winter- en zomertijd', () => {
    expect(dutchHour(Date.UTC(2026, 5, 1, 10, 0))).toBe(12); // zomer: UTC+2
    expect(dutchHour(Date.UTC(2026, 0, 15, 10, 0))).toBe(11); // winter: UTC+1
    const quiet = { from: 23, to: 8 };
    expect(quietUntil(Date.UTC(2026, 5, 1, 10, 0), quiet)).toBeNull();
    expect(quietUntil(Date.UTC(2026, 5, 1, 21, 30), quiet)).toBe(Date.UTC(2026, 5, 2, 6, 0)); // 23:30 → 08:00
    expect(quietUntil(Date.UTC(2026, 0, 15, 5, 12), quiet)).toBe(Date.UTC(2026, 0, 15, 7, 0)); // 06:12 → 08:00
    expect(quietUntil(Date.UTC(2026, 5, 1, 21, 30), null)).toBeNull();
  });

  it('afzendernaam: 1–11 letters, cijfers of spaties', () => {
    expect(validSender('Eiland')).toBe(true);
    expect(validSender('Eiland 2')).toBe(true);
    expect(validSender('123')).toBe(false);
    expect(validSender('Eiland-spel')).toBe(false);
    expect(validSender('Heel lang eiland')).toBe(false);
  });

  it('Telnyx: POST /v2/messages met afzender, nummer, tekst en messaging profile; fouten zonder nummer in de log', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const logs: string[] = [];
    let status = 200;
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(status === 200 ? { data: {} } : { errors: [{ title: 'Invalid destination', detail: 'nope' }] }), {
        status,
      });
    }) as unknown as typeof globalThis.fetch;
    const send = telnyxSender({ apiKey: 'KEY', profileId: 'profiel-1', from: 'Eiland', log: (m) => logs.push(m), fetch });
    expect(await send('+31612345678', 'Hallo')).toBe('sent');
    expect(calls[0]!.url).toBe('https://api.telnyx.com/v2/messages');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer KEY');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      from: 'Eiland',
      to: '+31612345678',
      text: 'Hallo',
      messaging_profile_id: 'profiel-1',
    });
    status = 422;
    expect(await send('+31612345678', 'Hallo')).toBe('failed');
    expect(logs).toEqual(['sms mislukt (HTTP 422: Invalid destination (nope))']);
    expect(logs.join()).not.toContain('612345678');
  });
});

describe('sms-seintjes', () => {
  it('nummer bevestigen met een code; het bewijs werkt daarna ook in een ander spel', async () => {
    const { manager, conns, send, member, texts } = setup();
    const anna = conns[0]!;
    expect(anna.last('welcome')!.sms).toBe(true);
    send(anna, { type: 'smsCode', phone: '12345' });
    expect(anna.last('sms')).toEqual({
      type: 'sms',
      status: 'error',
      message: 'Vul een Nederlands mobiel nummer in, bijvoorbeeld 06 12345678.',
    });

    send(anna, { type: 'smsCode', phone: '06-1234 5678' });
    await flush();
    expect(texts).toHaveLength(1);
    expect(texts[0]!.to).toBe('+31612345678');
    const code = /code voor Eiland: (\d{6})\./.exec(texts[0]!.text)![1]!;
    expect(texts[0]!.text).toBe(
      `Je code voor Eiland: ${code}. Hij is 10 minuten geldig. Niet zelf aangevraagd? Dan kun je deze sms negeren.`,
    );
    expect(anna.last('sms')).toEqual({ type: 'sms', status: 'codeSent', phone: '+31612345678' });

    const wrong = code === '000000' ? '111111' : '000000';
    send(anna, { type: 'smsVerify', code: wrong });
    expect(anna.last('sms')).toEqual({ type: 'sms', status: 'error', message: 'Die code klopt niet. Kijk nog eens in de sms.' });
    send(anna, { type: 'smsVerify', code });
    const on = anna.last('sms') as Extract<ServerMessage, { type: 'sms'; status: 'on' }>;
    expect(on).toEqual({ type: 'sms', status: 'on', phone: '+31612345678', proof: smsProof('geheim', '+31612345678') });
    expect(member(0).sms).toBe('+31612345678');
    // Nog eens dezelfde code: die is op.
    send(anna, { type: 'smsVerify', code });
    expect(anna.last('sms')).toEqual({ type: 'sms', status: 'error', message: 'Deze code is verlopen. Vraag een nieuwe aan.' });

    // Een ander spel: het bewijs is genoeg, geen nieuwe code nodig.
    const other = new FakeConn();
    send(other, { type: 'create', name: 'Anna' });
    send(other, { type: 'sms', phone: '+31612345678', proof: on.proof! });
    expect(other.last('sms')).toEqual({ type: 'sms', status: 'on', phone: '+31612345678' });
    const otherRoom = manager.rooms.get(other.last('welcome')!.code)!;
    expect(otherRoom.members[0]!.sms).toBe('+31612345678');
    // Met een vals bewijs niet.
    send(other, { type: 'sms', phone: '+31687654321', proof: on.proof! });
    expect(other.last('sms')).toEqual({ type: 'sms', status: 'invalid' });
    expect(otherRoom.members[0]!.sms).toBe('+31612345678');
    expect(texts).toHaveLength(1);
  });

  it('te vaak een verkeerde code, te veel codes, verlopen, en toeschouwers', async () => {
    const { conns, send, code, time, texts } = setup();
    const anna = conns[0]!;
    const codeIn = (i: number) => /(\d{6})/.exec(texts[i]!.text)![1]!;
    send(anna, { type: 'smsCode', phone: '0612345678' });
    await flush();
    const wrong = ['000000', '111111', '222222', '333333', '444444', '555555'].filter((c) => c !== codeIn(0)).slice(0, 5);
    for (const c of wrong.slice(0, 4)) send(anna, { type: 'smsVerify', code: c });
    expect(anna.last('sms')).toEqual({ type: 'sms', status: 'error', message: 'Die code klopt niet. Kijk nog eens in de sms.' });
    send(anna, { type: 'smsVerify', code: wrong[4]! });
    expect(anna.last('sms')).toEqual({ type: 'sms', status: 'error', message: 'Te vaak een verkeerde code. Vraag een nieuwe aan.' });
    send(anna, { type: 'smsVerify', code: codeIn(0) }); // de goede helpt nu niet meer
    expect(anna.last('sms')).toEqual({ type: 'sms', status: 'error', message: 'Deze code is verlopen. Vraag een nieuwe aan.' });

    send(anna, { type: 'smsCode', phone: '0612345678' });
    await flush();
    time.now += 11 * MIN;
    send(anna, { type: 'smsVerify', code: codeIn(1) });
    expect(anna.last('sms')).toEqual({ type: 'sms', status: 'error', message: 'Deze code is verlopen. Vraag een nieuwe aan.' });
    send(anna, { type: 'smsCode', phone: '0612345678' });
    send(anna, { type: 'smsCode', phone: '0612345678' }); // de vierde binnen een uur
    expect(anna.last('sms')).toEqual({
      type: 'sms',
      status: 'error',
      message: 'Je hebt net al een paar codes gevraagd. Probeer het over een uur nog eens.',
    });
    await flush();
    expect(texts).toHaveLength(3);

    const watcher = new FakeConn();
    send(conns[0]!, { type: 'start' });
    send(watcher, { type: 'join', code, name: 'Kijker' });
    send(watcher, { type: 'smsCode', phone: '0687654321' });
    expect(watcher.last('error')!.code).toBe('SPECTATOR');
  });

  it('wie aan zet is en Eiland niet open heeft, krijgt na 3 minuten één sms met een link', async () => {
    const { manager, conns, send, room, code, connFor, member, texts, smsOn, play, later } = setup();
    for (const c of conns) smsOn(c, c === conns[0] ? '+31611111111' : '+31622222222');
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const second = 1 - first;
    manager.disconnect(connFor(second));
    play(first);
    play(first); // dorp en weg: de ander is aan de beurt
    later(2 * MIN);
    expect(texts).toEqual([]);
    later(MIN);
    await flush();
    expect(texts).toEqual([
      {
        to: member(second).sms!,
        text: `Spel van Anna: Jij mag je dorp en weg plaatsen. Je hebt nog 24 uur. https://eiland.example/?kamer=${code}`,
      },
    ]);
    later(10 * MIN);
    expect(texts).toHaveLength(1); // één per situatie
    expect(member(second).smsSent).toBeTruthy();
  });

  it('even komen kijken = gezien: geen sms, ook niet als je daarna weer weggaat', async () => {
    const { manager, conns, send, room, code, connFor, member, texts, smsOn, play, later } = setup();
    for (const c of conns) smsOn(c);
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const second = 1 - first;
    const token = connFor(second).last('welcome')!.token!;
    manager.disconnect(connFor(second));
    play(first);
    play(first);
    const back = new FakeConn();
    send(back, { type: 'resume', code, token });
    later(1_000);
    later(1_500); // ruim 2 seconden in beeld
    manager.disconnect(back);
    later(5 * MIN);
    await flush();
    expect(texts).toEqual([]);
    expect(member(second).smsSent).toBeTruthy();
  });

  it('verbonden op de achtergrond (Eiland niet in beeld) telt niet als kijken', async () => {
    const { manager, conns, send, room, code, connFor, texts, smsOn, play, later } = setup();
    for (const c of conns) smsOn(c);
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const second = 1 - first;
    const token = connFor(second).last('welcome')!.token!;
    manager.disconnect(connFor(second));
    play(first);
    play(first);
    // De browser verbindt op de achtergrond opnieuw en meldt meteen dat Eiland niet in beeld is.
    const background = new FakeConn();
    send(background, { type: 'resume', code, token });
    send(background, { type: 'presence', visible: false });
    later(3 * MIN);
    await flush();
    expect(texts).toHaveLength(1);
  });

  it("'s nachts niet: de sms wacht tot 8 uur 's ochtends (als het dan nog klopt)", async () => {
    const { manager, conns, send, room, time, connFor, texts, smsOn, play, later } = setup();
    time.now = Date.UTC(2026, 5, 1, 20, 50); // 22:50 in Nederland
    for (const c of conns) smsOn(c);
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    manager.disconnect(connFor(1 - first));
    play(first);
    play(first);
    later(15 * MIN); // 23:05: stil
    await flush();
    expect(texts).toEqual([]);
    time.now = Date.UTC(2026, 5, 2, 5, 55); // 07:55
    manager.tick();
    expect(texts).toEqual([]);
    later(5 * MIN); // 08:00
    await flush();
    expect(texts).toHaveLength(1);
  });

  it('met pushmeldingen aan komt de sms pas na 20 minuten', async () => {
    const { manager, conns, send, room, connFor, texts, pushes, smsOn, play, later } = setup({ push: true });
    for (const c of conns) {
      smsOn(c);
      send(c, { type: 'push', subscription: { endpoint: `https://push.example.com/${c.id}`, keys: { p256dh: 'BPk3', auth: 'a1' } } });
    }
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    manager.disconnect(connFor(1 - first));
    play(first);
    play(first);
    expect(pushes).toHaveLength(1); // de pushmelding meteen
    later(19 * MIN);
    await flush();
    expect(texts).toEqual([]);
    later(MIN);
    await flush();
    expect(texts).toHaveLength(1);
  });

  it('niet bij een spel samen online, niet als het al voorbij is, en uitzetten werkt', async () => {
    const live = setup({ turnSeconds: 120 });
    for (const c of live.conns) live.smsOn(c);
    live.send(live.conns[0]!, { type: 'start' });
    const first = live.room().game!.currentPlayer;
    live.manager.disconnect(live.connFor(1 - first));
    live.play(first);
    live.play(first);
    live.later(5 * MIN);
    await flush();
    expect(live.texts).toEqual([]);

    const s = setup();
    for (const c of s.conns) s.smsOn(c);
    s.send(s.conns[0]!, { type: 'start' });
    const p = s.room().game!.currentPlayer;
    const other = s.connFor(1 - p);
    s.send(other, { type: 'sms', phone: null });
    expect(s.member(1 - p).sms).toBeNull();
    s.manager.disconnect(other);
    s.play(p);
    s.play(p);
    s.later(5 * MIN);
    await flush();
    expect(s.texts).toEqual([]);
  });

  it('klopt het niet meer als de sms zou gaan (iemand ging weer weg), dan geen sms', async () => {
    const { manager, conns, send, code, texts, smsOn, later } = setup({ humans: 1 });
    const host = conns[0]!;
    send(host, { type: 'settings', settings: { playerCount: 2 } });
    smsOn(host);
    manager.disconnect(host);
    const bram = new FakeConn();
    send(bram, { type: 'join', code, name: 'Bram' }); // vol: sms klaargezet
    later(MIN);
    send(bram, { type: 'leave' }); // niet meer vol
    later(3 * MIN);
    await flush();
    expect(texts).toEqual([]);
  });

  it('limiet per dag (codes tellen mee)', async () => {
    const { manager, conns, send, room, connFor, texts, smsOn, play, later } = setup({ perDay: 1 });
    send(conns[1]!, { type: 'smsCode', phone: '0699999999' }); // telt mee
    await flush();
    for (const c of conns) smsOn(c);
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    manager.disconnect(connFor(1 - first));
    play(first);
    play(first);
    later(3 * MIN);
    await flush();
    expect(texts).toHaveLength(1); // alleen de code
  });

  it('het nummer wordt bewaard en een geplande sms gaat ook na een herstart', async () => {
    const store = new MemoryStore();
    const { manager, conns, send, room, code, connFor, member, smsOn, play, opts, time } = setup({ store });
    for (const c of conns) smsOn(c);
    send(conns[0]!, { type: 'start' });
    const first = room().game!.currentPlayer;
    const second = 1 - first;
    manager.disconnect(connFor(second));
    play(first);
    play(first);
    await store.flush();
    const stored = (await store.load())[0]!.room.members.find((m) => m.id === second)!;
    expect(stored.sms).toBe(member(second).sms);

    // Herstart vóór de sms de deur uit ging.
    const texts: string[] = [];
    const again = new RoomManager({ ...opts, sms: async (_to: string, text: string) => (texts.push(text), 'sent' as const) });
    again.restore(await store.load());
    time.now += 3 * MIN;
    again.tick();
    await flush();
    expect(texts).toEqual([`Spel van Anna: Jij mag je dorp en weg plaatsen. Je hebt nog 24 uur. https://eiland.example/?kamer=${code}`]);
  });

  it('de host krijgt een sms als iedereen er is (en hij er niet is)', async () => {
    const { manager, conns, send, room, code, texts, smsOn, later } = setup({ humans: 1 });
    const host = conns[0]!;
    send(host, { type: 'settings', settings: { playerCount: 2 } });
    smsOn(host);
    manager.disconnect(host);
    send(new FakeConn(), { type: 'join', code, name: 'Bram' });
    later(3 * MIN);
    await flush();
    expect(texts).toEqual([
      { to: '+31612345678', text: `Spel van Anna: Iedereen is er (Bram): start het spel. https://eiland.example/?kamer=${code}` },
    ]);
    expect(room().status).toBe('lobby');
  });

  it('zonder Telnyx: geen sms (en de browser weet dat)', () => {
    const manager = new RoomManager({ now: () => NOON });
    const conn = new FakeConn();
    manager.handle(conn, { type: 'create', name: 'Anna' });
    expect(conn.last('welcome')!.sms).toBe(false);
    manager.handle(conn, { type: 'smsCode', phone: '0612345678' });
    expect(conn.last('sms')).toEqual({ type: 'sms', status: 'error', message: 'De server kan op dit moment geen sms sturen.' });
  });
});
