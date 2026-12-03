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

function setup(training: boolean) {
  const manager = new RoomManager({ now: () => 1_000_000, store: new MemoryStore(), botDelayMs: 0 });
  const conns = [new FakeConn(), new FakeConn()];
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(conns[0]!, { type: 'create', name: 'Anna', pin: '1234' });
  const code = conns[0]!.last('welcome')!.code;
  send(conns[1]!, { type: 'join', code, name: 'Bram', pin: '5678' });
  send(conns[0]!, { type: 'settings', settings: { training, turnSeconds: null } });
  send(conns[0]!, { type: 'start' });
  const game = manager.rooms.get(code)!.game!;
  const byId = (id: number) => conns.find((c) => c.last('room')!.room.you === id)!;
  return { manager, conns, send, code, game, byId };
}

describe('trainingsmodus', () => {
  it('stuurt elke speler het advies van de ultra-bot; wie niets hoeft te doen krijgt null', () => {
    const { send, code, game, byId } = setup(true);
    const mine = byId(game.currentPlayer);
    const other = byId(1 - game.currentPlayer);
    const advice = mine.last('game')!.advice!;
    expect(advice.action?.type).toBe('placeSettlement');
    expect(advice.title).toMatch(/^Zet je eerste dorp bij /);
    expect(other.last('game')!.advice).toBeNull();

    // Het advies is een geldige zet.
    send(mine, { type: 'action', seq: 1, action: advice.action! });
    expect(mine.last('rejected')).toBeUndefined();
    expect(mine.last('game')!.advice!.action?.type).toBe('placeRoad');

    // Toeschouwers krijgen geen advies.
    const spectator = new FakeConn();
    send(spectator, { type: 'join', code, name: 'Kijker' });
    expect(spectator.last('game')).toBeDefined();
    expect(spectator.last('game')!.advice).toBeUndefined();
  });

  it('zonder trainingsmodus geen advies', () => {
    const { conns } = setup(false);
    for (const c of conns) expect(c.last('game')!.advice).toBeUndefined();
  });

  it('kan alleen in de wachtkamer aan of uit', () => {
    const { conns, send, manager, code } = setup(false);
    send(conns[0]!, { type: 'settings', settings: { training: true } });
    expect(conns[0]!.last('error')).toBeDefined();
    expect(manager.rooms.get(code)!.settings.training).toBe(false);
  });
});
