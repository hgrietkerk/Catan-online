import type { Action, GameEvent, GameState, PlayerId } from '@catan-online/engine';
import type { ChatMessage, RoomSettings, RoomStatus } from '@catan-online/protocol';
import pg from 'pg';

/** Alles wat nodig is om een kamer na een herstart te herstellen. */
export interface StoredRoom {
  code: string;
  status: RoomStatus;
  hostToken: string;
  settings: RoomSettings;
  members: { token: string; name: string; id: PlayerId; bot: boolean; away: boolean }[];
  chat: ChatMessage[];
  /** Huidige spelstatus (inclusief geheime delen zoals de RNG; blijft op de server). */
  game: GameState | null;
  /** Beginstatus: samen met het actielog kan elk spel exact opnieuw afgespeeld worden. */
  initialGame: GameState | null;
  createdAt: number;
  updatedAt: number;
}

export interface Appended {
  /** Volgnummer van het eerste nieuwe event (= aantal events vóór deze). */
  fromSeq: number;
  events: GameEvent[];
  action?: { seq: number; player: PlayerId; action: Action };
}

export interface LoadedRoom {
  room: StoredRoom;
  events: GameEvent[];
}

/**
 * Opslag voor kamers. Schrijven is "fire and forget" en gebeurt op volgorde;
 * de spelserver wacht er nooit op. `flush` wacht tot alles geschreven is
 * (bij afsluiten).
 */
export interface RoomStore {
  readonly kind: 'memory' | 'postgres';
  load(): Promise<LoadedRoom[]>;
  save(room: StoredRoom, appended?: Appended): void;
  remove(code: string): void;
  flush(): Promise<void>;
  check(): Promise<boolean>;
  close(): Promise<void>;
}

/** In het geheugen: standaard zonder database, en handig in tests (overleeft een nieuwe RoomManager). */
export class MemoryStore implements RoomStore {
  readonly kind = 'memory' as const;
  private readonly rooms = new Map<string, { room: StoredRoom; events: GameEvent[]; actions: Appended['action'][] }>();

  async load(): Promise<LoadedRoom[]> {
    return [...this.rooms.values()].map(({ room, events }) => structuredClone({ room, events }));
  }

  save(room: StoredRoom, appended?: Appended): void {
    const entry = this.rooms.get(room.code) ?? { room, events: [], actions: [] };
    entry.room = structuredClone(room);
    if (appended) {
      entry.events.splice(appended.fromSeq, entry.events.length, ...structuredClone(appended.events));
      if (appended.action) entry.actions.push(structuredClone(appended.action));
    }
    this.rooms.set(room.code, entry);
  }

  remove(code: string): void {
    this.rooms.delete(code);
  }

  /** Alleen voor tests: het actielog van een kamer. */
  actions(code: string) {
    return this.rooms.get(code)?.actions ?? [];
  }

  async flush() {}
  async check() {
    return true;
  }
  async close() {}
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rooms (
  code        text PRIMARY KEY,
  status      text NOT NULL,
  data        jsonb NOT NULL,
  game        jsonb,
  initial_game jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS room_events (
  code  text NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  seq   integer NOT NULL,
  event jsonb NOT NULL,
  PRIMARY KEY (code, seq)
);
CREATE TABLE IF NOT EXISTS room_actions (
  code       text NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  seq        integer NOT NULL,
  player     integer NOT NULL,
  action     jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, seq)
);
CREATE INDEX IF NOT EXISTS rooms_updated_at ON rooms (updated_at);
`;

/**
 * Postgres. Tabellen worden bij het opstarten aangemaakt (idempotent).
 * Per kamer: één rij met de actuele status, plus de events (voor het logboek
 * na hervatten) en het actielog (voor replays).
 */
export class PostgresStore implements RoomStore {
  readonly kind = 'postgres' as const;
  private readonly pool: pg.Pool;
  private queue: Promise<void> = Promise.resolve();
  private failures = 0;

  constructor(
    connectionString: string,
    private readonly log: (message: string) => void = console.error,
  ) {
    this.pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000 });
    this.pool.on('error', (err) => this.log(`postgres: ${err.message}`));
  }

  async init(): Promise<void> {
    await this.pool.query(SCHEMA);
  }

  /** Kamers die nog lopen, of recent zijn bijgewerkt. */
  async load(maxAgeHours = 72): Promise<LoadedRoom[]> {
    const { rows } = await this.pool.query(
      `SELECT code, status, data, game, initial_game, created_at, updated_at FROM rooms
       WHERE updated_at > now() - make_interval(hours => $1) ORDER BY updated_at`,
      [maxAgeHours],
    );
    const result: LoadedRoom[] = [];
    for (const row of rows) {
      const events = await this.pool.query('SELECT event FROM room_events WHERE code = $1 ORDER BY seq', [row.code]);
      result.push({
        room: {
          ...(row.data as Omit<StoredRoom, 'code' | 'status' | 'game' | 'initialGame' | 'createdAt' | 'updatedAt'>),
          code: row.code,
          status: row.status,
          game: row.game,
          initialGame: row.initial_game,
          createdAt: new Date(row.created_at).getTime(),
          updatedAt: new Date(row.updated_at).getTime(),
        },
        events: events.rows.map((r) => r.event as GameEvent),
      });
    }
    return result;
  }

  save(room: StoredRoom, appended?: Appended): void {
    const snapshot = structuredClone(room);
    const extra = appended && structuredClone(appended);
    this.enqueue(async (client) => {
      const { code, status, game, initialGame, createdAt, updatedAt, ...data } = snapshot;
      await client.query(
        `INSERT INTO rooms (code, status, data, game, initial_game, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0), to_timestamp($7 / 1000.0))
         ON CONFLICT (code) DO UPDATE SET status = $2, data = $3, game = $4, initial_game = $5, updated_at = to_timestamp($7 / 1000.0)`,
        [code, status, JSON.stringify(data), game && JSON.stringify(game), initialGame && JSON.stringify(initialGame), createdAt, updatedAt],
      );
      if (!extra) return;
      if (extra.fromSeq === 0) await client.query('DELETE FROM room_events WHERE code = $1', [code]);
      if (extra.events.length > 0) {
        const values: string[] = [];
        const params: unknown[] = [code];
        extra.events.forEach((event, i) => {
          params.push(extra.fromSeq + i, JSON.stringify(event));
          values.push(`($1, $${params.length - 1}, $${params.length})`);
        });
        await client.query(
          `INSERT INTO room_events (code, seq, event) VALUES ${values.join(', ')} ON CONFLICT (code, seq) DO UPDATE SET event = EXCLUDED.event`,
          params,
        );
      }
      if (extra.action) {
        await client.query(
          'INSERT INTO room_actions (code, seq, player, action) VALUES ($1, $2, $3, $4) ON CONFLICT (code, seq) DO NOTHING',
          [code, extra.action.seq, extra.action.player, JSON.stringify(extra.action.action)],
        );
      }
    });
  }

  remove(code: string): void {
    this.enqueue((client) => client.query('DELETE FROM rooms WHERE code = $1', [code]).then(() => undefined));
  }

  async actions(code: string) {
    const { rows } = await this.pool.query('SELECT seq, player, action FROM room_actions WHERE code = $1 ORDER BY seq', [code]);
    return rows as { seq: number; player: number; action: Action }[];
  }

  flush(): Promise<void> {
    return this.queue;
  }

  async check(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.flush();
    await this.pool.end();
  }

  /** Schrijfacties op volgorde, elk in een eigen transactie; fouten worden gelogd, niet doorgegooid. */
  private enqueue(work: (client: pg.PoolClient) => Promise<void>) {
    this.queue = this.queue.then(async () => {
      const client = await this.pool.connect().catch((err: Error) => {
        this.log(`postgres: geen verbinding: ${err.message}`);
        return null;
      });
      if (!client) return;
      try {
        await client.query('BEGIN');
        await work(client);
        await client.query('COMMIT');
        this.failures = 0;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        if (++this.failures <= 5 || this.failures % 100 === 0) this.log(`postgres: schrijven mislukt: ${(err as Error).message}`);
      } finally {
        client.release();
      }
    });
  }
}
