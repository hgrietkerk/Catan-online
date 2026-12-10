import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import { inviteDescription, inviteTitle, turnNudgeDescription, turnNudgeTitle } from '@catan-online/protocol';
import { describe, expect, it } from 'vitest';
import { RoomManager, type Connection } from '../src/rooms.js';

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
  const manager = new RoomManager({ botDelayMs: 0 });
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  const host = new FakeConn();
  send(host, { type: 'create', name: 'Hans Guido' });
  const code = host.last('welcome')!.code;
  const room = () => manager.rooms.get(code)!;
  const join = (name: string) => {
    const c = new FakeConn();
    send(c, { type: 'join', code, name });
    return c;
  };
  return { manager, send, host, code, room, join };
}

describe('aantal spelers: alleen de host start', () => {
  it('start nooit vanzelf, ook niet als het gekozen aantal compleet is; alleen de host kan starten', () => {
    const { send, host, room, join } = setup();
    send(host, { type: 'settings', settings: { playerCount: 4 } });
    join('Anna');
    const bram = join('Bram');
    const cem = join('Cem');
    expect(room().status).toBe('lobby');
    expect(room().members).toHaveLength(4);

    // Een andere speler kan niet starten.
    send(cem, { type: 'start' });
    expect(cem.last('error')!.code).toBe('NOT_HOST');
    expect(room().status).toBe('lobby');

    // Vol: wie daarna de link opent, kan er niet meer bij.
    expect(join('Dewi').last('error')!.code).toBe('ROOM_FULL');

    send(host, { type: 'start' });
    expect(room().status).toBe('playing');
    expect(room().game!.players).toHaveLength(4);
    expect(bram.last('game')).toBeDefined();
    // Wie nu de link opent, kijkt mee.
    expect(join('Eva').last('room')!.room.you).toBeNull();
  });

  it('ook met bots start het spel niet vanzelf', () => {
    const { send, host, room, join } = setup();
    send(host, { type: 'settings', settings: { playerCount: 3 } });
    join('Anna');
    send(host, { type: 'addBot' });
    expect(room().members).toHaveLength(3);
    expect(room().status).toBe('lobby');
  });

  it('de kamer is vol bij het gekozen aantal; het aantal kan niet onder het aantal aanwezigen', () => {
    const { send, host, room, join } = setup();
    join('Anna');
    join('Bram');
    send(host, { type: 'settings', settings: { playerCount: 2 } });
    expect(host.last('error')!.code).toBe('INVALID_SETTINGS');
    expect(room().settings.playerCount).toBeNull();

    // Precies het aantal aanwezigen: vol.
    send(host, { type: 'settings', settings: { playerCount: 3 } });
    expect(room().status).toBe('lobby');
    const fourth = join('Cem');
    expect(fourth.last('error')!.code).toBe('ROOM_FULL');
    send(host, { type: 'addBot' });
    expect(host.last('error')!.code).toBe('ROOM_FULL');
    expect(room().status).toBe('lobby');
    send(host, { type: 'start' });
    expect(room().status).toBe('playing');
  });

  it('zonder gekozen aantal start de host zelf (tot 6 spelers)', () => {
    const { room, join } = setup();
    for (const name of ['A', 'B', 'C', 'D', 'E']) join(name);
    expect(room().status).toBe('lobby');
    expect(join('F').last('error')!.code).toBe('ROOM_FULL');
  });
});

describe('uitnodiging', () => {
  it('samenvatting van de kamer: host, spelers en instellingen', () => {
    const { manager, send, host, code, join } = setup();
    send(host, { type: 'settings', settings: { playerCount: 4, turnSeconds: 24 * 3600, chatFilter: false } });
    join('Anna');
    const preview = manager.preview(code)!;
    expect(preview).toMatchObject({
      code,
      status: 'lobby',
      host: 'Hans Guido',
      players: [
        { name: 'Hans Guido', bot: false },
        { name: 'Anna', bot: false },
      ],
      settings: { playerCount: 4, turnSeconds: 86400, chatFilter: false },
    });
    expect(manager.preview('ZZZZZ')).toBeNull();
    expect(inviteTitle(preview.host)).toBe('Hans Guido nodigt je uit voor een rondje Eiland');
    expect(inviteDescription(preview)).toBe(
      '4 spelers · 24 uur per beurt (op je gemak) · chat zonder filter (18+). Tik op de link om mee te doen.',
    );
  });

  it('beschrijving zonder gekozen aantal, met huisregel en voor een lopend spel', () => {
    const { manager, send, host, code, join } = setup();
    send(host, { type: 'settings', settings: { victoryPoints: 12 } });
    expect(inviteDescription(manager.preview(code)!)).toBe(
      '2 tot 6 spelers · 2 minuten per beurt · nette chat · tot 12 punten. Tik op de link om mee te doen.',
    );
    join('Anna');
    send(host, { type: 'start' });
    expect(inviteDescription(manager.preview(code)!)).toBe('Het spel is al begonnen: tik op de link om mee te kijken.');
  });
});

describe('seintje aan wie aan zet is', () => {
  it('naam van een speler in een lopend spel; geen bots, geen wachtkamer', () => {
    const { manager, send, host, code, room, join } = setup();
    join('Anna');
    send(host, { type: 'addBot' });
    expect(manager.playerName(code, 0)).toBeNull(); // nog in de wachtkamer
    send(host, { type: 'start' });
    // Bij de start krijgt iedereen een plek; de volgorde is willekeurig.
    const id = (name: string) => room().members.find((m) => m.name === name)!.id;
    const bot = room().members.find((m) => m.bot)!.id;
    expect(manager.playerName(code, id('Hans Guido'))).toBe('Hans Guido');
    expect(manager.playerName(code, id('Anna'))).toBe('Anna');
    expect(manager.playerName(code, bot)).toBeNull();
    expect(manager.playerName(code, 3)).toBeNull();
    expect(manager.playerName('ZZZZZ', 0)).toBeNull();
    expect(turnNudgeTitle('Anna')).toBe('Anna, je bent aan zet in Eiland');
    const preview = manager.preview(code)!;
    expect(turnNudgeDescription(preview)).toBe('Spel van Hans Guido: het spel wacht op jou. Tik op de link om verder te spelen.');
    expect(turnNudgeDescription({ ...preview, settings: { ...preview.settings, name: 'Familie' } })).toBe(
      'Familie: het spel wacht op jou. Tik op de link om verder te spelen.',
    );
  });
});
