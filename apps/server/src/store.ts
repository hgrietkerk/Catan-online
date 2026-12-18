import type { Action, GameEvent, GameState, PlayerId } from '@catan-online/engine';
import type { Banner, ChatMessage, PushSubscriptionData, RoomSettings, RoomStatus } from '@catan-online/protocol';
import pg from 'pg';
import type { TurnClock } from './clock.js';
import type { GameResult } from './ranking.js';

/** Alles wat nodig is om een kamer na een herstart te herstellen. */
export interface StoredRoom {
  code: string;
  status: RoomStatus;
  hostToken: string;
  settings: RoomSettings;
  members: {
    token: string;
    name: string;
    id: PlayerId;
    bot: boolean;
    away: boolean;
    /** De speler zette de bot zelf aan (anders: de tijd verliep een paar keer). */
    selfBot?: boolean;
    /** De bot beantwoordt ruilvoorstellen voor deze speler. */
    tradeBot?: boolean;
    /** Pushabonnement (op je gemak spelen) en de laatste melding die al verstuurd is. */
    push?: PushSubscriptionData | null;
    notified?: string;
    /** De laatste melding over reacties op een eigen ruilvoorstel. */
    replied?: string;
    /** Bevestigd mobiel nummer voor sms-seintjes (`+316…`), en de laatste situatie waarover een sms ging. */
    sms?: string | null;
    smsSent?: string;
    /** Hash van de pincode (nooit de pincode zelf) en de foute pogingen sinds de laatste goede. */
    pin?: string;
    pinFails?: number;
    pinLastFail?: number;
    /** Na afloop: je plek (token) in de wachtkamer van het volgende potje. */
    next?: string;
    /** Tussentijds uitgestapt (een bot speelde verder): telt op de ranglijst als laatste. */
    quit?: boolean;
    /** Zoveel eigen beurten speelde de bot voor deze speler, en de laatst getelde beurt (`turnKey` in rooms). */
    botTurns?: number;
    botTurn?: string;
  }[];
  chat: ChatMessage[];
  /** Na afloop: de kamer van het volgende potje ("nog een potje"). */
  next?: string;
  /** Spandoeken die nog rondvliegen (verlopen worden bij het herstellen overgeslagen). */
  banners?: Banner[];
  /** Huidige spelstatus (inclusief geheime delen zoals de RNG; blijft op de server). */
  game: GameState | null;
  /** Beginstatus: samen met het actielog kan elk spel exact opnieuw afgespeeld worden. */
  initialGame: GameState | null;
  createdAt: number;
  updatedAt: number;
  /**
   * Laatst iets gedaan door een speler (ms). Ontbreekt bij kamers van vóór dit veld: dan geldt `updatedAt`.
   * Zo telt een herstart van de server (nieuwe versie) niet als activiteit.
   */
  lastActivity?: number;
  /** Einde van wat de beurtklok nu telt (ter info; de klok zelf staat in `clock`). */
  deadline?: number | null;
  /** Beurtklok, zodat een lange beurttijd een herstart overleeft. */
  clock?: TurnClock | null;
  /** Beurtfase van de oude klok per stap (spellen opgeslagen vóór de klok per beurt). */
  segment?: string;
}

export interface Appended {
  /** Volgnummer van het eerste nieuwe event (= aantal events vóór deze). */
  fromSeq: number;
  events: GameEvent[];
  action?: StoredAction;
}

/** Eén zet uit het actielog: `seq` is de spelversie na de zet. */
export interface StoredAction {
  seq: number;
  player: PlayerId;
  action: Action;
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
  /** Het actielog van het huidige spel in een kamer, op volgorde (voor de terugblik en replays). */
  actions(code: string): Promise<StoredAction[]>;
  remove(code: string): void;
  flush(): Promise<void>;
  check(): Promise<boolean>;
  close(): Promise<void>;
  /** Kleine serverinstellingen die een herstart moeten overleven (zoals de sleutels voor pushmeldingen). */
  getConfig(key: string): Promise<unknown>;
  setConfig(key: string, value: unknown): Promise<void>;
  /**
   * Uitslag van een afgelopen potje voor de ranglijst. Blijft bewaard als de kamer zelf opgeruimd wordt; een
   * tweede uitslag met dezelfde kamercode wordt genegeerd.
   */
  saveResult(result: GameResult): void;
  /** Alle bewaarde uitslagen, oudste eerst. */
  results(): Promise<GameResult[]>;
}

/** In het geheugen: standaard zonder database, en handig in tests (overleeft een nieuwe RoomManager). */
export class MemoryStore implements RoomStore {
  readonly kind = 'memory' as const;
  private readonly rooms = new Map<string, { room: StoredRoom; events: GameEvent[]; actions: StoredAction[] }>();

  async load(): Promise<LoadedRoom[]> {
    return [...this.rooms.values()].map(({ room, events }) => structuredClone({ room, events }));
  }

  save(room: StoredRoom, appended?: Appended): void {
    const entry = this.rooms.get(room.code) ?? { room, events: [], actions: [] };
    entry.room = structuredClone(room);
    if (appended) {
      entry.events.splice(appended.fromSeq, entry.events.length, ...structuredClone(appended.events));
      // Een nieuw spel (of terug naar de lobby): het oude actielog hoort er niet meer bij.
      if (appended.fromSeq === 0 && !appended.action) entry.actions = [];
      if (appended.action) entry.actions.push(structuredClone(appended.action));
    }
    this.rooms.set(room.code, entry);
  }

  remove(code: string): void {
    this.rooms.delete(code);
  }

  async actions(code: string): Promise<StoredAction[]> {
    return structuredClone(this.rooms.get(code)?.actions ?? []);
  }

  async flush() {}
  async check() {
    return true;
  }
  async close() {}

  private readonly config = new Map<string, unknown>();
  async getConfig(key: string) {
    return structuredClone(this.config.get(key) ?? null);
  }
  async setConfig(key: string, value: unknown) {
    this.config.set(key, structuredClone(value));
  }

  private readonly finished = new Map<string, GameResult>();
  saveResult(result: GameResult): void {
    if (!this.finished.has(result.code)) this.finished.set(result.code, structuredClone(result));
  }
  async results(): Promise<GameResult[]> {
    return structuredClone([...this.finished.values()].sort((a, b) => a.at - b.at));
  }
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
CREATE TABLE IF NOT EXISTS app_config (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS game_results (
  code        text PRIMARY KEY,
  finished_at timestamptz NOT NULL,
  data        jsonb NOT NULL
);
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

  /** Kamers die recent zijn bijgewerkt (spellen op je gemak kunnen weken duren; oude kamers ruimt `sweep` op). */
  async load(maxAgeHours = 30 * 24): Promise<LoadedRoom[]> {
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
      // Een nieuw spel (of terug naar de lobby): het oude actielog hoort er niet meer bij.
      if (extra.fromSeq === 0 && !extra.action) await client.query('DELETE FROM room_actions WHERE code = $1', [code]);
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

  async actions(code: string): Promise<StoredAction[]> {
    const { rows } = await this.pool.query('SELECT seq, player, action FROM room_actions WHERE code = $1 ORDER BY seq', [code]);
    return rows as StoredAction[];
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

  async getConfig(key: string): Promise<unknown> {
    const { rows } = await this.pool.query('SELECT value FROM app_config WHERE key = $1', [key]);
    return rows[0]?.value ?? null;
  }

  async setConfig(key: string, value: unknown): Promise<void> {
    await this.pool.query(
      'INSERT INTO app_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
      [key, JSON.stringify(value)],
    );
  }

  saveResult(result: GameResult): void {
    const snapshot = structuredClone(result);
    this.enqueue((client) =>
      client
        .query(
          'INSERT INTO game_results (code, finished_at, data) VALUES ($1, to_timestamp($2 / 1000.0), $3) ON CONFLICT (code) DO NOTHING',
          [snapshot.code, snapshot.at, JSON.stringify(snapshot)],
        )
        .then(() => undefined),
    );
  }

  async results(): Promise<GameResult[]> {
    const { rows } = await this.pool.query('SELECT data FROM game_results ORDER BY finished_at, code');
    return rows.map((r) => r.data as GameResult);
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
