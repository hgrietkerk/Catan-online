import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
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

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

function setup() {
  const time = { now: Date.UTC(2026, 11, 1, 12) };
  const store = new MemoryStore();
  const make = () => new RoomManager({ now: () => time.now, store, botDelayMs: 0 });
  const manager = make();
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  const hans = new FakeConn();
  send(hans, { type: 'create', name: 'Hans', pin: '1234' });
  const code = hans.last('welcome')!.code;
  send(hans, { type: 'addBot' });
  send(hans, { type: 'start' });
  return { time, store, make, manager, send, hans, code };
}

describe('laatst actief', () => {
  it('een herstart van de server (nieuwe versie) telt niet als activiteit', async () => {
    const { time, store, make, manager, hans, code } = setup();
    const started = time.now;
    manager.disconnect(hans);
    const gone = time.now;
    expect(manager.rooms.get(code)!.lastActivity).toBe(gone);

    time.now += 2 * DAY; // nieuwe versie uitgerold
    const restarted = make();
    restarted.restore(await store.load());
    expect(restarted.rooms.get(code)!.lastActivity).toBe(gone);
    expect(restarted.liveGames()[0]!.at).toBe(gone);
    expect(restarted.adminRooms()[0]).toMatchObject({ created: started, at: gone });

    // En het opruimen telt gewoon door: na 3 dagen zonder spelers is het spel weg, ook na nog een herstart.
    time.now += 12 * HOUR;
    const again = make();
    again.restore(await store.load());
    expect(again.sweep()).toBe(0);
    time.now += 13 * HOUR;
    expect(again.sweep()).toBe(1);
    expect(again.rooms.has(code)).toBe(false);
  });

  it('kamers van vóór dit veld: laatst opgeslagen geldt als laatst actief', async () => {
    const { time, store, make, code } = setup();
    const saved = (await store.load())[0]!;
    const { lastActivity: _drop, ...old } = saved.room;
    time.now += 5 * DAY;
    const restarted = make();
    restarted.restore([{ ...saved, room: old }]);
    expect(restarted.rooms.get(code)!.lastActivity).toBe(old.updatedAt);
  });

  it('meekijken is geen activiteit; een speler die iets doet wel', () => {
    const { time, manager, send, hans, code } = setup();
    manager.disconnect(hans);
    const gone = time.now;
    time.now += HOUR;
    const oma = new FakeConn();
    send(oma, { type: 'watch', code, name: 'Oma' });
    send(oma, { type: 'chat', text: 'Is hier nog iemand?' });
    manager.disconnect(oma);
    expect(manager.rooms.get(code)!.lastActivity).toBe(gone);

    time.now += HOUR;
    const back = new FakeConn();
    send(back, { type: 'resume', code, token: hans.last('welcome')!.token! });
    expect(manager.rooms.get(code)!.lastActivity).toBe(time.now);
  });
});
