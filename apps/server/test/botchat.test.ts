import type { ChatMessage, ClientMessage, ServerMessage } from '@catan-online/protocol';
import { describe, expect, it, vi } from 'vitest';
import {
  botChatRequest,
  cleanReply,
  CONVERSATION_MS,
  mentionedBot,
  pickResponder,
  type BotChatRequest,
} from '../src/botchat.js';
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
  all<T extends ServerMessage['type']>(type: T): Msg<T>[] {
    return this.messages.filter((m): m is Msg<T> => m.type === type);
  }
  last<T extends ServerMessage['type']>(type: T): Msg<T> | undefined {
    return this.all(type).at(-1);
  }
  /** Alle chatberichten die deze verbinding kreeg (zonder de herhaling bij binnenkomst). */
  chat(): ChatMessage[] {
    return this.all('chat')
      .filter((m) => !m.replay)
      .flatMap((m) => m.messages);
  }
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

const ADA = { id: 1, name: 'Bot Ada' };
const BO = { id: 2, name: 'Bot Bo' };
const msg = (from: string, player: number | null, text: string, at = 0): ChatMessage => ({ from, player, text, at });

describe('pratende bots: wie antwoordt er?', () => {
  it('een bot die je bij naam noemt (los woord, hoofdletters maken niet uit; de eerst genoemde telt)', () => {
    expect(mentionedBot('Hoi Ada', [ADA, BO])).toBe(1);
    expect(mentionedBot('hé BOT BO, en ada?', [ADA, BO])).toBe(2);
    expect(mentionedBot('@ada wat vind jij?', [ADA, BO])).toBe(1);
    expect(mentionedBot('Bo!', [ADA, BO])).toBe(2);
    expect(mentionedBot('ik heb een adapter nodig voor de boot', [ADA, BO])).toBeNull();
  });

  it('aangesproken > gesprek loopt door > als enige mens antwoordt er altijd een', () => {
    const base = { bots: [ADA, BO], now: 10 * 60_000, random: () => 0.99 };
    const hoi = msg('Anna', 0, 'Hoi Ada');
    expect(pickResponder({ ...base, message: hoi, chat: [hoi], humans: 3 })).toBe(1);

    // Bo zei net iets: het gesprek met Bo loopt door, ook met meer mensen aan tafel.
    const bo = msg('Bot Bo', 2, 'Goeie worp!', base.now - 30_000);
    const reply = msg('Anna', 0, 'Dank je!');
    expect(pickResponder({ ...base, message: reply, chat: [bo, reply], humans: 3 })).toBe(2);
    // ...maar niet als dat al lang geleden is.
    const old = { ...bo, at: base.now - CONVERSATION_MS - 1 };
    expect(pickResponder({ ...base, message: reply, chat: [old, reply], humans: 3 })).toBeNull();

    // Als enige mens: wie het laatst iets zei, anders een willekeurige bot.
    const between = msg('Anna', 0, 'Pff', base.now - 20_000);
    expect(pickResponder({ ...base, message: reply, chat: [old, between, reply], humans: 1 })).toBe(2);
    expect(pickResponder({ ...base, message: reply, chat: [reply], humans: 1 })).toBe(2);
    expect(pickResponder({ ...base, message: reply, chat: [reply], humans: 1, random: () => 0 })).toBe(1);

    // Een mens die toevallig "Bot Bo" heet, telt niet als bot.
    const fake = msg('Bot Bo', 0, 'Haha', base.now - 1000);
    expect(pickResponder({ ...base, message: reply, chat: [fake, reply], humans: 3 })).toBeNull();
    expect(pickResponder({ ...base, bots: [], message: hoi, chat: [hoi], humans: 1 })).toBeNull();
  });

  it('het antwoord wordt opgeschoond; een streepje betekent: niets zeggen', () => {
    expect(cleanReply('Bot Ada: "Hoi Anna!"', 'Bot Ada')).toBe('Hoi Anna!');
    expect(cleanReply('Ada:  Mooie\nworp.', 'Bot Ada')).toBe('Mooie worp.');
    expect(cleanReply(' - ', 'Bot Ada')).toBeNull();
    expect(cleanReply('', 'Bot Ada')).toBeNull();
    const long = cleanReply('x'.repeat(400), 'Bot Ada')!;
    expect(long).toHaveLength(300);
    expect(long.endsWith('…')).toBe(true);
  });
});

function setup(options: { chatter?: (r: BotChatRequest) => Promise<string | null>; humans?: number; bots?: number } & Record<string, unknown> = {}) {
  let time = 1_000_000;
  const log = vi.fn();
  const chatter = vi.fn(options.chatter ?? (async () => 'Hoi Anna, leuk dat je er bent!'));
  const manager = new RoomManager({
    now: () => time,
    store: new MemoryStore(),
    botDelayMs: 0,
    botChat: chatter,
    log,
    ...options,
  });
  const conns = Array.from({ length: options.humans ?? 1 }, () => new FakeConn());
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna' });
  const code = conns[0]!.last('welcome')!.code;
  conns.slice(1).forEach((c, i) => send(c, { type: 'join', code, name: ['Bram', 'Cem'][i]! }));
  for (let i = 0; i < (options.bots ?? 1); i++) send(conns[0]!, { type: 'addBot' });
  const later = async (ms: number) => {
    time += ms;
    manager.tick();
    await flush();
  };
  return { manager, conns, send, code, chatter, log, later, room: () => manager.rooms.get(code)! };
}

describe('pratende bots in een kamer', () => {
  it('na wat bedenktijd antwoordt de aangesproken bot in de chat, voor iedereen', async () => {
    const { conns, send, chatter, later } = setup({ humans: 2 });
    expect(conns[0]!.last('welcome')!.botChat).toBe(true);
    send(conns[0]!, { type: 'chat', text: 'Hoi Ada, klaar voor een potje?' });
    await later(500);
    expect(chatter).not.toHaveBeenCalled();
    await later(1000);
    expect(chatter).toHaveBeenCalledTimes(1);
    const request = chatter.mock.calls[0]![0];
    expect(request.name).toBe('Bot Ada');
    expect(request.system).toContain('Je bent Bot Ada');
    expect(request.prompt).toContain('Anna: Hoi Ada, klaar voor een potje?');
    expect(request.prompt).toContain('als antwoord op Anna');
    expect(request.prompt).toContain('wachtkamer');
    for (const c of conns) {
      expect(c.chat().at(-1)).toMatchObject({ from: 'Bot Ada', player: 2, text: 'Hoi Anna, leuk dat je er bent!' });
    }
  });

  it('met meer mensen aan tafel zwijgen de bots tot je ze aanspreekt', async () => {
    const { conns, send, chatter, later } = setup({ humans: 2 });
    send(conns[1]!, { type: 'chat', text: 'Anna, jij begint?' });
    await later(5000);
    expect(chatter).not.toHaveBeenCalled();
  });

  it('als enige mens tegen bots antwoordt er altijd een; snel achter elkaar typen geeft één antwoord', async () => {
    const { conns, send, chatter, later } = setup({ bots: 2 });
    send(conns[0]!, { type: 'chat', text: 'Hallo allemaal' });
    await later(1000);
    send(conns[0]!, { type: 'chat', text: 'Wie wint er vandaag?' });
    await later(1000);
    expect(chatter).not.toHaveBeenCalled();
    await later(600);
    expect(chatter).toHaveBeenCalledTimes(1);
    expect(chatter.mock.calls[0]![0].prompt).toContain('Anna: Hallo allemaal\nAnna: Wie wint er vandaag?');
  });

  it('in het spel: de bot ziet de stand en zijn eigen kaarten, niet die van anderen', async () => {
    const { manager, conns, send, chatter, later, room } = setup({ humans: 2 });
    send(conns[0]!, { type: 'settings', settings: { turnSeconds: null } });
    send(conns[0]!, { type: 'start' });
    const game = room().game!;
    const ada = room().members.find((m) => m.bot)!;
    const human = room().members.find((m) => !m.bot)!;
    game.players[ada.id]!.hand = { wood: 2, brick: 0, wool: 0, grain: 0, ore: 1 };
    game.players[human.id]!.hand = { wood: 0, brick: 3, wool: 0, grain: 4, ore: 0 };
    game.players[human.id]!.devCards = [{ type: 'monopoly', boughtOnTurn: 0 }];
    const other = room().members.find((m) => !m.bot && m !== human)!;
    room().events.push({ type: 'stolen', thief: human.id, victim: other.id, resource: 'ore' });
    send(conns[0]!, { type: 'chat', text: 'Ada, hoe sta je ervoor?' });
    await later(1500);
    const { prompt } = chatter.mock.calls[0]![0];
    expect(prompt).toContain('Jouw kaarten (geheim): 2 hout, 1 erts.');
    expect(prompt).toMatch(/Bot Ada \(jij\): \d+ punten, 3 kaarten in de hand/);
    expect(prompt).toContain('7 kaarten in de hand');
    expect(prompt).not.toContain('baksteen');
    expect(prompt).not.toContain('Monopolie');
    // Een diefstal tussen twee anderen: welke kaart, weet de bot niet.
    expect(prompt).not.toMatch(/stal 1 erts/);
    expect(manager.stats().botChatToday).toBe(1);
  });

  it('limieten: per kamer per uur en voor alle kamers samen per dag', async () => {
    const hour = setup({ botChatPerHour: 1 });
    hour.send(hour.conns[0]!, { type: 'chat', text: 'Ada?' });
    await hour.later(1500);
    hour.send(hour.conns[0]!, { type: 'chat', text: 'Ada??' });
    await hour.later(1500);
    expect(hour.chatter).toHaveBeenCalledTimes(1);
    hour.send(hour.conns[0]!, { type: 'chat', text: 'Ada, ben je er nog?' });
    await hour.later(60 * 60_000);
    expect(hour.chatter).toHaveBeenCalledTimes(2);

    const day = setup({ botChatPerDay: 1 });
    day.send(day.conns[0]!, { type: 'chat', text: 'Ada?' });
    await day.later(1500);
    day.send(day.conns[0]!, { type: 'chat', text: 'Ada??' });
    await day.later(1500);
    day.send(day.conns[0]!, { type: 'chat', text: 'Ada???' });
    await day.later(1500);
    expect(day.chatter).toHaveBeenCalledTimes(1);
    expect(day.log.mock.calls.filter(([m]) => String(m).includes('daglimiet'))).toHaveLength(1);
  });

  it('geen antwoord, een fout of een bot die vertrok: niets in de chat; het chatfilter geldt ook voor bots', async () => {
    const quiet = setup({ chatter: async () => null });
    quiet.send(quiet.conns[0]!, { type: 'chat', text: 'Ada?' });
    await quiet.later(1500);
    expect(quiet.conns[0]!.chat().map((m) => m.from)).toEqual(['Anna']);

    const broken = setup({ chatter: async () => Promise.reject(new Error('netwerk weg')) });
    broken.send(broken.conns[0]!, { type: 'chat', text: 'Ada?' });
    await broken.later(1500);
    expect(broken.log).toHaveBeenCalledWith('bot-chat: netwerk weg');
    expect(broken.room().botChatBusy).toBe(false);

    let answer: (text: string) => void = () => undefined;
    const slow = setup({ chatter: () => new Promise<string>((resolve) => (answer = resolve)) });
    slow.send(slow.conns[0]!, { type: 'chat', text: 'Ada?' });
    await slow.later(1500);
    const bot = slow.room().members.find((m) => m.bot)!;
    slow.send(slow.conns[0]!, { type: 'removePlayer', player: bot.id });
    answer('Daar ben ik!');
    await flush();
    expect(slow.conns[0]!.chat().map((m) => m.from)).toEqual(['Anna']);

    const rude = setup({ chatter: async () => 'Wat een kut-worp!' });
    rude.send(rude.conns[0]!, { type: 'chat', text: 'Ada?' });
    await rude.later(1500);
    expect(rude.conns[0]!.chat().at(-1)!.text).not.toContain('kut');
  });

  it('zonder koppeling met Claude zwijgen de bots', async () => {
    const { conns, send, later } = setup({ botChat: null });
    expect(conns[0]!.last('welcome')!.botChat).toBe(false);
    send(conns[0]!, { type: 'chat', text: 'Hoi Ada' });
    await later(5000);
    expect(conns[0]!.chat().map((m) => m.from)).toEqual(['Anna']);
  });
});

describe('het verzoek aan Claude', () => {
  it('vaste instructies: karakter, niveau, netjes of niet, en eerlijk spelen', () => {
    const request = botChatRequest({
      bot: 1,
      names: ['Anna', 'Bot Cas'],
      bots: [false, true],
      status: 'lobby',
      game: null,
      events: [],
      chat: [msg('Anna', 0, 'Hoi Cas')],
      victoryPoints: 10,
      botLevel: 'ultra',
      chatFilter: false,
      to: 'Anna',
    });
    expect(request.system).toContain('competitief');
    expect(request.system).toContain('ultra');
    expect(request.system).toContain('krachtterm mag');
    expect(request.system).toContain('Beloof dus niets');
    expect(request.system).toContain('Het spel heet Eiland');
    expect(request.prompt).toContain('Aan tafel: Anna, Bot Cas (jij).');
  });
});
