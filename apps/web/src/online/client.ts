import type { Action, GameEvent, PlayerView } from '@catan-online/engine';
import { WS_PATH, type ChatMessage, type ClientMessage, type RoomInfo, type RoomSettings, type ServerMessage } from '@catan-online/protocol';
import type { PlayerId } from '@catan-online/engine';
import { saveSession } from './session';

/** Hoe deze client de kamer binnenkomt. */
export type Intent =
  | { kind: 'create'; name: string }
  | { kind: 'join'; code: string; name: string }
  | { kind: 'resume'; code: string; token: string };

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting';

export interface OnlineSnapshot {
  status: ConnectionStatus;
  code: string | null;
  room: RoomInfo | null;
  view: PlayerView | null;
  legal: Action[];
  /** Aftelklok in lokale tijd (gecorrigeerd voor het verschil met de serverklok). */
  timer: { deadline: number; waitingFor: PlayerId[] } | null;
  /** Alle (voor mij gefilterde) events van het spel, voor logboek en statistiek. */
  events: GameEvent[];
  chat: ChatMessage[];
  /** Tijdelijke melding (bijv. een geweigerde actie). */
  notice: string | null;
  /** Onherstelbaar: terug naar het startscherm. */
  fatal: string | null;
}

const INITIAL: OnlineSnapshot = {
  status: 'connecting',
  code: null,
  room: null,
  view: null,
  legal: [],
  timer: null,
  events: [],
  chat: [],
  notice: null,
  fatal: null,
};

export function socketUrl(): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}${WS_PATH}`;
}

/**
 * Houdt één WebSocket-verbinding met de server in stand. Bij verbindingsverlies
 * wordt automatisch opnieuw verbonden en met het sessietoken hervat.
 */
export class OnlineClient {
  private ws: WebSocket | null = null;
  private snapshot: OnlineSnapshot = INITIAL;
  private token: string | null = null;
  private code: string | null = null;
  private seq = 0;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    private intent: Intent,
    private readonly onChange: (snapshot: OnlineSnapshot) => void,
    private readonly url: string = socketUrl(),
  ) {
    if (intent.kind === 'resume') {
      this.token = intent.token;
      this.code = intent.code;
    }
    this.connect();
  }

  get state(): OnlineSnapshot {
    return this.snapshot;
  }

  sendAction(action: Action) {
    this.send({ type: 'action', seq: ++this.seq, action });
  }

  sendChat(text: string) {
    this.send({ type: 'chat', text });
  }

  start() {
    this.send({ type: 'start' });
  }

  updateSettings(settings: Partial<RoomSettings>) {
    this.send({ type: 'settings', settings });
  }

  addBot() {
    this.send({ type: 'addBot' });
  }

  removePlayer(player: PlayerId) {
    this.send({ type: 'removePlayer', player });
  }

  /** De automatische piloot uitzetten: zelf weer spelen. */
  back() {
    this.send({ type: 'back' });
  }

  /** Kamer verlaten en de verbinding sluiten. */
  leave() {
    this.send({ type: 'leave' });
    saveSession(null);
    this.dispose();
  }

  dismissNotice() {
    this.update({ notice: null });
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.retryTimer);
    this.ws?.close();
  }

  // -------------------------------------------------------------------------

  private connect() {
    if (this.disposed) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.retries = 0;
      this.update({ status: 'open' });
      if (this.token && this.code) this.send({ type: 'resume', code: this.code, token: this.token });
      else if (this.intent.kind === 'create') this.send({ type: 'create', name: this.intent.name });
      else if (this.intent.kind === 'join') this.send({ type: 'join', code: this.intent.code, name: this.intent.name });
    };
    ws.onmessage = (e) => {
      try {
        this.handle(JSON.parse(String(e.data)) as ServerMessage);
      } catch {
        // kapot bericht negeren
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws || this.disposed) return;
      this.update({ status: 'reconnecting' });
      const delay = Math.min(5000, 300 * 2 ** this.retries++);
      this.retryTimer = setTimeout(() => this.connect(), delay);
    };
  }

  private handle(msg: ServerMessage) {
    switch (msg.type) {
      case 'welcome':
        this.code = msg.code;
        this.token = msg.token;
        // Spelers krijgen een token om te hervatten; een toeschouwer (geen token)
        // komt na verbindingsverlies gewoon opnieuw binnen via zijn `join`.
        if (msg.token) saveSession({ code: msg.code, token: msg.token });
        this.update({ code: msg.code });
        return;
      case 'room':
        this.update({ room: msg.room });
        return;
      case 'game': {
        const timer = msg.timer
          ? { deadline: Date.now() + (msg.timer.deadline - msg.timer.serverTime), waitingFor: msg.timer.waitingFor }
          : null;
        this.update({ view: msg.view, legal: msg.legal, timer });
        return;
      }
      case 'events':
        this.update({ events: msg.replay ? msg.events : [...this.snapshot.events, ...msg.events] });
        return;
      case 'chat':
        this.update({ chat: msg.replay ? msg.messages : [...this.snapshot.chat, ...msg.messages].slice(-200) });
        return;
      case 'rejected':
        this.update({ notice: msg.error.message });
        return;
      case 'error':
        if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'INVALID_SESSION' || msg.code === 'ROOM_FULL' || msg.code === 'REMOVED') {
          saveSession(null);
          this.update({ fatal: msg.message });
          this.dispose();
        } else if (msg.code === 'SESSION_REPLACED') {
          this.update({ fatal: msg.message });
          this.dispose();
        } else {
          this.update({ notice: msg.message });
        }
        return;
    }
  }

  private send(message: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
    else this.update({ notice: 'Geen verbinding met de server; even geduld…' });
  }

  private update(patch: Partial<OnlineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    if (!this.disposed || patch.fatal) this.onChange(this.snapshot);
  }
}
