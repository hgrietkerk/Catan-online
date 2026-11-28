import { randomBytes, randomInt } from 'node:crypto';
import {
  applyAction,
  createGame,
  eventsFor,
  legalActions,
  viewFor,
  type GameEvent,
  type GameState,
  type PlayerId,
} from '@catan-online/engine';
import {
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type ChatMessage,
  type ClientMessage,
  type RoomInfo,
  type RoomStatus,
  type ServerErrorCode,
  type ServerMessage,
} from '@catan-online/protocol';

/** Eén verbinding met een browser. Los van `ws`, zodat dit zonder netwerk te testen is. */
export interface Connection {
  readonly id: number;
  send(message: ServerMessage): void;
  close(code?: number, reason?: string): void;
}

interface Member {
  token: string;
  name: string;
  id: PlayerId;
  conn: Connection | null;
  lastSeen: number;
}

interface Spectator {
  name: string;
}

export class Room {
  status: RoomStatus = 'lobby';
  members: Member[] = [];
  hostToken = '';
  spectators = new Map<Connection, Spectator>();
  game: GameState | null = null;
  /** Alle events van het spel (ongefilterd); gefilterd per ontvanger bij het versturen. */
  events: GameEvent[] = [];
  chat: ChatMessage[] = [];

  constructor(
    readonly code: string,
    public lastActivity: number,
  ) {}

  get connectedCount(): number {
    return this.members.filter((m) => m.conn).length + this.spectators.size;
  }
}

export interface RoomManagerOptions {
  /** Maximaal aantal gelijktijdige kamers. */
  maxRooms?: number;
  /** Kamers zonder verbonden spelers worden na deze tijd opgeruimd (ms). */
  idleLobbyMs?: number;
  idleGameMs?: number;
  /** Lobbyspelers die zo lang weg zijn, verliezen hun plek (ms). */
  lobbySeatGraceMs?: number;
  now?: () => number;
}

const CHAT_HISTORY = 100;

/**
 * Beheert alle kamers. De server is autoritatief: elke actie gaat door
 * `applyAction` van de engine, en iedere ontvanger krijgt alleen zijn eigen
 * gefilterde weergave (`viewFor`) en gefilterde events (`eventsFor`).
 */
export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private readonly sessions = new Map<Connection, { room: Room; member: Member | null }>();
  private readonly opts: Required<RoomManagerOptions>;

  constructor(options: RoomManagerOptions = {}) {
    this.opts = {
      maxRooms: 2000,
      idleLobbyMs: 30 * 60_000,
      idleGameMs: 6 * 60 * 60_000,
      lobbySeatGraceMs: 2 * 60_000,
      now: Date.now,
      ...options,
    };
  }

  stats() {
    return { rooms: this.rooms.size, connections: this.sessions.size };
  }

  handle(conn: Connection, msg: ClientMessage): void {
    const now = this.opts.now();
    const session = this.sessions.get(conn);
    if (session) session.room.lastActivity = now;
    if (session?.member) session.member.lastSeen = now;

    switch (msg.type) {
      case 'create':
        return this.create(conn, msg.name);
      case 'join':
        return this.join(conn, msg.code, msg.name);
      case 'resume':
        return this.resume(conn, msg.code, msg.token);
      case 'leave':
        return this.leave(conn);
      case 'start':
        return this.start(conn);
      case 'action':
        return this.action(conn, msg.seq, msg.action);
      case 'chat':
        return this.chat(conn, msg.text);
    }
  }

  /** De verbinding is weggevallen (tab dicht, netwerk weg). De plek blijft bestaan. */
  disconnect(conn: Connection): void {
    const session = this.sessions.get(conn);
    if (!session) return;
    this.sessions.delete(conn);
    const { room, member } = session;
    room.lastActivity = this.opts.now();
    if (member) {
      if (member.conn === conn) member.conn = null;
      member.lastSeen = this.opts.now();
    } else {
      room.spectators.delete(conn);
    }
    this.broadcastRoom(room);
  }

  /** Ruimt verlaten kamers en vertrokken lobbyspelers op. Geeft het aantal verwijderde kamers. */
  sweep(): number {
    const now = this.opts.now();
    let removed = 0;
    for (const room of this.rooms.values()) {
      if (room.status === 'lobby') {
        const stale = room.members.filter((m) => !m.conn && now - m.lastSeen > this.opts.lobbySeatGraceMs);
        if (stale.length > 0 && stale.length < room.members.length) {
          for (const m of stale) this.removeLobbyMember(room, m);
          this.broadcastRoom(room);
        }
      }
      const ttl = room.status === 'playing' ? this.opts.idleGameMs : this.opts.idleLobbyMs;
      if (room.connectedCount === 0 && now - room.lastActivity > ttl) {
        this.rooms.delete(room.code);
        removed++;
      }
    }
    return removed;
  }

  // -------------------------------------------------------------------------

  private create(conn: Connection, name: string) {
    if (this.rooms.size >= this.opts.maxRooms) return this.error(conn, 'SERVER_FULL', 'De server is vol. Probeer het later opnieuw.');
    this.detach(conn);
    const room = new Room(this.newCode(), this.opts.now());
    this.rooms.set(room.code, room);
    const member = this.addMember(room, name);
    room.hostToken = member.token;
    this.attach(conn, room, member);
  }

  private join(conn: Connection, code: string, name: string) {
    const room = this.rooms.get(code);
    if (!room) return this.error(conn, 'ROOM_NOT_FOUND', `Kamer ${code} bestaat niet (meer).`);
    if (room.status === 'lobby') {
      if (room.members.length >= MAX_PLAYERS) return this.error(conn, 'ROOM_FULL', 'Deze kamer is vol.');
      this.detach(conn);
      this.attach(conn, room, this.addMember(room, name));
      return;
    }
    // Spel is al begonnen: meekijken als toeschouwer.
    this.detach(conn);
    room.spectators.set(conn, { name });
    this.attach(conn, room, null);
  }

  private resume(conn: Connection, code: string, token: string) {
    const room = this.rooms.get(code);
    if (!room) return this.error(conn, 'ROOM_NOT_FOUND', `Kamer ${code} bestaat niet (meer).`);
    const member = room.members.find((m) => m.token === token);
    if (!member) return this.error(conn, 'INVALID_SESSION', 'Je plek in deze kamer is niet meer geldig.');
    if (member.conn && member.conn !== conn) {
      const old = member.conn;
      old.send({ type: 'error', code: 'SESSION_REPLACED', message: 'Je bent in een ander venster verder gegaan.' });
      this.sessions.delete(old);
      old.close(4000, 'session replaced');
    }
    // Dezelfde verbinding die opnieuw hervat, hoeft haar plek niet eerst te verlaten.
    if (this.sessions.get(conn)?.member !== member) this.detach(conn);
    this.attach(conn, room, member);
  }

  private leave(conn: Connection) {
    const session = this.sessions.get(conn);
    if (!session) return;
    const { room, member } = session;
    this.sessions.delete(conn);
    if (!member) {
      room.spectators.delete(conn);
    } else if (room.status === 'lobby') {
      this.removeLobbyMember(room, member);
      if (room.members.length === 0) {
        this.rooms.delete(room.code);
        return;
      }
    } else {
      member.conn = null; // plek blijft; terugkomen kan met het token
    }
    this.broadcastRoom(room);
  }

  private start(conn: Connection) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (room.hostToken !== member.token) return this.error(conn, 'NOT_HOST', 'Alleen de host kan het spel starten.');
    if (room.status !== 'lobby') return this.error(conn, 'ALREADY_STARTED', 'Het spel is al begonnen.');
    if (room.members.length < MIN_PLAYERS) {
      return this.error(conn, 'NOT_ENOUGH_PLAYERS', `Er zijn minstens ${MIN_PLAYERS} spelers nodig.`);
    }

    // Willekeurige beurtvolgorde en een geheime, onvoorspelbare seed.
    const lobbyIds = new Map(room.members.map((m) => [m, m.id]));
    for (let i = room.members.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [room.members[i], room.members[j]] = [room.members[j]!, room.members[i]!];
    }
    room.members.forEach((m, i) => (m.id = i));
    // Chatberichten uit de lobby verwijzen nog naar de oude volgorde (kleuren!): omzetten.
    const remap = new Map(room.members.map((m) => [lobbyIds.get(m)!, m.id]));
    room.chat = room.chat.map((c) => (c.player === null ? c : { ...c, player: remap.get(c.player) ?? null }));
    room.game = createGame({ playerCount: room.members.length, seed: randomBytes(16).toString('hex') });
    room.status = 'playing';
    room.events = [];
    this.broadcastRoom(room);
    this.broadcastGame(room);
    this.forEach(room, (c) => c.send({ type: 'chat', messages: room.chat, replay: true }));
  }

  private action(conn: Connection, seq: number, action: Parameters<typeof applyAction>[2]) {
    const session = this.sessions.get(conn);
    if (!session) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (!member) return this.error(conn, 'SPECTATOR', 'Toeschouwers kunnen niet meespelen.');
    if (!room.game) return this.error(conn, 'GAME_NOT_STARTED', 'Het spel is nog niet begonnen.');

    let result: ReturnType<typeof applyAction>;
    try {
      result = applyAction(room.game, member.id, action);
    } catch {
      // Onverwachte invoer die de engine niet netjes afving: behandelen als ongeldige actie.
      result = { ok: false, error: { code: 'INVALID_ACTION', message: 'Ongeldige actie.' } };
    }
    if (!result.ok) {
      conn.send({ type: 'rejected', seq, error: result.error });
      return;
    }
    room.game = result.state;
    room.events.push(...result.events);
    this.broadcastEvents(room, result.events);
    this.broadcastGame(room);
    if (room.game.phase === 'gameOver') {
      room.status = 'finished';
      this.broadcastRoom(room);
    }
  }

  private chat(conn: Connection, text: string) {
    const session = this.sessions.get(conn);
    if (!session) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    const message: ChatMessage = {
      from: member?.name ?? room.spectators.get(conn)?.name ?? 'Toeschouwer',
      player: member ? member.id : null,
      text,
      at: this.opts.now(),
    };
    room.chat.push(message);
    if (room.chat.length > CHAT_HISTORY) room.chat.splice(0, room.chat.length - CHAT_HISTORY);
    this.forEach(room, (c) => c.send({ type: 'chat', messages: [message] }));
  }

  // -------------------------------------------------------------------------

  private attach(conn: Connection, room: Room, member: Member | null) {
    if (member) {
      member.conn = conn;
      member.lastSeen = this.opts.now();
    }
    this.sessions.set(conn, { room, member });
    room.lastActivity = this.opts.now();

    conn.send({ type: 'welcome', code: room.code, token: member?.token ?? null, protocol: PROTOCOL_VERSION });
    if (room.game) {
      const viewer = member ? member.id : null;
      conn.send({ type: 'events', events: eventsFor(room.events, viewer), replay: true });
      this.sendGame(conn, room.game, viewer);
    }
    conn.send({ type: 'chat', messages: room.chat, replay: true });
    this.broadcastRoom(room);
  }

  /** Haal een verbinding uit haar huidige kamer (bij wisselen van kamer). */
  private detach(conn: Connection) {
    if (this.sessions.has(conn)) this.leave(conn);
  }

  private addMember(room: Room, requested: string): Member {
    const taken = new Set(room.members.map((m) => m.name.toLowerCase()));
    let name = requested;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      const suffix = ` ${n}`;
      name = requested.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
    }
    const member: Member = {
      token: randomBytes(24).toString('base64url'),
      name,
      id: room.members.length,
      conn: null,
      lastSeen: this.opts.now(),
    };
    room.members.push(member);
    return member;
  }

  private removeLobbyMember(room: Room, member: Member) {
    room.members = room.members.filter((m) => m !== member);
    room.members.forEach((m, i) => (m.id = i));
    if (room.hostToken === member.token) room.hostToken = room.members[0]?.token ?? '';
    if (member.conn) this.sessions.delete(member.conn);
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  private roomInfo(room: Room, you: PlayerId | null): RoomInfo {
    return {
      code: room.code,
      status: room.status,
      players: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        connected: m.conn !== null,
        isHost: m.token === room.hostToken,
      })),
      spectators: room.spectators.size,
      you,
    };
  }

  private forEach(room: Room, fn: (conn: Connection, viewer: PlayerId | null) => void) {
    for (const m of room.members) if (m.conn) fn(m.conn, m.id);
    for (const conn of room.spectators.keys()) fn(conn, null);
  }

  private broadcastRoom(room: Room) {
    this.forEach(room, (conn, viewer) => conn.send({ type: 'room', room: this.roomInfo(room, viewer) }));
  }

  private broadcastGame(room: Room) {
    const game = room.game;
    if (game) this.forEach(room, (conn, viewer) => this.sendGame(conn, game, viewer));
  }

  private broadcastEvents(room: Room, events: GameEvent[]) {
    this.forEach(room, (conn, viewer) => conn.send({ type: 'events', events: eventsFor(events, viewer) }));
  }

  private sendGame(conn: Connection, game: GameState, viewer: PlayerId | null) {
    conn.send({ type: 'game', view: viewFor(game, viewer), legal: viewer === null ? [] : legalActions(game, viewer) });
  }

  private error(conn: Connection, code: ServerErrorCode, message: string) {
    conn.send({ type: 'error', code, message });
  }
}
