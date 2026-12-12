import { createGame, viewFor } from '@catan-online/engine';
import {
  DEFAULT_SETTINGS,
  type ClientMessage,
  type MyGame,
  type NextGame,
  type RoomInfo,
  type ServerMessage,
} from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Rematch } from '../src/components/OnlineScreen';
import { WinnerDialog } from '../src/components/WinnerDialog';
import { computeStats } from '../src/game/stats';
import { OnlineClient, type OnlineSnapshot } from '../src/online/client';
import { gameSummary, otherRooms } from '../src/online/myRooms';
import { loadSessions } from '../src/online/session';

// Eenvoudige localStorage voor de tests (vitest draait hier zonder browser).
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  },
});

const DAY = 24 * 60 * 60;

/** Het afgelopen spel van Anna, Bram en Cem, gezien door `you` (`null` = toeschouwer). */
function room({
  next,
  joined = [],
  you = 0 as number | null,
  turnSeconds = DAY as number | null,
}: { next?: NextGame; joined?: string[]; you?: number | null; turnSeconds?: number | null } = {}): RoomInfo {
  return {
    code: 'ABCDE',
    status: 'finished',
    players: ['Anna', 'Bram', 'Cem'].map((name, id) => ({
      id,
      name,
      connected: true,
      isHost: id === 0,
      bot: false,
      autopilot: false,
      rematch: joined.includes(name),
      key: `${id}`.repeat(8),
      call: null,
      pin: false,
    })),
    spectators: 0,
    you,
    settings: { ...DEFAULT_SETTINGS, turnSeconds },
    ...(next ? { next } : {}),
  };
}

const client = { rematch: () => {} } as unknown as OnlineClient;
const html = (r: RoomInfo) => renderToStaticMarkup(<Rematch room={r} client={client} onLeave={() => {}} />);

describe('nog een potje (na afloop)', () => {
  it('nog niemand: uitleg dat je naar een nieuwe wachtkamer gaat en de anderen zelf kiezen', () => {
    const out = html(room());
    expect(out).toContain('Nog een potje</button>');
    expect(out).toContain('nieuwe wachtkamer met dezelfde instellingen');
    expect(out).toContain('kiezen zelf of ze meedoen');
    expect(out).toContain('Naar het beginscherm');
  });

  it('iemand wacht al: aanschuiven bij die wachtkamer', () => {
    const out = html(room({ you: 2, joined: ['Bram'], next: { host: 'Bram', players: ['Bram', 'Bot Ada'], open: true } }));
    expect(out).toContain('Bram wil nog een potje. In de wachtkamer: Bram en Bot Ada.');
    expect(out).toContain('Doe mee met Bram</button>');
  });

  it('al aangeschoven: terug naar het volgende potje', () => {
    const out = html(room({ you: 0, joined: ['Bram', 'Anna'], next: { host: 'Bram', players: ['Bram', 'Bot Ada', 'Anna'], open: true } }));
    expect(out).toContain('Jij zit in het volgende potje, met Bram en Bot Ada.');
    expect(out).toContain('Naar het volgende potje</button>');
  });

  it('al begonnen of vol: zelf een nieuw potje beginnen', () => {
    const out = html(room({ you: 2, joined: ['Anna', 'Bram'], next: { host: 'Anna', players: ['Anna', 'Bram'], open: false } }));
    expect(out).toContain('Het volgende potje (Anna en Bram) is al begonnen of zit vol.');
    expect(out).toContain('Zelf een nieuw potje beginnen</button>');
  });

  it('toeschouwers zien hoe het ervoor staat, zonder knop', () => {
    expect(html(room({ you: null }))).not.toContain('Nog een potje</button>');
    const out = html(room({ you: null, next: { host: 'Bram', players: ['Bram'], open: true } }));
    expect(out).toContain('Bram wil nog een potje.');
    expect(out).not.toContain('Doe mee');
  });

  it('op je gemak: hoe lang de uitslag blijft staan', () => {
    expect(html(room())).toContain('tot er drie weken niemand meer in dit spel is geweest');
    expect(html(room({ turnSeconds: 60 }))).not.toContain('drie weken');
  });
});

describe('uitslag: feliciteren in de chat', () => {
  const view = viewFor(createGame({ playerCount: 3, seed: 'feest' }), null);
  const winner = view.winner ?? view.currentPlayer;
  const props = { view, names: ['Anna', 'Bram', 'Cem'], stats: computeStats([], 3), awards: [], actions: null, onViewBoard: () => {} };

  it('online een knop naar de chat met de naam van de winnaar', () => {
    const other = (winner + 1) % 3;
    expect(renderToStaticMarkup(<WinnerDialog {...props} me={other} onChat={() => {}} />)).toContain(
      `Feliciteer ${props.names[winner]} in de chat`,
    );
    expect(renderToStaticMarkup(<WinnerDialog {...props} me={winner} onChat={() => {}} />)).toContain('Naar de chat');
    expect(renderToStaticMarkup(<WinnerDialog {...props} me={null} />)).not.toContain('chat');
  });
});

describe('Verder spelen', () => {
  const game = (over: Partial<MyGame> = {}): MyGame => ({
    code: 'K7M2P',
    token: 't'.repeat(24),
    status: 'finished',
    name: 'Hans',
    others: ['Hermen', 'Anna'],
    yourTurn: false,
    turn: 31,
    winner: 'Hermen',
    at: 0,
    ...over,
  });

  it('een afgelopen spel met de winnaar', () => {
    expect(gameSummary(game())).toBe('Afgelopen: Hermen heeft gewonnen · met Hermen en Anna');
    expect(gameSummary(game({ winner: 'Hans' }))).toBe('Afgelopen: jij hebt gewonnen 🏆 · met Hermen en Anna');
    expect(gameSummary(game({ winner: undefined }))).toBe('Afgelopen · met Hermen en Anna');
  });

  it('niet bij de kamerknoppen in het spel (die zijn voor wat nog loopt)', () => {
    const seat = { code: 'K7M2P', token: 't'.repeat(24) };
    expect(otherRooms([seat], [game()], null)).toEqual([]);
    expect(otherRooms([seat], [game({ status: 'playing' })], null)).toHaveLength(1);
  });
});

describe('OnlineClient: naar het volgende potje', () => {
  class FakeSocket {
    static OPEN = 1;
    static last: FakeSocket;
    readyState = 1;
    sent: ClientMessage[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    constructor() {
      FakeSocket.last = this;
    }
    send(data: string) {
      this.sent.push(JSON.parse(data) as ClientMessage);
    }
    close() {}
    serve(m: ServerMessage) {
      this.onmessage?.({ data: JSON.stringify(m) });
    }
  }

  afterEach(() => vi.unstubAllGlobals());

  it('vraagt erom, en laat bij de nieuwe kamer alles van het vorige spel los', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    let snap: OnlineSnapshot | null = null;
    const c = new OnlineClient({ kind: 'resume', code: 'ABCDE', token: 'a'.repeat(32) }, (s) => (snap = s), 'ws://test');
    const ws = FakeSocket.last;
    ws.onopen?.();
    const welcome = (code: string, token: string): ServerMessage => ({
      type: 'welcome',
      code,
      token,
      protocol: 1,
      iceServers: [],
      pushKey: null,
      botChat: false,
    });
    ws.serve(welcome('ABCDE', 'a'.repeat(32)));
    ws.serve({ type: 'room', room: room() });
    ws.serve({ type: 'chat', messages: [{ from: 'Anna', player: 0, text: 'Goed gespeeld!', at: 1 }], replay: true });
    ws.serve({ type: 'review', review: null, luck: [] });
    expect(snap!.chat).toHaveLength(1);

    c.rematch();
    expect(ws.sent.at(-1)).toEqual({ type: 'rematch' });
    ws.serve(welcome('FGHJK', 'b'.repeat(32)));
    expect(snap).toMatchObject({ code: 'FGHJK', token: 'b'.repeat(32), room: null, view: null, chat: [], events: [], review: null });
    expect(loadSessions()[0]).toMatchObject({ code: 'FGHJK', token: 'b'.repeat(32) });
    // Het afgelopen spel blijft bewaard (voor Verder spelen).
    expect(loadSessions().map((s) => s.code)).toContain('ABCDE');
    c.dispose();
  });
});
