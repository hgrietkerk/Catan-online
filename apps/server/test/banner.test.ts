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
  all<T extends ServerMessage['type']>(type: T): Msg<T>[] {
    return this.messages.filter((m): m is Msg<T> => m.type === type);
  }
  last<T extends ServerMessage['type']>(type: T): Msg<T> | undefined {
    return this.all(type).at(-1);
  }
}

const HOUR = 3_600_000;

function setup(store = new MemoryStore()) {
  const time = { now: 1_000_000 };
  const manager = new RoomManager({ now: () => time.now, botDelayMs: 0, store });
  const anna = new FakeConn();
  const bram = new FakeConn();
  const send = (c: FakeConn, m: ClientMessage) => manager.handle(c, m);
  send(anna, { type: 'create', name: 'Anna' });
  const code = anna.last('welcome')!.code;
  send(bram, { type: 'join', code, name: 'Bram' });
  const room = () => manager.rooms.get(code)!;
  const banners = (c: FakeConn) => c.last('room')!.room.banners ?? [];
  const you = (c: FakeConn) => c.last('room')!.room.you!;
  return { manager, store, anna, bram, send, code, room, time, banners, you };
}

describe('spandoek', () => {
  it('vliegt bij iedereen, met afzender en eindtijd, en staat ook in de chat', () => {
    const { anna, bram, send, banners, time } = setup();
    send(anna, { type: 'banner', text: 'Wie ruilt er erts?', hours: 2 });
    for (const c of [anna, bram]) {
      expect(banners(c)).toEqual([
        { id: expect.any(String), player: 0, from: 'Anna', text: 'Wie ruilt er erts?', at: time.now, until: time.now + 2 * HOUR },
      ]);
      expect(c.last('chat')!.messages).toEqual([{ from: 'Anna', player: 0, text: 'Wie ruilt er erts?', at: time.now, banner: true }]);
    }
  });

  it('één per speler: een nieuw spandoek vervangt je vorige (niet eerder dan na een halve minuut)', () => {
    const { anna, bram, send, banners, time } = setup();
    send(anna, { type: 'banner', text: 'Eerste', hours: 1 });
    send(bram, { type: 'banner', text: 'Van Bram', hours: 4 });
    send(anna, { type: 'banner', text: 'Te snel', hours: 1 });
    expect(anna.last('error')!.code).toBe('TOO_SOON');
    expect(banners(bram).map((b) => b.text)).toEqual(['Eerste', 'Van Bram']);
    time.now += 30_000;
    send(anna, { type: 'banner', text: 'Tweede', hours: 8 });
    expect(banners(bram).map((b) => `${b.from}: ${b.text}`)).toEqual(['Bram: Van Bram', 'Anna: Tweede']);
    expect(banners(bram).find((b) => b.from === 'Anna')!.until).toBe(time.now + 8 * HOUR);
  });

  it('weghalen kan altijd, alleen je eigen spandoek', () => {
    const { anna, bram, send, banners } = setup();
    send(anna, { type: 'banner', text: 'Hallo', hours: 2 });
    send(bram, { type: 'banner', text: 'Hoi', hours: 2 });
    send(anna, { type: 'bannerDown' });
    expect(banners(bram).map((b) => b.text)).toEqual(['Hoi']);
    // De chatregel blijft staan.
    expect(bram.all('chat').flatMap((m) => m.messages).map((m) => m.text)).toEqual(['Hallo', 'Hoi']);
  });

  it('verdwijnt vanzelf als de tijd om is', () => {
    const { manager, anna, bram, send, banners, time, room } = setup();
    send(anna, { type: 'banner', text: 'Een uurtje', hours: 1 });
    time.now += HOUR - 1;
    manager.tick();
    expect(banners(bram)).toHaveLength(1);
    time.now += 1;
    manager.tick();
    expect(banners(bram)).toEqual([]);
    expect(room().banners).toEqual([]);
  });

  it('met de nette chat gaan grove woorden ook op het spandoek weg', () => {
    const { anna, bram, send, banners } = setup();
    send(anna, { type: 'banner', text: 'Wat een kankerzooi', hours: 1 });
    expect(banners(bram)[0]!.text).toBe('Wat een k*********');
    expect(bram.last('chat')!.messages[0]!.text).toBe('Wat een k*********');
  });

  it('toeschouwers kunnen geen spandoek laten vliegen', () => {
    const { anna, send, code, banners } = setup();
    send(anna, { type: 'start' });
    const kijker = new FakeConn();
    send(kijker, { type: 'join', code, name: 'Kijker' });
    send(kijker, { type: 'banner', text: 'Hoi', hours: 1 });
    expect(kijker.last('error')!.code).toBe('SPECTATOR');
    expect(banners(anna)).toEqual([]);
    // Wel zien ze wat er rondvliegt.
    send(anna, { type: 'banner', text: 'Voor iedereen', hours: 1 });
    expect(banners(kijker).map((b) => b.text)).toEqual(['Voor iedereen']);
  });

  it('de afzender klopt nog als de beurtvolgorde bij de start wordt geloot', () => {
    for (let i = 0; i < 6; i++) {
      const { anna, bram, send, banners, you, time } = setup();
      send(bram, { type: 'banner', text: 'Van Bram', hours: 1 });
      time.now += 1000;
      send(anna, { type: 'start' });
      const b = banners(anna)[0]!;
      expect(b.player).toBe(you(bram));
      expect(b.from).toBe('Bram');
    }
  });

  it('wordt bewaard en overleeft een herstart (verlopen spandoeken niet)', async () => {
    const { store, anna, bram, send, time, code } = setup();
    send(anna, { type: 'banner', text: 'Kort', hours: 1 });
    send(bram, { type: 'banner', text: 'Lang', hours: 4 });
    await store.flush();
    const later = { now: time.now + 2 * HOUR };
    const restarted = new RoomManager({ now: () => later.now, botDelayMs: 0, store });
    restarted.restore(await store.load());
    expect(restarted.rooms.get(code)!.banners.map((b) => b.text)).toEqual(['Lang']);
  });
});
