import type { Action, Advice, GameEvent, PlayerView } from '@catan-online/engine';
import {
  WS_PATH,
  type BannerHours,
  type BotMode,
  type ChatMessage,
  type ClientMessage,
  type IceServerConfig,
  type PushSubscriptionData,
  type Reaction,
  type RoomInfo,
  type RoomSettings,
  type ServerMessage,
  type SignalData,
  type SmsReply,
  type TurnTimer,
} from '@catan-online/protocol';
import type { PlayerId } from '@catan-online/engine';
import type { ReviewState } from '../game/review';
import { forgetSession, saveSession, setSessionInfo } from './session';

/** Hoe deze client de kamer binnenkomt. */
export type Intent =
  | { kind: 'create'; name: string; pin?: string }
  | { kind: 'join'; code: string; name: string; pin?: string }
  | { kind: 'resume'; code: string; token: string }
  /** Meekijken vanaf het startscherm (Nu bezig): nooit als speler. */
  | { kind: 'watch'; code: string; name?: string };

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting';

/** Iets wat net aan tafel gebeurde: een chatbericht, een reactie of een por. Tijd = lokale ontvangsttijd. */
export type LiveItem =
  | { id: number; at: number; kind: 'chat'; message: ChatMessage }
  | { id: number; at: number; kind: 'reaction'; player: PlayerId; emoji: Reaction }
  | { id: number; at: number; kind: 'poke'; by: PlayerId; player: PlayerId };

/** De beurtklok van de server, met de deadline omgerekend naar de klok van deze browser. */
export type LocalTimer = Omit<TurnTimer, 'serverTime'>;

export interface OnlineSnapshot {
  status: ConnectionStatus;
  code: string | null;
  room: RoomInfo | null;
  view: PlayerView | null;
  legal: Action[];
  /** Trainingsmodus: wat de ultra-bot nu zou doen (`null` als je niets hoeft te doen of training uit staat). */
  advice: Advice | null;
  /** Aftelklok in lokale tijd (gecorrigeerd voor het verschil met de serverklok). */
  timer: LocalTimer | null;
  /** Alle (voor mij gefilterde) events van het spel, voor logboek en statistiek. */
  events: GameEvent[];
  chat: ChatMessage[];
  /** Recente gebeurtenissen aan tafel (voor tekstballonnen en zwevende emoji). */
  live: LiveItem[];
  /** STUN/TURN-servers voor spraak en video (van de server). */
  iceServers: IceServerConfig[];
  /** Publieke sleutel voor pushmeldingen, als de server die kan sturen. */
  pushKey: string | null;
  /** De bots praten mee in de chat (de server is gekoppeld aan Claude). */
  botChat: boolean;
  /** De server kan sms-seintjes sturen. */
  sms: boolean;
  /** Het laatste antwoord op een sms-bericht (code verstuurd, aan, fout); `at` = ontvangsttijd. */
  smsReply: (SmsReply & { at: number }) | null;
  /** Tijdelijke melding (bijv. een geweigerde actie). */
  notice: string | null;
  /** Onherstelbaar: terug naar het startscherm. */
  fatal: string | null;
  /** Je plek is op een ander apparaat of in een ander venster verder gegaan; hier kun je hem terugnemen. */
  replaced: boolean;
  /** Je sleutel voor deze plek (voor de link "Verder op je telefoon"); `null` voor toeschouwers. */
  token: string | null;
  /** Na afloop: de terugblik van de ultra-bot op jouw spel (`null` = nog niet opgevraagd). */
  review: ReviewState | null;
}

/** Zo lang wachten nieuwe gebeurtenissen hooguit op de stand die erbij hoort. */
export const EVENTS_WAIT_MS = 250;

const INITIAL: OnlineSnapshot = {
  status: 'connecting',
  code: null,
  room: null,
  view: null,
  legal: [],
  advice: null,
  timer: null,
  events: [],
  chat: [],
  live: [],
  iceServers: [],
  pushKey: null,
  botChat: false,
  sms: false,
  smsReply: null,
  notice: null,
  fatal: null,
  replaced: false,
  token: null,
  review: null,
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
  private liveId = 0;
  private signalHandler: ((from: string, data: SignalData) => void) | null = null;
  /**
   * Nieuwe gebeurtenissen wachten op de nieuwe stand (de server stuurt `events` en meteen daarna `game`):
   * samen doorgeven, zodat bord, hand en effecten bij elkaar passen. Komt er geen stand, dan na even toch.
   */
  private pendingEvents: GameEvent[] = [];
  private pendingTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private intent: Intent,
    private readonly onChange: (snapshot: OnlineSnapshot) => void,
    private readonly url: string = socketUrl(),
  ) {
    if (intent.kind === 'resume') {
      this.token = intent.token;
      this.code = intent.code;
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
    this.connect();
  }

  /** Of Eiland in beeld is: zo niet, dan stuurt de server toch een seintje als je iets moet doen. */
  private readonly onVisibility = () => this.sendPresence();

  private sendPresence() {
    if (typeof document === 'undefined') return;
    this.send({ type: 'presence', visible: document.visibilityState !== 'hidden' }, true);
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

  /** Een spandoek laten vliegen (vervangt je vorige), of je spandoek weghalen. */
  sendBanner(text: string, hours: BannerHours) {
    this.send({ type: 'banner', text, hours });
  }

  removeBanner() {
    this.send({ type: 'bannerDown' });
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

  react(emoji: Reaction) {
    this.send({ type: 'react', emoji });
  }

  poke(player: PlayerId) {
    this.send({ type: 'poke', player });
  }

  /** Na afloop: naar de wachtkamer van het volgende potje (de server stuurt een `welcome` voor die kamer). */
  rematch() {
    this.send({ type: 'rematch' });
  }

  /** Na afloop: de terugblik van de ultra-bot opvragen (één keer; daarna staat hij klaar). */
  requestReview() {
    if (this.snapshot.review?.status === 'ready') return;
    this.update({ review: { status: 'loading' } });
    this.send({ type: 'review' });
  }

  /** Spraak/video: meedoen of ophangen, en de stand van microfoon en camera doorgeven. */
  setCall(joined: boolean, mic: boolean, cam: boolean) {
    this.send({ type: 'call', joined, mic, cam }, true);
  }

  sendSignal(to: string, data: SignalData) {
    this.send({ type: 'signal', to, data }, true);
  }

  /** Ontvangt WebRTC-signalering van andere spelers. */
  onSignal(handler: ((from: string, data: SignalData) => void) | null) {
    this.signalHandler = handler;
  }

  /** Seintjes voor deze kamer aan (abonnement van de browser) of uit. */
  setPush(subscription: PushSubscriptionData | null) {
    this.send({ type: 'push', subscription }, true);
  }

  /** Sms-seintjes: een code laten sturen naar dit nummer, en daarna de code bevestigen. */
  requestSmsCode(phone: string) {
    this.send({ type: 'smsCode', phone });
  }

  verifySmsCode(code: string) {
    this.send({ type: 'smsVerify', code });
  }

  /** Sms aan voor deze kamer met een bevestigd nummer (`proof` van de server), of uit (`null`). */
  setSms(sms: { phone: string; proof: string } | null) {
    this.send(sms ? { type: 'sms', phone: sms.phone, proof: sms.proof } : { type: 'sms', phone: null }, true);
  }

  /** De automatische piloot uitzetten: zelf weer spelen. */
  back() {
    this.send({ type: 'back' });
  }

  /** Even niet meedoen: de bot speelt meteen voor je, tot je zelf weer speelt. */
  away() {
    this.botMode('all');
  }

  /** "Bot voor mij": uit, alleen bij ruilvoorstellen, of alles. */
  botMode(mode: BotMode) {
    this.send({ type: 'botMode', mode });
  }

  /** Het spel voor iedereen stoppen (alleen de host); de kamer verdwijnt. */
  end() {
    this.send({ type: 'end' });
    forgetSession(this.code);
    this.dispose();
  }

  /** Uit dit spel stappen (niet de host): een bot neemt je plek voorgoed over; de kamer verdwijnt uit je lijst. */
  quit() {
    this.send({ type: 'quit' });
    forgetSession(this.code);
    this.dispose();
  }

  /** Kamer verlaten en de verbinding sluiten. */
  leave() {
    this.send({ type: 'leave' });
    forgetSession(this.code);
    this.dispose();
  }

  dismissNotice() {
    this.update({ notice: null });
  }

  dispose() {
    this.disposed = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    clearTimeout(this.retryTimer);
    clearTimeout(this.pendingTimer);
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
      else if (this.intent.kind === 'create') this.send({ type: 'create', name: this.intent.name, ...(this.intent.pin ? { pin: this.intent.pin } : {}) });
      else if (this.intent.kind === 'join') {
        const { code, name, pin } = this.intent;
        this.send({ type: 'join', code, name, ...(pin ? { pin } : {}) });
      } else if (this.intent.kind === 'watch') {
        const { code, name } = this.intent;
        this.send({ type: 'watch', code, ...(name ? { name } : {}) });
      }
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
      case 'welcome': {
        // Een andere kamer (nog een potje): wat bij het vorige spel hoorde, hoort hier niet meer.
        const moved = this.code !== null && this.code !== msg.code;
        if (moved) {
          clearTimeout(this.pendingTimer);
          this.pendingEvents = [];
        }
        this.code = msg.code;
        this.token = msg.token;
        // Spelers krijgen een token om te hervatten; een toeschouwer (geen token)
        // komt na verbindingsverlies gewoon opnieuw binnen via zijn `join`.
        if (msg.token) saveSession({ code: msg.code, token: msg.token });
        this.update({
          ...(moved ? { room: null, view: null, legal: [], advice: null, timer: null, events: [], chat: [], live: [], review: null } : {}),
          code: msg.code,
          token: msg.token,
          iceServers: msg.iceServers ?? [],
          pushKey: msg.pushKey ?? null,
          botChat: msg.botChat === true,
          sms: msg.sms === true,
        });
        // De server neemt aan dat je kijkt; (her)verbonden op de achtergrond: zeg dat het niet zo is.
        if (msg.token && typeof document !== 'undefined' && document.visibilityState === 'hidden') this.sendPresence();
        return;
      }
      case 'signal':
        this.signalHandler?.(msg.from, msg.data);
        return;
      case 'pinSaved':
      case 'pinIssued':
        return;
      case 'sms':
        this.update({ smsReply: { ...msg, at: Date.now() } });
        return;
      case 'room':
        // De naam van het spel onthouden voor "Verder spelen" op het beginscherm.
        if (msg.room.you !== null) {
          setSessionInfo(msg.room.code, { title: msg.room.settings.name, host: msg.room.players.find((p) => p.isHost)?.name });
        }
        // Een nieuw spel (of terug naar de wachtkamer): de oude terugblik hoort er niet meer bij.
        this.update({ room: msg.room, ...(msg.room.status !== 'finished' && this.snapshot.review ? { review: null } : {}) });
        return;
      case 'review':
        this.update({
          review: msg.review ? { status: 'ready', players: [msg.review], luck: msg.luck } : { status: 'unavailable' },
        });
        return;
      case 'game': {
        const timer: LocalTimer | null = msg.timer
          ? {
              deadline: Date.now() + (msg.timer.deadline - msg.timer.serverTime),
              waitingFor: msg.timer.waitingFor,
              kind: msg.timer.kind,
              span: msg.timer.span,
              paused: msg.timer.paused,
            }
          : null;
        this.update({ view: msg.view, legal: msg.legal, timer, advice: msg.advice ?? null, ...this.takeEvents() });
        return;
      }
      case 'events':
        if (msg.replay) {
          this.takeEvents();
          this.update({ events: msg.events });
          return;
        }
        this.pendingEvents.push(...msg.events);
        clearTimeout(this.pendingTimer);
        this.pendingTimer = setTimeout(() => {
          const flush = this.takeEvents();
          if (flush.events) this.update(flush);
        }, EVENTS_WAIT_MS);
        return;
      case 'chat':
        this.update({
          chat: msg.replay ? msg.messages : [...this.snapshot.chat, ...msg.messages].slice(-200),
          live: msg.replay ? this.snapshot.live : this.addLive(msg.messages.map((message) => ({ kind: 'chat' as const, message }))),
        });
        return;
      case 'reaction':
        this.update({ live: this.addLive([{ kind: 'reaction', player: msg.player, emoji: msg.emoji }]) });
        return;
      case 'poked':
        this.update({ live: this.addLive([{ kind: 'poke', by: msg.by, player: msg.player }]) });
        return;
      case 'rejected':
        this.update({ notice: msg.error.message });
        return;
      case 'error':
        if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'INVALID_SESSION' || msg.code === 'ROOM_FULL' || msg.code === 'REMOVED' || msg.code === 'ROOM_CLOSED') {
          forgetSession(this.code ?? (this.intent.kind === 'create' ? null : this.intent.code));
          this.update({ fatal: msg.message });
          this.dispose();
        } else if (this.intent.kind === 'watch' && !this.snapshot.room) {
          // Meekijken lukte niet (bijv. het spel is net terug in de wachtkamer): terug naar het startscherm.
          this.update({ fatal: msg.message });
          this.dispose();
        } else if (msg.code === 'SESSION_REPLACED') {
          this.update({ fatal: msg.message, replaced: true });
          this.dispose();
        } else if (this.snapshot.review?.status === 'loading' && (msg.code === 'GAME_NOT_STARTED' || msg.code === 'SPECTATOR')) {
          this.update({ review: { status: 'unavailable' } });
        } else {
          this.update({ notice: msg.message });
        }
        return;
    }
  }

  /** De wachtende gebeurtenissen, achter de rest (leeg: niets). */
  private takeEvents(): { events?: GameEvent[] } {
    clearTimeout(this.pendingTimer);
    this.pendingTimer = undefined;
    if (this.pendingEvents.length === 0) return {};
    const events = [...this.snapshot.events, ...this.pendingEvents];
    this.pendingEvents = [];
    return { events };
  }

  private addLive(items: DistributiveOmit<LiveItem, 'id' | 'at'>[]): LiveItem[] {
    const at = Date.now();
    const fresh = items.map((item) => ({ ...item, id: ++this.liveId, at }) as LiveItem);
    return [...this.snapshot.live, ...fresh].slice(-30);
  }

  /** `quiet`: geen melding als er even geen verbinding is (bijv. signalering, die zich zelf herstelt). */
  private send(message: ClientMessage, quiet = false) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
    else if (!quiet) this.update({ notice: 'Geen verbinding met de server; even geduld…' });
  }

  private update(patch: Partial<OnlineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    if (!this.disposed || patch.fatal) this.onChange(this.snapshot);
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
