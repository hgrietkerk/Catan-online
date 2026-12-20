import { randomBytes, randomInt } from 'node:crypto';
import {
  adviseAction,
  applyAction,
  chooseBotAction,
  createGame,
  createRandom,
  eventsFor,
  isTradeRequest,
  legalActions,
  publicPoints,
  totalPoints,
  reviewGame,
  tradeHelperAnswer,
  tradeHelperCounter,
  viewFor,
  type Action,
  type GameEvent,
  type GameReview,
  type GameState,
  type PlayerId,
  type TradeOffer,
} from '@catan-online/engine';
import {
  BUILD_FILM_MS,
  cleanName,
  cleanRoomName,
  gameName,
  DEFAULT_SETTINGS,
  filterProfanity,
  formatResources,
  isAsyncGame,
  maskPhone,
  normalizePhone,
  SMS_CODE_LENGTH,
  type AdminRoom,
  type Banner,
  type BannerHours,
  type BotMode,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PIN_FREE_TRIES,
  PIN_RETRY_MS,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type ChatMessage,
  type ClaimResult,
  type ClientMessage,
  type IceServerConfig,
  type LiveGame,
  MAX_LIVE_GAMES,
  type MyGame,
  type MyGamesResult,
  type NextGame,
  type SeatKey,
  type PushPayload,
  type PushSubscriptionData,
  type RankingResult,
  type Reaction,
  type RoomInfo,
  type RoomPreview,
  type RoomSettings,
  type RoomStatus,
  type ServerErrorCode,
  type ServerMessage,
  type SignalData,
  type TurnTimer,
} from '@catan-online/protocol';
import { botChatRequest, pickResponder, type BotChatter } from './botchat.js';
import { advanceClock, shiftClock, type TurnClock } from './clock.js';
import { hashPin, randomPin, verifyPin } from './pin.js';
import { buildRanking, type GameResult } from './ranking.js';
import { checkSmsProof, quietUntil, smsProof, smsText, type QuietHours, type SmsSender } from './sms.js';
import { MemoryStore, type Appended, type LoadedRoom, type RoomStore, type StoredRoom } from './store.js';

/** Welke beurt het is, om botbeurten één keer per beurt te tellen (de opbouwronde heeft een beurt per plaatsing). */
const turnKey = (game: GameState) => (game.turn > 0 ? `b${game.turn}` : `o${game.setupIndex}`);

/** Zo lang blijft een berekende ranglijst geldig als er geen nieuwe uitslag bij komt (ms). */
const RANKING_CACHE_MS = 60_000;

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
  /** Publieke, vaste sleutel voor spraak/video (verandert niet bij het loten van de volgorde). */
  key: string;
  /** Doet mee met spraak/video. */
  call?: { mic: boolean; cam: boolean } | null;
  conn: Connection | null;
  lastSeen: number;
  /** Computerspeler (toegevoegd in de lobby). */
  bot: boolean;
  /** Mens die herhaaldelijk de tijd liet verlopen of zelf even niet meedoet: de bot speelt tot hij/zij terug is. */
  away: boolean;
  /** `away` omdat de speler daar zelf voor koos (de bot aangezet). */
  selfBot?: boolean;
  /** De bot beantwoordt ruilvoorstellen voor deze speler (alleen hij/zij ziet dat). */
  tradeBot?: boolean;
  timeouts: number;
  /** Na afloop: je plek (token) in de wachtkamer van het volgende potje (zie `rematch`). */
  next?: string;
  /** Tijdstip van de laatste reactie / het laatste porren (tegen spam). */
  lastReaction?: number;
  lastPoke?: number;
  lastBanner?: number;
  /** Pushabonnement van de browser (op je gemak spelen). */
  push?: PushSubscriptionData | null;
  /** Sleutel van de laatste pushmelding, zodat niemand twee keer hetzelfde seintje krijgt. */
  notified?: string;
  /** Idem voor de reacties op je eigen ruilvoorstel (los, zodat "jij bent aan zet" niet nog eens komt). */
  replied?: string;
  /** Bevestigd mobiel nummer (`+316…`) voor sms-seintjes, en de sleutel van de laatste situatie waarover een sms ging (of die je zelf zag). */
  sms?: string | null;
  smsSent?: string;
  /** Verbonden én in beeld (zie `presence`); verbonden maar verborgen telt voor seintjes als weg. */
  visible?: boolean;
  /** Sinds wanneer Eiland in beeld is (voor sms: pas na even kijken telt het als gezien). */
  visibleSince?: number;
  /** Hash van de pincode (terugkomen op een ander apparaat), en de foute pogingen sinds de laatste goede. */
  pin?: string;
  pinFails?: number;
  pinLastFail?: number;
  /** Tussentijds uitgestapt; sindsdien speelt een bot op deze plek (`bot` is dan ook waar). */
  quit?: boolean;
  /**
   * Zoveel eigen beurten speelde de bot voor deze mens (Bot voor mij, of omdat de tijd verliep of de verbinding
   * wegviel; de ruilbot telt niet), en welke beurt het laatst geteld is. Meer dan `RANKING_MAX_BOT_TURNS`: laatste
   * op de ranglijst.
   */
  botTurns?: number;
  botTurn?: string;
}

interface Spectator {
  name: string;
}

export class Room {
  status: RoomStatus = 'lobby';
  members: Member[] = [];
  hostToken = '';
  settings: RoomSettings = { ...DEFAULT_SETTINGS };
  spectators = new Map<Connection, Spectator>();
  game: GameState | null = null;
  initialGame: GameState | null = null;
  /** Alle events van het spel (ongefilterd); gefilterd per ontvanger bij het versturen. */
  events: GameEvent[] = [];
  chat: ChatMessage[] = [];
  /** Spandoeken die nu rondvliegen (hooguit één per speler; verlopen worden in `tick` opgeruimd). */
  banners: Banner[] = [];

  // Beurtklok en automatische piloot
  clock: TurnClock | null = null;
  /** De laatste verlopen termijn (beurt of wachtstap): het strafpunt telt één keer per termijn. */
  timedOut = '';
  lastChange = 0;
  /** Soort van de laatste zet (voor de bedenktijd van bots). */
  lastActionType: Action['type'] | null = null;
  paused = false;
  /** Sinds wanneer het spel stilstaat omdat niemand online is (samen online). */
  pausedAt = 0;
  autopilotKey = '';
  /** Het open ruilvoorstel en sinds wanneer (voor de bot die alleen ruilvoorstellen beantwoordt). */
  offerSince: { id: number; at: number } | null = null;

  // Pratende bots
  /** Welke bot straks antwoordt (na wat bedenktijd), op wie. */
  botChatDue: { token: string; to: string; at: number } | null = null;
  /** Er is al een antwoord onderweg. */
  botChatBusy = false;
  /** Wanneer de bots in dit uur iets zeiden (limiet per kamer). */
  botChatTimes: number[] = [];

  /** Terugblik op het afgelopen spel (één keer uitgerekend, voor alle spelers). */
  review: { game: GameState; result: Promise<GameReview | null> } | null = null;

  /** Na afloop: de kamer van het volgende potje ("nog een potje"), en omgekeerd het spel waar hij uit voortkwam. */
  next: string | null = null;
  prev: string | null = null;

  constructor(
    readonly code: string,
    public lastActivity: number,
    public createdAt = lastActivity,
  ) {}

  /** Spelers hebben een nieuw nummer gekregen (volgorde geloot, iemand verwijderd): spandoeken volgen mee. */
  remapBanners(remap: Map<PlayerId, PlayerId>) {
    this.banners = this.banners.flatMap((b) => {
      const player = remap.get(b.player);
      return player === undefined ? [] : [{ ...b, player }];
    });
  }

  get connectedCount(): number {
    return this.members.filter((m) => m.conn).length + this.spectators.size;
  }

  member(id: PlayerId): Member | undefined {
    return this.members.find((m) => m.id === id);
  }

  /** Wie de kamer heeft ingesteld. */
  get host(): Member | undefined {
    return this.members.find((m) => m.token === this.hostToken);
  }

  /** Zo heet het spel bij iedereen: de eigen naam of "Spel van <host>" (zie `gameName`). */
  get name(): string {
    return gameName(this.code, this.settings.name, this.host?.name);
  }

  /** Einde van wat de klok nu telt (de beurt, of een wachtstap voor anderen). */
  get deadline(): number | null {
    return this.clock?.deadline ?? null;
  }
}

export interface RoomManagerOptions {
  /** Maximaal aantal gelijktijdige kamers. */
  maxRooms?: number;
  /**
   * Kamers zonder verbonden spelers worden na deze tijd opgeruimd (ms), geteld vanaf het laatste
   * dat er gebeurde. Een wachtkamer blijft minstens een dag staan: uitnodigingen moeten blijven werken,
   * ook als niemand hem open heeft of zich al heeft ingeschreven.
   */
  idleLobbyMs?: number;
  idleGameMs?: number;
  /** Een afgelopen spel (uitslag bekijken, nog een potje). */
  idleFinishedMs?: number;
  /** Na zoveel ms zonder verbinding neemt de bot het over tijdens een spel. */
  autopilotGraceMs?: number;
  /** Basis-bedenktijd van bots, zodat mensen kunnen volgen wat er gebeurt (ms). Wordt per soort zet en tempo geschaald. */
  botDelayMs?: number;
  /** Hoe lang een bot op (menselijke) reacties op zijn ruilvoorstel wacht (ms). */
  offerPatienceMs?: number;
  /** Bot voor mij bij ruilen: na zoveel ms ja (levert een dorp of stad op) of nee. */
  tradeBotYesMs?: number;
  tradeBotNoMs?: number;
  /** STUN/TURN-servers voor spraak en video (gaan mee in `welcome`). */
  iceServers?: IceServerConfig[];
  /** Kamers die je "op je gemak" speelt, blijven zo lang bewaard zonder dat iemand iets doet (ms). */
  idleAsyncMs?: number;
  /** Pushmeldingen versturen (op je gemak spelen); `null` = niet beschikbaar. */
  notify?: Notifier | null;
  /** Publieke VAPID-sleutel die browsers nodig hebben om zich voor pushmeldingen aan te melden. */
  pushKey?: string | null;
  /** Sms-seintjes versturen (Telnyx); `null` = niet beschikbaar. */
  sms?: SmsSender | null;
  /** Geheim voor het bewijs dat een nummer bevestigd is (zie `smsProof`). */
  smsSecret?: string;
  /** Na zoveel ms zonder dat je kijkt komt de sms; met pushmeldingen aan wacht hij langer (die zijn er al). */
  smsDelayMs?: number;
  smsDelayWithPushMs?: number;
  /** Hooguit zoveel sms'jes per dag (alle kamers samen, codes meegeteld). */
  smsPerDay?: number;
  /** 's Nachts geen sms (Nederlandse tijd); `null` = altijd. */
  smsQuietHours?: QuietHours | null;
  /** Webadres van Eiland voor de link in een sms (bijv. `https://eiland.example`); `null` = zonder link. */
  publicUrl?: string | null;
  /** Laat bots antwoorden in de chat (Claude); `null` = bots zwijgen. */
  botChat?: BotChatter | null;
  /** Bedenktijd voor een bot antwoordt; een nieuw bericht in die tijd schuift het antwoord op (ms). */
  botChatDelayMs?: number;
  /** Hoeveel berichten de bots samen per kamer per uur mogen sturen. */
  botChatPerHour?: number;
  /** Hoeveel berichten alle bots samen per dag mogen sturen (kosten). */
  botChatPerDay?: number;
  store?: RoomStore;
  now?: () => number;
  log?: (message: string) => void;
}

/** Verstuurt één pushmelding. `gone` = het abonnement bestaat niet meer (vergeten). */
export type PushResult = 'sent' | 'gone' | 'failed';
export type Notifier = (subscription: PushSubscriptionData, payload: PushPayload) => Promise<PushResult>;

const CHAT_HISTORY = 100;
/** Minimale tijd tussen twee emoji-reacties van dezelfde speler. */
const REACTION_COOLDOWN_MS = 800;
/** Porren mag pas als de ander zo lang niets gedaan heeft, en hooguit zo vaak per speler. */
const POKE_AFTER_MS = 15_000;
const POKE_COOLDOWN_MS = 30_000;
/** Een nieuw spandoek hooguit eens per halve minuut per speler (weghalen kan altijd). */
const BANNER_COOLDOWN_MS = 30_000;
const BOT_NAMES = ['Bot Ada', 'Bot Bo', 'Bot Cas', 'Bot Dido', 'Bot Eef'];
/** Een sms-code is 10 minuten geldig; hooguit 5 keer raden, en 3 codes per uur (per speler en per nummer). */
const SMS_CODE_MS = 10 * 60_000;
const SMS_CODE_TRIES = 5;
const SMS_CODES_PER_HOUR = 3;
/** Hooguit zoveel sms'jes per nummer per dag (seintjes en codes samen). */
const SMS_PER_PHONE_PER_DAY = 20;

/** Eiland zo lang in beeld = je hebt gezien wat er speelt (een verbinding op de achtergrond telt niet). */
const SMS_SEEN_MS = 2_000;

/** Een seintje voor wie iets moet doen (zie `waitingMessages`); `reply` = reacties op je eigen ruilvoorstel. */
interface WaitingMessage {
  key: string;
  body: string;
  reply?: boolean;
}

/** Een sms die klaarstaat: gaat op `due` de deur uit als `still()` dan nog klopt en je nog niet gekeken hebt. */
interface PlannedSms {
  room: Room;
  key: string;
  body: string;
  due: number;
  still: () => boolean;
}

/** Wie moet er nu iets doen? */
export function waitingFor(game: GameState): PlayerId[] {
  if (game.phase === 'gameOver') return [];
  if (game.phase === 'specialBuild') return game.buildQueue?.slice(0, 1) ?? [];
  if (game.phase === 'discard') return game.pendingDiscards.flatMap((n, p) => (n > 0 ? [p] : []));
  const pending = game.tradeOffer?.responses.flatMap((r, p) => (r === 'pending' ? [p] : [])) ?? [];
  return [game.currentPlayer, ...pending];
}

/**
 * Wat de anderen tot nu toe op een ruilvoorstel zeiden, voor het seintje aan wie het voorstel deed:
 * "Je ruilvoorstel: Bram wil ruilen, Cem zegt nee. Ruil je met Bram?" `null` zolang niemand reageerde.
 * Bij een vraag staat erbij wat ieder ervoor wil: "Je vraag om 1 baksteen: Bram wil er 1 hout voor, Cem zegt nee."
 * `sig` verandert bij elke nieuwe reactie, zodat elke reactie één seintje geeft.
 */
export function tradeReplies(offer: TradeOffer, names: string[]): { sig: string; body: string } | null {
  const nameOf = (p: number) => names[p] ?? `Speler ${p + 1}`;
  const who = (r: string) => offer.responses.flatMap((x, p) => (x === r ? [nameOf(p)] : []));
  const yes = who('accepted');
  const counter = who('countered');
  const no = who('rejected');
  const open = who('pending').length;
  if (yes.length + counter.length + no.length === 0) return null;
  const list = (n: string[]) => (n.length === 1 ? n[0]! : `${n.slice(0, -1).join(', ')} en ${n.at(-1)}`);
  const request = isTradeRequest(offer);
  const bids = offer.responses.flatMap((x, p) => {
    const terms = x === 'countered' ? offer.counters?.[p] : null;
    return terms ? [`${nameOf(p)} wil er ${formatResources(terms.receive)} voor`] : [];
  });
  const parts = [
    yes.length > 0 && `${list(yes)} ${yes.length === 1 ? 'wil' : 'willen'} ruilen`,
    counter.length > 0 && (request ? bids.join(', ') : `${list(counter)} ${counter.length === 1 ? 'doet' : 'doen'} een tegenbod`),
    no.length > 0 && `${list(no)} ${no.length === 1 ? 'zegt' : 'zeggen'} nee`,
  ].filter(Boolean);
  const partners = [...yes, ...counter];
  const choose =
    partners.length === 1 ? `Ruil je met ${partners[0]}?` : partners.length > 1 ? 'Kies met wie je ruilt.' : open === 0 ? 'Niemand wil ruilen.' : '';
  const waiting = open > 0 ? `Nog ${open} ${open === 1 ? 'antwoord' : 'antwoorden'} open.` : '';
  return {
    sig: offer.responses.map((r) => (r === null ? '-' : r[0])).join(''),
    body: [`${request ? `Je vraag om ${formatResources(offer.receive)}` : 'Je ruilvoorstel'}: ${parts.join(', ')}.`, choose, waiting]
      .filter(Boolean)
      .join(' '),
  };
}

/** Hoe lang deze plek nog op slot zit na te veel foute pincodes (ms; 0 of minder = niet). */
function pinWait(member: Member, now: number): number {
  return (member.pinFails ?? 0) >= PIN_FREE_TRIES ? (member.pinLastFail ?? 0) + PIN_RETRY_MS - now : 0;
}

function pinFailed(member: Member, now: number) {
  member.pinFails = (member.pinFails ?? 0) + 1;
  member.pinLastFail = now;
}

function pinPassed(member: Member) {
  member.pinFails = 0;
  member.pinLastFail = undefined;
}

/** Wat je beginscherm over een spel van jou laat zien. */
function myGame(room: Room, member: Member): MyGame {
  const game = room.status === 'playing' ? room.game : null;
  const winner = room.status === 'finished' ? room.game?.winner : null;
  const winnerName = winner === null || winner === undefined ? undefined : room.member(winner)?.name;
  return {
    code: room.code,
    token: member.token,
    status: room.status,
    name: member.name,
    others: room.members.filter((m) => m !== member).map((m) => m.name),
    yourTurn: game ? waitingFor(game).includes(member.id) : false,
    turn: room.status === 'lobby' ? null : (room.game?.turn ?? null),
    ...(winnerName ? { winner: winnerName } : {}),
    at: room.lastActivity,
    ...(room.settings.name ? { title: room.settings.name } : {}),
    ...(room.host ? { host: room.host.name } : {}),
  };
}

/**
 * Beheert alle kamers. De server is autoritatief: elke actie gaat door
 * `applyAction` van de engine, en iedere ontvanger krijgt alleen zijn eigen
 * gefilterde weergave (`viewFor`) en gefilterde events (`eventsFor`).
 *
 * `tick()` (enkele keren per seconde aangeroepen) laat bots spelen, handelt
 * verlopen beurttimers af en zet de automatische piloot aan of uit.
 */
export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private readonly sessions = new Map<Connection, { room: Room; member: Member | null }>();
  private readonly opts: Required<RoomManagerOptions>;
  private readonly random = createRandom(randomInt(2 ** 31));
  /** Even geen seintjes voor deze kamer (meerdere zetten tegelijk; daarna één keer kijken). */
  private quiet: Room | null = null;
  /** Berichten van pratende bots vandaag (over alle kamers), en welke dag dat is. */
  private botChatDay = '';
  private botChatToday = 0;
  private botChatLimitLogged = '';
  /** Sms'jes die klaarstaan (hooguit één per speler), de codes die onderweg zijn, en de tellers van vandaag. */
  private readonly smsPlanned = new Map<Member, PlannedSms>();
  private readonly smsCodes = new Map<Member, { phone: string; code: string; expires: number; tries: number }>();
  private readonly smsCodeTimes = new Map<string, number[]>();
  private smsDay = '';
  private smsToday = 0;
  private readonly smsPerPhone = new Map<string, number>();
  private smsLimitLogged = '';

  constructor(options: RoomManagerOptions = {}) {
    this.opts = {
      maxRooms: 2000,
      idleLobbyMs: 24 * 60 * 60_000,
      idleGameMs: 3 * 24 * 60 * 60_000,
      idleFinishedMs: 30 * 60_000,
      autopilotGraceMs: 30_000,
      botDelayMs: 1000,
      offerPatienceMs: 15_000,
      tradeBotYesMs: 6_000,
      tradeBotNoMs: 60_000,
      iceServers: [],
      idleAsyncMs: 21 * 24 * 60 * 60_000,
      notify: null,
      pushKey: null,
      sms: null,
      smsSecret: randomBytes(32).toString('base64url'),
      smsDelayMs: 3 * 60_000,
      smsDelayWithPushMs: 20 * 60_000,
      smsPerDay: 100,
      smsQuietHours: { from: 23, to: 8 },
      publicUrl: null,
      botChat: null,
      botChatDelayMs: 1500,
      botChatPerHour: 30,
      botChatPerDay: 300,
      store: new MemoryStore(),
      now: Date.now,
      log: () => undefined,
      ...options,
    };
  }

  get store(): RoomStore {
    return this.opts.store;
  }

  stats() {
    return {
      rooms: this.rooms.size,
      connections: this.sessions.size,
      store: this.opts.store.kind,
      botChatToday: this.botChatToday,
      ...(this.opts.sms ? { smsToday: this.smsToday } : {}),
    };
  }

  handle(conn: Connection, msg: ClientMessage): void {
    const now = this.opts.now();
    const session = this.sessions.get(conn);
    // Alleen spelers tellen als activiteit; meekijken houdt een vergeten spel niet in leven.
    if (session?.member) {
      session.room.lastActivity = now;
      session.member.lastSeen = now;
    }

    switch (msg.type) {
      case 'create':
        return this.create(conn, msg.name, msg.pin);
      case 'join':
        return this.join(conn, msg.code, msg.name, msg.pin);
      case 'resume':
        return this.resume(conn, msg.code, msg.token);
      case 'watch':
        return this.watch(conn, msg.code, msg.name);
      case 'leave':
        return this.leave(conn);
      case 'end':
        return this.end(conn);
      case 'quit':
        return this.quit(conn);
      case 'start':
        return this.start(conn);
      case 'action':
        return this.humanAction(conn, msg.seq, msg.action);
      case 'chat':
        return this.chat(conn, msg.text);
      case 'settings':
        return this.hostOnly(conn, (room) => {
          const count = msg.settings.playerCount;
          if (count !== undefined && count !== null && count < room.members.length) {
            return this.error(conn, 'INVALID_SETTINGS', `Er zitten al ${room.members.length} spelers in de kamer.`);
          }
          room.settings = { ...room.settings, ...msg.settings };
          const name = cleanRoomName(room.settings.name);
          if (name) room.settings.name = name;
          else delete room.settings.name;
        });
      case 'addBot': {
        return this.hostOnly(conn, (room) => {
          if (room.members.length >= capacity(room)) return this.error(conn, 'ROOM_FULL', 'Deze kamer is vol.');
          const taken = new Set(room.members.map((m) => m.name));
          const member = this.addMember(room, BOT_NAMES.find((n) => !taken.has(n)) ?? 'Bot');
          member.bot = true;
        });
      }
      case 'removePlayer':
        return this.hostOnly(conn, (room, host) => {
          const target = room.member(msg.player);
          if (!target || target === host) return this.error(conn, 'INVALID_SETTINGS', 'Deze speler kun je niet verwijderen.');
          if (target.conn) {
            target.conn.send({ type: 'error', code: 'REMOVED', message: 'De host heeft je uit de kamer verwijderd.' });
            this.sessions.delete(target.conn);
          }
          this.removeLobbyMember(room, target);
        });
      case 'back': {
        const member = session?.member;
        if (!session || !member) return;
        member.away = false;
        member.selfBot = false;
        member.timeouts = 0;
        this.broadcastRoom(session.room);
        this.persist(session.room);
        return;
      }
      case 'away':
        return this.botMode(conn, 'all');
      case 'botMode':
        return this.botMode(conn, msg.mode);
      case 'react':
        return this.react(conn, msg.emoji);
      case 'poke':
        return this.poke(conn, msg.player);
      case 'rematch':
        return this.rematch(conn);
      case 'call': {
        const member = session?.member;
        if (!session || !member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen meedoen met spraak en video.');
        member.call = msg.joined ? { mic: msg.mic, cam: msg.cam } : null;
        this.broadcastRoom(session.room);
        return;
      }
      case 'signal':
        return this.signal(conn, msg.to, msg.data);
      case 'push':
        return this.setPush(conn, msg.subscription);
      case 'smsCode':
        return this.sendSmsCode(conn, msg.phone);
      case 'smsVerify':
        return this.verifySmsCode(conn, msg.code);
      case 'sms':
        return msg.phone === null ? this.setSms(conn, null) : this.setSms(conn, msg.phone, msg.proof);
      case 'presence':
        if (session?.member && session.member.conn === conn) {
          if (msg.visible && session.member.visible === false) session.member.visibleSince = now;
          session.member.visible = msg.visible;
        }
        return;
      case 'setPin':
        return this.setPin(conn, msg.pin);
      case 'resetPin':
        return this.resetPin(conn, msg.player);
      case 'review':
        return void this.sendReview(conn);
      case 'banner':
        return this.banner(conn, msg.text, msg.hours);
      case 'bannerDown':
        return this.bannerDown(conn);
    }
  }

  /** De verbinding is weggevallen (tab dicht, netwerk weg). De plek blijft bestaan. */
  disconnect(conn: Connection): void {
    const session = this.sessions.get(conn);
    if (!session) return;
    this.sessions.delete(conn);
    const { room, member } = session;
    if (member) {
      room.lastActivity = this.opts.now();
      if (member.conn === conn) {
        member.conn = null;
        member.call = null; // wie weg is, hangt op
      }
      member.lastSeen = this.opts.now();
    } else {
      room.spectators.delete(conn);
    }
    this.broadcastRoom(room);
  }

  /** Bots laten spelen, verlopen timers afhandelen, automatische piloot bijwerken. */
  tick(): void {
    const now = this.opts.now();
    this.smsStep(now);
    for (const room of this.rooms.values()) {
      this.botChatStep(room, now);
      this.expireBanners(room, now);
      if (room.status !== 'playing' || !room.game) continue;

      // Geen mens verbonden: spel pauzeren (geen bots, geen timer) tot iemand terugkomt.
      // Op je gemak loopt het spel gewoon door: dan is bijna nooit iedereen tegelijk online.
      const humansOnline = room.members.some((m) => !m.bot && m.conn);
      if (!humansOnline && !isAsyncGame(room.settings)) {
        if (!room.paused) {
          room.paused = true;
          room.pausedAt = now;
        }
        continue;
      }
      if (room.paused) {
        // Verder waar het spel bleef: de klok is meegeschoven, er gaat geen tijd verloren.
        room.paused = false;
        room.lastChange = now;
        if (room.clock) room.clock = shiftClock(room.clock, now - room.pausedAt);
        this.broadcastGame(room);
      }

      this.refreshAutopilot(room, now);
      if (this.tradeBotStep(room, now)) continue;
      if (now - room.lastChange >= this.botDelay(room) && this.botStep(room, now)) continue;
      if (room.deadline !== null && now >= room.deadline) this.timeout(room);
    }
  }

  /**
   * Ruimt verlaten kamers op. Geeft het aantal verwijderde kamers. Wie zich in de wachtkamer heeft
   * ingeschreven, houdt zijn plek, ook met het scherm dicht (de host ziet "offline" en kan hem verwijderen).
   */
  sweep(): number {
    const now = this.opts.now();
    let removed = 0;
    for (const room of this.rooms.values()) {
      const ttl = isAsyncGame(room.settings)
        ? this.opts.idleAsyncMs
        : room.status === 'playing'
          ? this.opts.idleGameMs
          : room.status === 'lobby'
            ? this.opts.idleLobbyMs
            : this.opts.idleFinishedMs;
      if (room.connectedCount === 0 && now - room.lastActivity > ttl) {
        this.deleteRoom(room);
        removed++;
      }
    }
    return removed;
  }

  /** Kamers terugzetten uit de opslag (bij het opstarten). Spelers hervatten met hun token. */
  restore(loaded: LoadedRoom[]): number {
    const now = this.opts.now();
    for (const { room: stored, events } of loaded) {
      if (this.rooms.has(stored.code)) continue;
      // Laatst actief zoals opgeslagen: een herstart (nieuwe versie) is geen activiteit, anders zou elk
      // spel na een uitrol "net" actief lijken en zou het opruimen van verlaten kamers steeds opnieuw beginnen.
      const room = new Room(stored.code, Math.min(now, stored.lastActivity ?? stored.updatedAt), stored.createdAt);
      room.status = stored.status;
      room.hostToken = stored.hostToken;
      room.settings = restoredSettings(stored.settings);
      room.members = stored.members.map((m) => ({ ...m, key: newKey(), conn: null, lastSeen: now, timeouts: 0 }));
      room.chat = stored.chat;
      room.banners = (stored.banners ?? []).filter((b) => b.until > now);
      room.game = stored.game;
      room.initialGame = stored.initialGame;
      room.events = events;
      room.lastChange = now;
      if (room.game && room.status === 'playing') room.clock = restoredClock(room, stored, now);
      room.next = stored.next ?? null;
      this.rooms.set(room.code, room);
      // Afgelopen vóór er een ranglijst was (of het schrijven mislukte): alsnog bewaren (dubbel wordt genegeerd).
      if (room.status === 'finished') this.recordResult(room);
    }
    for (const room of this.rooms.values()) {
      const next = room.next ? this.rooms.get(room.next) : undefined;
      if (next) next.prev = room.code;
      if (this.opts.sms) this.replanSms(room);
    }
    return loaded.length;
  }

  // -------------------------------------------------------------------------
  // Lobby
  // -------------------------------------------------------------------------

  private create(conn: Connection, name: string, pin?: string) {
    if (this.rooms.size >= this.opts.maxRooms) return this.error(conn, 'SERVER_FULL', 'De server is vol. Probeer het later opnieuw.');
    this.detach(conn);
    const room = new Room(this.newCode(), this.opts.now());
    this.rooms.set(room.code, room);
    const member = this.addMember(room, name, pin);
    room.hostToken = member.token;
    this.attach(conn, room, member);
    this.persist(room);
    this.opts.log(`kamer ${room.code} aangemaakt`);
  }

  private join(conn: Connection, code: string, name: string, pin?: string) {
    const room = this.rooms.get(code);
    if (!room) return this.error(conn, 'ROOM_NOT_FOUND', `Kamer ${code} bestaat niet (meer).`);
    if (room.status === 'lobby') {
      if (room.members.length >= capacity(room)) return this.error(conn, 'ROOM_FULL', 'Deze kamer is vol.');
      this.detach(conn);
      this.attach(conn, room, this.addMember(room, name, pin));
      this.notifyHostFull(room);
      this.persist(room);
      return;
    }
    // Spel is al begonnen: meekijken als toeschouwer.
    this.detach(conn);
    room.spectators.set(conn, { name });
    this.attach(conn, room, null);
  }

  /**
   * Meekijken vanaf het startscherm (de lijst met lopende spellen). Anders dan `join` word je nooit
   * speler: is het spel (nog) niet begonnen, bijvoorbeeld net terug in de wachtkamer, dan kan het niet.
   */
  private watch(conn: Connection, code: string, name = 'Toeschouwer') {
    const room = this.rooms.get(code);
    if (!room) return this.error(conn, 'ROOM_NOT_FOUND', `Kamer ${code} bestaat niet (meer).`);
    if (room.status === 'lobby') return this.error(conn, 'GAME_NOT_STARTED', 'Dit spel is nog niet begonnen; meekijken kan zodra het loopt.');
    this.detach(conn);
    room.spectators.set(conn, { name });
    this.attach(conn, room, null);
  }

  private resume(conn: Connection, code: string, token: string) {
    const room = this.rooms.get(code);
    if (!room) return this.error(conn, 'ROOM_NOT_FOUND', `Kamer ${code} bestaat niet (meer).`);
    const member = room.members.find((m) => m.token === token && !m.bot);
    if (!member) return this.error(conn, 'INVALID_SESSION', 'Je plek in deze kamer is niet meer geldig.');
    if (member.conn && member.conn !== conn) {
      const old = member.conn;
      old.send({ type: 'error', code: 'SESSION_REPLACED', message: 'Je speelt nu verder op een ander apparaat of in een ander venster.' });
      this.sessions.delete(old);
      old.close(4000, 'session replaced');
    }
    // Dezelfde verbinding die opnieuw hervat, hoeft haar plek niet eerst te verlaten.
    if (this.sessions.get(conn)?.member !== member) this.detach(conn);
    this.attach(conn, room, member);
  }

  /**
   * Je plek terugnemen in een andere browser of op een ander apparaat, met je naam en pincode.
   * Geeft het token (daarmee hervat de browser gewoon). Na `PIN_FREE_TRIES` foute pogingen
   * moet je voor elke volgende poging `PIN_RETRY_MS` wachten, tot het een keer lukt.
   */
  claim(code: string, rawName: unknown, pin: string): ClaimResult {
    const room = this.rooms.get(code);
    if (!room) return { error: `Kamer ${code} bestaat niet (meer).`, reason: 'not-found' };
    const name = cleanName(rawName)?.toLowerCase();
    const member = room.members.find((m) => !m.bot && m.name.toLowerCase() === name);
    if (!member) return { error: 'Er speelt niemand met die naam in deze kamer.', reason: 'unknown' };
    if (!member.pin) {
      return { error: `${member.name} heeft nog geen pincode.`, reason: 'no-pin' };
    }
    const now = this.opts.now();
    const wait = pinWait(member, now);
    if (wait > 0) return { error: 'Te vaak een verkeerde pincode. Even wachten.', reason: 'locked', retryIn: wait };
    if (!verifyPin(pin, member.pin)) {
      pinFailed(member, now);
      this.persist(room);
      const left = Math.max(0, PIN_FREE_TRIES - (member.pinFails ?? 0));
      return { error: 'Die pincode klopt niet.', reason: 'wrong', left, ...(left === 0 ? { retryIn: PIN_RETRY_MS } : {}) };
    }
    pinPassed(member);
    room.lastActivity = now;
    this.persist(room);
    this.opts.log(`kamer ${room.code}: plek teruggenomen met pincode`);
    return { token: member.token };
  }

  /**
   * Hoe het ervoor staat in de kamers die een browser al kent (kamercode + token), in dezelfde
   * volgorde, ook afgelopen spellen (met de winnaar). Plekken die niet (meer) bestaan en bots vallen weg.
   */
  gamesForSeats(seats: SeatKey[]): MyGame[] {
    return seats.flatMap(({ code, token }) => {
      const room = this.rooms.get(code);
      const member = room?.members.find((m) => m.token === token && !m.bot);
      return room && member ? [myGame(room, member)] : [];
    });
  }

  /** Plekken die niet meer bestaan: de kamer is weg, of dit token hoort er niet (meer) bij. */
  goneSeats(seats: SeatKey[]): string[] {
    return seats.flatMap(({ code, token }) => {
      const room = this.rooms.get(code);
      return room?.members.some((m) => m.token === token && !m.bot) ? [] : [code];
    });
  }

  /**
   * Al je lopende spellen (wachtkamer of bezig) met deze naam en pincode, bijvoorbeeld op een nieuw
   * apparaat of vanaf het icoon op je beginscherm. Dezelfde bescherming als bij `claim`: een plek
   * die op slot zit, wordt niet geprobeerd. Vindt de pincode niets, dan telt dat als foute poging
   * voor elke plek met die naam; vindt hij wel iets, dan niet (misschien heb je ergens anders een
   * andere pincode). Het antwoord zegt niet of de naam bestaat.
   */
  findGames(rawName: unknown, pin: string): MyGamesResult {
    const name = cleanName(rawName)?.toLowerCase();
    if (!name) return { error: 'Vul je naam en een pincode van 4 cijfers in.', reason: 'invalid' };
    const now = this.opts.now();
    const seats: { room: Room; member: Member }[] = [];
    for (const room of this.rooms.values()) {
      if (room.status === 'finished') continue;
      for (const member of room.members) {
        if (!member.bot && member.pin && member.name.toLowerCase() === name) seats.push({ room, member });
      }
    }
    const open = seats.filter((s) => pinWait(s.member, now) <= 0);
    const locked = seats.length - open.length;
    const found = open.filter((s) => verifyPin(pin, s.member.pin));
    if (found.length === 0) {
      for (const { room, member } of open) {
        pinFailed(member, now);
        this.persist(room);
      }
      if (open.length === 0 && locked > 0) {
        const retryIn = Math.min(...seats.map((s) => pinWait(s.member, now)));
        return { error: 'Te vaak een verkeerde pincode. Even wachten.', reason: 'locked', retryIn };
      }
      return { error: 'Geen spellen gevonden met die naam en pincode.', reason: 'wrong' };
    }
    for (const { room, member } of found) {
      if (member.pinFails) {
        pinPassed(member);
        this.persist(room);
      }
    }
    this.opts.log(`${found.length} spel(len) opgehaald met naam en pincode`);
    const games = found
      .map(({ room, member }) => myGame(room, member))
      .sort((a, b) => b.at - a.at);
    return locked > 0 ? { games, locked } : { games };
  }

  /** Je eigen pincode instellen of wijzigen. */
  private setPin(conn: Connection, pin: string) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'NOT_IN_ROOM', 'Alleen spelers hebben een pincode.');
    const { room, member } = session;
    member.pin = hashPin(pin);
    member.pinFails = 0;
    member.pinLastFail = undefined;
    conn.send({ type: 'pinSaved' });
    this.broadcastRoom(room);
    this.persist(room);
  }

  /** Host: een nieuwe pincode voor een speler die de zijne kwijt is. Alleen de host ziet hem, om door te geven. */
  private resetPin(conn: Connection, player: PlayerId) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (room.hostToken !== member.token) return this.error(conn, 'NOT_HOST', 'Alleen de host kan een nieuwe pincode maken.');
    const target = room.member(player);
    if (!target || target.bot || target === member) return this.error(conn, 'INVALID_MESSAGE', 'Voor deze speler kun je geen pincode maken.');
    const pin = randomPin();
    target.pin = hashPin(pin);
    target.pinFails = 0;
    target.pinLastFail = undefined;
    conn.send({ type: 'pinIssued', player, pin });
    this.broadcastRoom(room);
    this.persist(room);
    this.opts.log(`kamer ${room.code}: host maakte een nieuwe pincode`);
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
      if (!room.members.some((m) => !m.bot)) {
        this.deleteRoom(room);
        return;
      }
      this.persist(room);
    } else {
      member.conn = null; // plek blijft; terugkomen kan met het token
      member.call = null;
    }
    this.broadcastRoom(room);
  }

  /**
   * Het spel voor iedereen stoppen: de kamer verdwijnt (ook uit de database).
   * Alleen de host mag dat (wie alleen tegen bots speelt, is altijd de host).
   */
  private end(conn: Connection) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (room.hostToken !== member.token) {
      const host = room.host;
      return this.error(conn, 'NOT_HOST', `Alleen ${host?.name ?? 'de host'} kan het spel voor iedereen stoppen.`);
    }
    const message =
      room.status === 'lobby'
        ? `${member.name} heeft de wachtkamer opgeheven.`
        : `${member.name} heeft ${room.settings.name ? `het spel ${room.settings.name}` : 'het spel'} gestopt.`;
    this.sessions.delete(conn);
    this.closeRoom(room, message, member);
    this.opts.log(`kamer ${room.code} gestopt door de host`);
  }

  /**
   * Een kamer weghalen (ook uit de database) en iedereen erin laten weten waarom: wie verbonden is
   * krijgt `ROOM_CLOSED`, wie niet online is een seintje (als dat aan staat). `skip` (wie stopt) niet.
   */
  private closeRoom(room: Room, message: string, skip?: Member) {
    for (const m of room.members) {
      if (m === skip || m.bot) continue;
      if (m.conn) {
        this.sessions.delete(m.conn);
        m.conn.send({ type: 'error', code: 'ROOM_CLOSED', message });
      } else if (m.push && this.opts.notify) {
        void this.opts.notify(m.push, { title: pushTitle(room), body: message, url: '/', tag: `eiland-${room.code}` }).catch(() => {});
      }
    }
    for (const c of room.spectators.keys()) {
      this.sessions.delete(c);
      c.send({ type: 'error', code: 'ROOM_CLOSED', message });
    }
    room.spectators.clear();
    this.deleteRoom(room);
  }

  /**
   * Beheer: een kamer hard stoppen, wat er ook speelt (bijv. een vergeten spel van vóór de pincodes).
   * Net als bij de host verdwijnt de kamer voor iedereen. `false` als de kamer niet (meer) bestaat.
   */
  adminStop(code: string): boolean {
    const room = this.rooms.get(code);
    if (!room) return false;
    const message =
      room.status === 'lobby'
        ? 'De beheerder heeft de wachtkamer opgeheven.'
        : `De beheerder heeft ${room.settings.name ? `het spel ${room.settings.name}` : 'het spel'} gestopt.`;
    this.closeRoom(room, message);
    this.opts.log(`kamer ${room.code} gestopt door de beheerder`);
    return true;
  }

  /** Beheer: alle kamers (wachtkamer, bezig of afgelopen), de laatst actieve eerst. Geen tokens of pincodes. */
  adminRooms(): AdminRoom[] {
    return [...this.rooms.values()]
      .map((room): AdminRoom => ({
        code: room.code,
        ...(room.settings.name ? { title: room.settings.name } : {}),
        ...(room.host ? { host: room.host.name } : {}),
        status: room.status,
        players: [...room.members]
          .sort((a, b) => a.id - b.id)
          .map((m) => ({ name: m.name, bot: m.bot, online: !m.bot && Boolean(m.conn), pin: !m.bot && Boolean(m.pin) })),
        watchers: room.spectators.size,
        turn: room.status === 'lobby' ? null : (room.game?.turn ?? null),
        async: isAsyncGame(room.settings),
        created: room.createdAt,
        at: room.lastActivity,
      }))
      .sort((a, b) => b.at - a.at);
  }

  /**
   * Uit dit spel stappen (niet de host): een bot neemt je plek voorgoed over en speelt het spel uit.
   * Je sleutel, pincode en seintjes vervallen: het spel staat niet meer bij je spellen en terugkomen
   * kan niet. De anderen zien het in de chat. De host stopt het spel desnoods voor iedereen (`end`).
   */
  private quit(conn: Connection) {
    const session = this.sessions.get(conn);
    const member = session?.member;
    if (!session || !member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen uit een spel stappen.');
    const { room } = session;
    if (room.status !== 'playing' || !room.game || room.game.phase === 'gameOver') {
      return this.error(conn, 'GAME_NOT_STARTED', 'Uitstappen kan alleen tijdens het spel.');
    }
    if (room.hostToken === member.token) {
      return this.error(conn, 'INVALID_MESSAGE', 'De host kan niet uitstappen, wel het spel voor iedereen stoppen.');
    }
    this.sessions.delete(conn);
    // Vanaf nu een gewone bot; met de oude sleutel of pincode kom je er niet meer in.
    member.token = randomBytes(24).toString('base64url');
    member.conn = null;
    member.call = null;
    member.bot = true;
    member.quit = true;
    member.away = false;
    member.selfBot = false;
    member.tradeBot = false;
    member.timeouts = 0;
    member.push = null;
    member.sms = null;
    this.smsPlanned.delete(member);
    this.smsCodes.delete(member);
    member.pin = undefined;
    member.pinFails = undefined;
    member.pinLastFail = undefined;
    const now = this.opts.now();
    this.addChat(room, { from: 'Eiland', player: null, text: `${member.name} is uit het spel gestapt. Een bot speelt verder.`, at: now });
    this.refreshAutopilot(room, now);
    this.broadcastRoom(room);
    this.persist(room);
    this.opts.log(`kamer ${room.code}: een speler is uitgestapt, een bot speelt verder`);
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
    this.startGame(room);
  }

  /**
   * Het gekozen aantal spelers is compleet door iemand die net binnenkwam. Alleen de host start het
   * spel (nooit vanzelf: anders begon het soms voordat iedereen er echt was, bijvoorbeeld als iemand
   * twee keer meedeed). Heeft de host Eiland niet in beeld maar wel seintjes aan, dan komt er een seintje.
   */
  private notifyHostFull(room: Room) {
    const target = room.settings.playerCount;
    const notify = this.opts.notify;
    if ((!notify && !this.opts.sms) || room.status !== 'lobby' || target === null || room.members.length < target) return;
    const host = room.host;
    if (!host) return;
    const looking = host.conn !== null && host.visible !== false;
    const full = () => `vol|${room.members.map((m) => m.key).join(',')}`;
    const key = full();
    const names = room.members.filter((m) => m !== host).map((m) => m.name);
    const body = `Iedereen is er (${names.join(', ')}): start het spel.`;
    this.planSms(room, host, key, body, looking, () => room.status === 'lobby' && room.host === host && full() === key);
    const subscription = notify ? host.push : null;
    if (!notify || !subscription || looking || host.notified === key) return;
    host.notified = key;
    const payload: PushPayload = { title: pushTitle(room), body, url: `/?kamer=${room.code}`, tag: `eiland-${room.code}` };
    void notify(subscription, payload).then((result) => {
      if (result === 'gone' && host.push === subscription) {
        host.push = null;
        this.persist(room);
      }
    });
  }

  private startGame(room: Room) {
    // Willekeurige beurtvolgorde en een geheime sleutel van 256 bits voor bord, worpen en kaarten.
    const lobbyIds = new Map(room.members.map((m) => [m, m.id]));
    for (let i = room.members.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [room.members[i], room.members[j]] = [room.members[j]!, room.members[i]!];
    }
    room.members.forEach((m, i) => (m.id = i));
    // Chatberichten uit de lobby verwijzen nog naar de oude volgorde (kleuren!): omzetten.
    const remap = new Map(room.members.map((m) => [lobbyIds.get(m)!, m.id]));
    room.chat = room.chat.map((c) => (c.player === null ? c : { ...c, player: remap.get(c.player) ?? null }));
    room.remapBanners(remap);

    const now = this.opts.now();
    room.game = createGame({
      playerCount: room.members.length,
      seed: randomBytes(32).toString('hex'),
      victoryPointsToWin: room.settings.victoryPoints,
      discardLimit: room.settings.discardLimit,
      // Op je gemak geen bouwronde: anders wacht iedere beurt op iedereen.
      ...(isAsyncGame(room.settings) ? { buildPhase: false } : {}),
    });
    room.initialGame = structuredClone(room.game);
    room.review = null;
    room.status = 'playing';
    room.events = [];
    room.lastChange = now;
    room.clock = advanceClock(null, room.game, room.settings.turnSeconds, now);
    room.paused = false;
    room.timedOut = '';
    this.broadcastRoom(room);
    // Een nieuw spel (ook na "nog een potje"): de geschiedenis begint opnieuw.
    this.forEach(room, (c) => c.send({ type: 'events', events: [], replay: true }));
    this.broadcastGame(room);
    this.forEach(room, (c) => c.send({ type: 'chat', messages: room.chat, replay: true }));
    this.notifyWaiting(room);
    this.persist(room, { fromSeq: 0, events: [] });
    this.opts.log(`kamer ${room.code}: spel gestart met ${room.members.length} spelers`);
  }

  private hostOnly(conn: Connection, change: (room: Room, host: Member) => void) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (room.hostToken !== member.token) return this.error(conn, 'NOT_HOST', 'Alleen de host kan dit doen.');
    if (room.status !== 'lobby') return this.error(conn, 'ALREADY_STARTED', 'Het spel is al begonnen.');
    change(room, member);
    this.broadcastRoom(room);
    this.persist(room);
  }

  // -------------------------------------------------------------------------
  // Spel
  // -------------------------------------------------------------------------

  /**
   * Bot voor mij. `all`: even niet meedoen, de bot speelt meteen alles voor je (ook op je gemak en zonder
   * tijdslimiet). `trade`: je speelt zelf, de bot beantwoordt alleen ruilvoorstellen (zie `tradeBotStep`).
   * `off`: alles zelf. Na `all` en weer zelf spelen geldt de ruilhulp weer zoals hij stond.
   */
  private botMode(conn: Connection, mode: BotMode) {
    const session = this.sessions.get(conn);
    const member = session?.member;
    if (!session || !member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen een bot voor zich laten spelen.');
    const { room } = session;
    if (room.status !== 'playing' || !room.game || room.game.phase === 'gameOver') {
      return this.error(conn, 'GAME_NOT_STARTED', 'De bot kan alleen tijdens het spel voor je spelen.');
    }
    if (mode === 'all') {
      if (member.away && member.selfBot) return;
      member.away = true;
      member.selfBot = true;
      this.refreshAutopilot(room, this.opts.now());
    } else {
      member.tradeBot = mode === 'trade';
      // Zelf weer spelen (ook als de bot het overnam omdat de tijd verliep).
      if (member.away) {
        member.away = false;
        member.selfBot = false;
        member.timeouts = 0;
      }
    }
    this.broadcastRoom(room);
    this.persist(room);
  }

  private humanAction(conn: Connection, seq: number, action: Action) {
    const session = this.sessions.get(conn);
    if (!session) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (!member) return this.error(conn, 'SPECTATOR', 'Toeschouwers kunnen niet meespelen.');
    if (!room.game) return this.error(conn, 'GAME_NOT_STARTED', 'Het spel is nog niet begonnen.');
    if (!this.apply(room, member, action, 'human', conn, seq)) return;
    member.timeouts = 0;
    if (member.away) {
      member.away = false;
      member.selfBot = false;
      this.broadcastRoom(room);
      this.persist(room);
    }
  }

  /** Eén actie toepassen, iedereen bijwerken en opslaan. Geeft `true` als de actie geaccepteerd is. */
  private apply(room: Room, member: Member, action: Action, source: 'human' | 'bot' | 'timeout', conn?: Connection, seq = 0): boolean {
    const game = room.game!;
    let result: ReturnType<typeof applyAction>;
    try {
      result = applyAction(game, member.id, action);
    } catch {
      // Onverwachte invoer die de engine niet netjes afving: behandelen als ongeldige actie.
      result = { ok: false, error: { code: 'INVALID_ACTION', message: 'Ongeldige actie.' } };
    }
    if (!result.ok) {
      if (conn) conn.send({ type: 'rejected', seq, error: result.error });
      else this.opts.log(`kamer ${room.code}: ${source}-actie geweigerd (${result.error.code}) ${JSON.stringify(action)}`);
      return false;
    }

    const now = this.opts.now();
    const fromSeq = room.events.length;
    room.game = result.state;
    room.events.push(...result.events);
    room.lastChange = now;
    room.lastActionType = action.type;
    room.lastActivity = now;
    room.clock = advanceClock(room.clock, room.game, room.settings.turnSeconds, now);

    this.broadcastEvents(room, result.events);
    this.broadcastGame(room);
    if (room.game.phase === 'gameOver') {
      room.status = 'finished';
      room.clock = null;
      this.recordResult(room);
      this.broadcastRoom(room);
      this.opts.log(`kamer ${room.code}: spel afgelopen`);
    }
    this.notifyWaiting(room);
    this.persist(room, { fromSeq, events: result.events, action: { seq: room.game.version, player: member.id, action } });
    return true;
  }

  /**
   * Na afloop: de terugblik van de ultra-bot voor deze speler. De server speelt het spel na vanaf de
   * beginstand met het actielog uit de opslag; dat gebeurt één keer per spel.
   */
  private async sendReview(conn: Connection) {
    const session = this.sessions.get(conn);
    const member = session?.member;
    if (!session || !member) return this.error(conn, 'SPECTATOR', 'Alleen spelers krijgen een terugblik.');
    const { room } = session;
    const game = room.game;
    if (room.status !== 'finished' || !game || game.phase !== 'gameOver') {
      return this.error(conn, 'GAME_NOT_STARTED', 'De terugblik komt als het spel afgelopen is.');
    }
    if (room.review?.game !== game) room.review = { game, result: this.computeReview(room, game) };
    const review = await room.review.result;
    if (this.sessions.get(conn)?.room !== room) return;
    conn.send({ type: 'review', review: review?.players[member.id] ?? null, luck: review?.players.map((p) => p.luck) ?? [] });
  }

  private async computeReview(room: Room, game: GameState): Promise<GameReview | null> {
    const initial = room.initialGame;
    if (!initial) return null;
    try {
      await this.opts.store.flush();
      const log = (await this.opts.store.actions(room.code)).filter((a) => a.seq > initial.version && a.seq <= game.version);
      // Alleen een volledig logboek (oudere spellen of een gat in de opslag: geen terugblik).
      if (log.length !== game.version - initial.version || log.some((a, i) => a.seq !== initial.version + i + 1)) return null;
      const names = room.members.slice().sort((a, b) => a.id - b.id).map((m) => m.name);
      return reviewGame(initial, log, names);
    } catch (err) {
      this.opts.log(`kamer ${room.code}: terugblik mislukt (${err instanceof Error ? err.message : String(err)})`);
      return null;
    }
  }

  private botStep(room: Room, now: number): boolean {
    const game = room.game!;
    for (const p of waitingFor(game)) {
      const member = room.member(p);
      if (!member || !this.isAutopilot(room, member, now)) continue;
      // Bots spelen op het niveau van de kamer; de invaller voor een mens speelt "normaal".
      const level = member.bot ? room.settings.botLevel : 'normal';
      const action = chooseBotAction(game, p, this.random, level);
      if (action) {
        // Een eigen beurt van een mens die de bot speelt, telt voor de ranglijst (één keer per beurt).
        const before = { botTurns: member.botTurns, botTurn: member.botTurn };
        const key = turnKey(game);
        const counted = !member.bot && game.currentPlayer === p && member.botTurn !== key;
        if (counted) {
          member.botTurns = (member.botTurns ?? 0) + 1;
          member.botTurn = key;
        }
        if (this.apply(room, member, action, 'bot')) {
          if (counted) this.broadcastRoom(room);
          return true;
        }
        Object.assign(member, before);
      }
      // Een bot die op reacties op zijn ruilvoorstel wacht, wacht niet eeuwig op mensen.
      if (!action && game.tradeOffer?.from === p && now - room.lastChange > this.opts.offerPatienceMs) {
        if (this.apply(room, member, { type: 'cancelTrade' }, 'bot')) return true;
      }
    }
    return false;
  }

  /**
   * Bot voor mij, alleen bij ruilen: op een ruilvoorstel zegt de bot voor wie dat aanzette na een paar
   * tellen ja als het een dorp of stad oplevert, en anders pas na een minuut nee (meteen nee verraadt dat
   * er een bot antwoordt). Wie eerder zelf antwoordt, gaat voor; speelt de bot al alles, dan doet die het.
   */
  private tradeBotStep(room: Room, now: number): boolean {
    const game = room.game!;
    const offer = game.phase === 'main' ? game.tradeOffer : null;
    if (!offer) {
      room.offerSince = null;
      return false;
    }
    if (room.offerSince?.id !== offer.id) room.offerSince = { id: offer.id, at: now };
    const waited = now - room.offerSince.at;
    for (const m of room.members) {
      if (!m.tradeBot || m.bot || this.isAutopilot(room, m, now)) continue;
      const yes = tradeHelperAnswer(game, m.id);
      if (yes === null || waited < (yes ? this.opts.tradeBotYesMs : this.opts.tradeBotNoMs)) continue;
      // Op een vraag ("ik wil een steen") is ja een bod: wat je ervoor wilt hebben.
      const counter = yes && isTradeRequest(offer) ? tradeHelperCounter(game, m.id) : null;
      const action: Action = counter
        ? { type: 'counterTrade', offerId: offer.id, ...counter }
        : { type: 'respondTrade', offerId: offer.id, accept: yes };
      if (this.apply(room, m, action, 'bot')) return true;
    }
    return false;
  }

  /**
   * Bedenktijd voor de volgende botzet: langer na het gooien (dobbelstenen en
   * opbrengst bekijken) en aan het begin van een beurt, zodat je kunt volgen wat er gebeurt.
   * Na een dorp of stad (niet in de opbouwronde) minstens zo lang als het bouwfilmpje duurt.
   */
  private botDelay(room: Room): number {
    const speed = { fast: 0.5, normal: 1, slow: 1.8 }[room.settings.botSpeed] ?? 1;
    const after = room.lastActionType;
    const factor = after === 'rollDice' ? 1.8 : after === 'endTurn' ? 1.3 : after === 'moveRobber' || after === 'steal' ? 1.4 : 1.2;
    const delay = this.opts.botDelayMs * factor * speed;
    const built = (after === 'placeSettlement' || after === 'buildCity') && !room.game?.phase.startsWith('setup');
    return built && this.opts.botDelayMs > 0 ? Math.max(delay, BUILD_FILM_MS) : delay;
  }

  /**
   * De tijd is om. Voor de speler aan de beurt maakt een bot de beurt af (dobbelen, zo nodig
   * de rover, dan beëindigen; bouwen doet hij niet). Bij afleggen legt een bot af voor wie
   * nog moet, een ruilvoorstel waarop niet geantwoord is vervalt, en in de bouwronde is de
   * bouwer klaar.
   */
  private timeout(room: Room) {
    // Wat de bot hier allemaal doet, geeft samen hooguit één seintje per speler (aan het eind).
    this.quiet = room;
    try {
      this.timeoutSteps(room);
    } finally {
      this.quiet = null;
    }
    this.notifyWaiting(room);
  }

  private timeoutSteps(room: Room) {
    const game = room.game!;
    const clock = room.clock!;
    const term = `${clock.turnKey}|${clock.kind}|${clock.waitKey}`;
    const firstTime = room.timedOut !== term;
    room.timedOut = term;
    let awayChanged = false;
    const blame = (member: Member) => {
      if (!firstTime || member.bot) return;
      member.timeouts++;
      if (member.timeouts >= 2 && !member.away) {
        member.away = true;
        awayChanged = true;
      }
    };

    switch (clock.kind) {
      case 'build': {
        // Niet gebouwd binnen de tijd: "klaar" (geen strafpunt, bouwen is vrijwillig).
        const builder = game.buildQueue?.[0];
        const member = builder === undefined ? undefined : room.member(builder);
        if (member) this.apply(room, member, { type: 'endTurn' }, 'timeout');
        break;
      }
      case 'discard':
        for (const p of waitingFor(game)) {
          const member = room.member(p)!;
          const action = chooseBotAction(room.game!, p, this.random);
          if (action) this.apply(room, member, action, 'timeout');
          blame(member);
        }
        break;
      case 'trade': {
        // Geen antwoord is "nee" (geen strafpunt: antwoorden is niet verplicht).
        const offer = game.tradeOffer;
        if (!offer) break;
        // Alle "nee"s tegelijk: wie het voorstel deed, krijgt daarover één seintje (zie `timeout`).
        offer.responses.forEach((r, p) => {
          const member = room.member(p);
          if (r === 'pending' && member && room.game?.tradeOffer?.id === offer.id) {
            this.apply(room, member, { type: 'respondTrade', offerId: offer.id, accept: false }, 'timeout');
          }
        });
        break;
      }
      case 'turn': {
        const member = room.member(game.currentPlayer)!;
        blame(member);
        this.finishTurn(room, member);
        break;
      }
    }
    if (awayChanged) {
      this.broadcastRoom(room);
      this.persist(room);
    }
  }

  /**
   * De beurt afmaken voor wie te laat is. Stopt zodra het spel op anderen wacht (bij een 7:
   * afleggen); daarna loopt de klok verder met de resterende tijd (0) en gaat het hier verder.
   */
  private finishTurn(room: Room, member: Member) {
    const turnKey = room.clock?.turnKey;
    for (let i = 0; i < 40; i++) {
      const game = room.game!;
      if (game.phase === 'gameOver' || room.clock?.turnKey !== turnKey || room.clock?.kind !== 'turn') return;
      if (game.phase === 'main') {
        if (game.tradeOffer) this.apply(room, member, { type: 'cancelTrade' }, 'timeout');
        this.apply(room, member, { type: 'endTurn' }, 'timeout');
        return;
      }
      // Gewoon dobbelen (geen ontwikkelingskaarten spelen namens iemand); verder wat de bot kiest.
      const action: Action | null = game.phase === 'roll' ? { type: 'rollDice' } : chooseBotAction(game, game.currentPlayer, this.random);
      if (!action || !this.apply(room, member, action, 'timeout')) return;
    }
  }

  private isAutopilot(room: Room, m: Member, now: number): boolean {
    if (m.bot || m.away) return true;
    // Op je gemak is weg zijn normaal: alleen wie de tijd herhaaldelijk laat verlopen, krijgt een invaller.
    if (isAsyncGame(room.settings)) return false;
    return room.status === 'playing' && !m.conn && now - m.lastSeen > this.opts.autopilotGraceMs;
  }

  private refreshAutopilot(room: Room, now: number) {
    const key = room.members.map((m) => (this.isAutopilot(room, m, now) ? '1' : '0')).join('');
    if (key !== room.autopilotKey) {
      room.autopilotKey = key;
      this.broadcastRoom(room);
    }
  }

  private chat(conn: Connection, text: string) {
    const session = this.sessions.get(conn);
    if (!session) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    // Toeschouwers mogen meepraten; hun berichten krijgen een kenmerk, zodat ze niet als speler of als Eiland lijken.
    const message: ChatMessage = {
      from: member?.name ?? room.spectators.get(conn)?.name ?? 'Toeschouwer',
      player: member ? member.id : null,
      text: room.settings.chatFilter ? filterProfanity(text) : text,
      at: this.opts.now(),
      ...(member ? {} : { watcher: true }),
    };
    this.addChat(room, message);
    this.persist(room);
    this.queueBotChat(room, message);
  }

  private addChat(room: Room, message: ChatMessage) {
    room.chat.push(message);
    if (room.chat.length > CHAT_HISTORY) room.chat.splice(0, room.chat.length - CHAT_HISTORY);
    this.forEach(room, (c) => c.send({ type: 'chat', messages: [message] }));
  }

  // -------------------------------------------------------------------------
  // Spandoek achter het vliegtuigje
  // -------------------------------------------------------------------------

  /**
   * Een bericht dat een tijdje rondvliegt, bij iedereen aan tafel. Eén per speler: een nieuw spandoek
   * vervangt je vorige. Het komt ook in de chat, zodat het niet verloren gaat voor wie het zeeleven uit
   * heeft of pas komt kijken als het spandoek al weg is.
   */
  private banner(conn: Connection, raw: string, hours: BannerHours) {
    const session = this.sessions.get(conn);
    if (!session) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (!member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen een spandoek laten vliegen.');
    const now = this.opts.now();
    if (member.lastBanner !== undefined && now - member.lastBanner < BANNER_COOLDOWN_MS) {
      return this.error(conn, 'TOO_SOON', 'Je liet net al een spandoek vliegen; even geduld.');
    }
    member.lastBanner = now;
    const text = room.settings.chatFilter ? filterProfanity(raw) : raw;
    const banner: Banner = { id: newKey(), player: member.id, from: member.name, text, at: now, until: now + hours * 3_600_000 };
    room.banners = [...room.banners.filter((b) => b.player !== member.id && b.until > now), banner];
    this.broadcastRoom(room);
    this.addChat(room, { from: member.name, player: member.id, text, at: now, banner: true });
    this.persist(room);
  }

  private bannerDown(conn: Connection) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'SPECTATOR', 'Alleen spelers hebben een spandoek.');
    const { room, member } = session;
    if (!room.banners.some((b) => b.player === member.id)) return;
    room.banners = room.banners.filter((b) => b.player !== member.id);
    this.broadcastRoom(room);
    this.persist(room);
  }

  /** Verlopen spandoeken weg (ook in de opslag), zodat niemand ze nog ziet. */
  private expireBanners(room: Room, now: number) {
    if (!room.banners.some((b) => b.until <= now)) return;
    room.banners = room.banners.filter((b) => b.until > now);
    this.broadcastRoom(room);
    this.persist(room);
  }

  // -------------------------------------------------------------------------
  // Pratende bots
  // -------------------------------------------------------------------------

  /** Moet er een bot op dit bericht antwoorden? Dan na wat bedenktijd (een nieuw bericht schuift het op). */
  private queueBotChat(room: Room, message: ChatMessage) {
    if (!this.opts.botChat || room.status === 'finished') return;
    const bots = room.members.filter((m) => m.bot).map((m) => ({ id: m.id, name: m.name }));
    const now = this.opts.now();
    const id = pickResponder({
      message,
      chat: room.chat,
      bots,
      humans: room.members.filter((m) => !m.bot).length,
      now,
      random: Math.random,
    });
    const bot = id === null ? undefined : room.members.find((m) => m.bot && m.id === id);
    if (bot) room.botChatDue = { token: bot.token, to: message.from, at: now + this.opts.botChatDelayMs };
  }

  /** Binnen de limieten (per kamer per uur, alle kamers per dag)? Telt het bericht dan meteen mee. */
  private allowBotChat(room: Room, now: number): boolean {
    room.botChatTimes = room.botChatTimes.filter((t) => now - t < 60 * 60_000);
    if (room.botChatTimes.length >= this.opts.botChatPerHour) return false;
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.botChatDay) {
      this.botChatDay = day;
      this.botChatToday = 0;
    }
    if (this.botChatToday >= this.opts.botChatPerDay) {
      if (this.botChatLimitLogged !== day) this.opts.log(`bot-chat: daglimiet van ${this.opts.botChatPerDay} berichten bereikt`);
      this.botChatLimitLogged = day;
      return false;
    }
    this.botChatToday++;
    room.botChatTimes.push(now);
    return true;
  }

  private botChatStep(room: Room, now: number) {
    const due = room.botChatDue;
    const chatter = this.opts.botChat;
    if (!due || !chatter || room.botChatBusy || now < due.at) return;
    room.botChatDue = null;
    const bot = room.members.find((m) => m.bot && m.token === due.token);
    if (!bot || !this.allowBotChat(room, now)) return;
    const names: string[] = [];
    const isBot: boolean[] = [];
    for (const m of room.members) {
      names[m.id] = m.name;
      isBot[m.id] = m.bot;
    }
    const request = botChatRequest({
      bot: bot.id,
      names,
      bots: isBot,
      status: room.status,
      game: room.game,
      events: room.events,
      chat: room.chat,
      victoryPoints: room.settings.victoryPoints,
      botLevel: room.settings.botLevel,
      chatFilter: room.settings.chatFilter,
      to: due.to,
    });
    room.botChatBusy = true;
    void chatter(request)
      .catch((err: unknown) => {
        this.opts.log(`bot-chat: ${(err as Error).message}`);
        return null;
      })
      .then((text) => {
        room.botChatBusy = false;
        // Kamer opgeruimd of bot vertrokken terwijl hij nadacht: dan niets.
        if (!text || this.rooms.get(room.code) !== room || !room.members.includes(bot)) return;
        const message: ChatMessage = {
          from: bot.name,
          player: bot.id,
          text: room.settings.chatFilter ? filterProfanity(text) : text,
          at: this.opts.now(),
        };
        room.chat.push(message);
        if (room.chat.length > CHAT_HISTORY) room.chat.splice(0, room.chat.length - CHAT_HISTORY);
        this.forEach(room, (c) => c.send({ type: 'chat', messages: [message] }));
        this.persist(room);
      });
  }

  // -------------------------------------------------------------------------
  // Sociaal: reacties, porren, nog een potje
  // -------------------------------------------------------------------------

  private react(conn: Connection, emoji: Reaction) {
    const session = this.sessions.get(conn);
    if (!session) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (!member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen reageren.');
    const now = this.opts.now();
    if (member.lastReaction !== undefined && now - member.lastReaction < REACTION_COOLDOWN_MS) return; // stil negeren
    member.lastReaction = now;
    this.forEach(room, (c) => c.send({ type: 'reaction', player: member.id, emoji }));
  }

  private poke(conn: Connection, target: PlayerId) {
    const session = this.sessions.get(conn);
    if (!session) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (!member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen porren.');
    const other = room.member(target);
    const now = this.opts.now();
    if (room.status !== 'playing' || !room.game || !other || other === member || other.bot || !waitingFor(room.game).includes(target)) {
      return this.error(conn, 'INVALID_MESSAGE', 'Deze speler hoeft nu niets te doen.');
    }
    if (now - room.lastChange < POKE_AFTER_MS) {
      return this.error(conn, 'TOO_SOON', `Geef ${other.name} nog even de tijd.`);
    }
    if (member.lastPoke !== undefined && now - member.lastPoke < POKE_COOLDOWN_MS) {
      return this.error(conn, 'TOO_SOON', 'Je hebt net al gepord; even geduld.');
    }
    member.lastPoke = now;
    this.forEach(room, (c) => c.send({ type: 'poked', by: member.id, player: target }));
  }

  /**
   * Na afloop "nog een potje": je gaat naar de wachtkamer van het volgende potje. De eerste maakt hem
   * (dezelfde instellingen en bots, hij of zij is de host); wie daarna komt, schuift aan. Het afgelopen
   * spel blijft staan met de uitslag en het gesprek: iedereen kiest zelf, ook wie er nu niet is.
   * Wie al aanschoof, gaat terug naar die plek (ook als het nieuwe spel al loopt).
   */
  private rematch(conn: Connection) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'NOT_IN_ROOM', 'Je zit niet in een kamer.');
    const { room, member } = session;
    if (room.status !== 'finished') return this.error(conn, 'GAME_NOT_STARTED', 'Het spel is nog niet afgelopen.');
    let next = room.next ? this.rooms.get(room.next) : undefined;
    let seat = member.next ? next?.members.find((m) => m.token === member.next) : undefined;
    if (!next || !seat) {
      if (!next || next.status !== 'lobby' || next.members.length >= capacity(next)) {
        if (this.rooms.size >= this.opts.maxRooms) return this.error(conn, 'SERVER_FULL', 'De server is vol. Probeer het later opnieuw.');
        next = this.createNext(room, member);
        seat = next.host!;
        this.notifyRematch(room, member);
      } else {
        seat = this.addMember(next, member.name);
      }
      // Je pincode en seintjes gaan mee naar je nieuwe plek.
      if (member.pin) seat.pin = member.pin;
      if (member.push) seat.push = member.push;
      if (member.sms) seat.sms = member.sms;
      member.next = seat.token;
    }
    // Over naar de wachtkamer; in het afgelopen spel blijft je plek (terugkijken kan altijd).
    this.detach(conn);
    this.attach(conn, next, seat);
    this.notifyHostFull(next);
    this.persist(room);
    this.persist(next);
  }

  /** De wachtkamer voor het volgende potje: dezelfde instellingen en dezelfde bots, met `host` als host. */
  private createNext(room: Room, host: Member): Room {
    const next = new Room(this.newCode(), this.opts.now());
    next.settings = { ...room.settings };
    next.prev = room.code;
    this.rooms.set(next.code, next);
    next.hostToken = this.addMember(next, host.name).token;
    // Alleen echte bots (wie uitstapte en door een bot werd vervangen, heeft zijn eigen naam en kiest zelf).
    const bots = room.members.filter((m) => m.bot && BOT_NAMES.includes(m.name)).map((m) => m.name);
    for (const name of bots.sort((a, b) => BOT_NAMES.indexOf(a) - BOT_NAMES.indexOf(b))) {
      if (next.members.length < capacity(next)) this.addMember(next, name).bot = true;
    }
    room.next = next.code;
    this.opts.log(`kamer ${room.code}: nog een potje in kamer ${next.code}`);
    return next;
  }

  /** Wie er nu niet bij is, krijgt een seintje (als dat aan staat): er staat een nieuw potje klaar. */
  private notifyRematch(room: Room, by: Member) {
    const notify = this.opts.notify;
    if (!notify) return;
    const key = `potje|${room.next}`;
    for (const m of room.members) {
      const subscription = m.push;
      if (m === by || m.bot || !subscription || m.notified === key || (m.conn && m.visible !== false)) continue;
      m.notified = key;
      const payload: PushPayload = {
        title: pushTitle(room),
        body: `${by.name} wil nog een potje. Doe je mee?`,
        url: `/?kamer=${room.code}`,
        tag: `eiland-${room.code}`,
      };
      void notify(subscription, payload).then((result) => {
        if (result === 'gone' && m.push === subscription) {
          m.push = null;
          this.persist(room);
        }
      });
    }
  }

  /** Na afloop: de wachtkamer van het volgende potje, zoals het afgelopen spel hem laat zien. */
  private nextGame(room: Room): NextGame | undefined {
    const next = room.status === 'finished' && room.next ? this.rooms.get(room.next) : undefined;
    if (!next) return undefined;
    return {
      host: next.host?.name ?? next.members.find((m) => !m.bot)?.name ?? 'Iemand',
      players: next.members.map((m) => m.name),
      open: next.status === 'lobby' && next.members.length < capacity(next),
    };
  }

  /** WebRTC-signalering doorgeven, alleen tussen spelers in dezelfde kamer die allebei meedoen. */
  private signal(conn: Connection, to: string, data: SignalData) {
    const session = this.sessions.get(conn);
    const from = session?.member;
    if (!session || !from?.call) return;
    const target = session.room.members.find((m) => m.key === to);
    if (!target || target === from || !target.call || !target.conn) return;
    target.conn.send({ type: 'signal', from: from.key, data });
  }

  // -------------------------------------------------------------------------
  // Pushmeldingen (op je gemak spelen)
  // -------------------------------------------------------------------------

  /** Een speler zet seintjes voor deze kamer aan (abonnement van de browser) of uit. */
  private setPush(conn: Connection, subscription: PushSubscriptionData | null) {
    const session = this.sessions.get(conn);
    if (!session?.member) return this.error(conn, 'NOT_IN_ROOM', 'Alleen spelers kunnen seintjes krijgen.');
    const { room, member } = session;
    member.push = subscription;
    this.persist(room);
  }

  /**
   * Wie moet er nu iets doen, en wat staat er in het seintje (alleen bij spellen op je gemak)? Na afloop
   * krijgt iedereen de uitslag (sleutel `einde`). Elke situatie heeft een eigen sleutel: daarmee krijgt
   * niemand twee keer hetzelfde seintje, en een geplande sms gaat alleen als de sleutel nog klopt.
   */
  private waitingMessages(room: Room, now: number): { turnKey: string; messages: Map<Member, WaitingMessage> } | null {
    const game = room.game;
    if (!game || !isAsyncGame(room.settings)) return null;
    const names = room.members.map((m) => m.name);
    const left = room.deadline !== null ? ` Je hebt ${formatDuration(room.deadline - now)}.` : '';

    // Eén seintje per beurt (in de opbouwronde per dorp-en-weg), per 7 en per ruilvoorstel,
    // en voor wie het voorstel deed één per reactie.
    const turnKey = `${game.turn}|${game.setupIndex}|${game.currentPlayer}`;
    const messages = new Map<Member, WaitingMessage>();
    if (game.phase === 'gameOver') {
      const winner = game.winner;
      for (const m of room.members) {
        const body = winner === m.id ? 'Je hebt gewonnen! 🏆' : `${names[winner ?? 0] ?? 'Iemand'} heeft gewonnen.`;
        messages.set(m, { key: 'einde', body: `Het spel is afgelopen. ${body}` });
      }
    } else {
      for (const p of waitingFor(game)) {
        const m = room.member(p);
        if (!m) continue;
        const offer = game.tradeOffer;
        const reply = offer && offer.from === p ? tradeReplies(offer, names) : null;
        if (game.phase === 'discard') {
          const n = game.pendingDiscards[p] ?? 0;
          messages.set(m, { key: `${turnKey}|afleggen`, body: `Er is een 7 gegooid: leg ${n} kaarten af.${left}` });
        } else if (p !== game.currentPlayer && offer) {
          // Een bot trekt zijn voorstel na een paar seconden in: daar is een seintje te laat voor.
          // En wie de bot laat antwoorden op ruilvoorstellen, hoeft er niet voor te komen kijken.
          const from = room.member(offer.from);
          if (!from || this.isAutopilot(room, from, now) || m.tradeBot) continue;
          const asker = names[offer.from] ?? 'Iemand';
          // Je tegenbod is afgewezen: daarover een eigen seintje (het voorstel zelf staat nog).
          const declined = offer.declined?.[p] === true;
          messages.set(m, {
            key: `${turnKey}|ruil|${offer.id}${declined ? '|nee' : ''}`,
            body: declined
              ? `${asker} wil je ${isTradeRequest(offer) ? 'bod' : 'tegenbod'} niet; het voorstel staat nog.${left}`
              : isTradeRequest(offer)
                ? `${asker} vraagt ${formatResources(offer.receive)}. Wat wil je ervoor?${left}`
                : `${asker} doet je een ruilvoorstel.${left}`,
          });
        } else if (offer && reply) {
          // Er is gereageerd op jouw ruilvoorstel. Loopt je klok weer, dan staat erbij hoeveel tijd je nog hebt.
          const clockRuns = room.clock?.kind === 'turn' ? left : '';
          messages.set(m, { key: `${turnKey}|reactie|${offer.id}|${reply.sig}`, body: `${reply.body}${clockRuns}`, reply: true });
        } else if (p === game.currentPlayer && game.phase === 'moveRobber') {
          // Na een 7 wacht je op wie moet afleggen; daarna ben jij weer aan zet, met de rover.
          messages.set(m, { key: `${turnKey}|rover`, body: `Jij mag de rover verzetten.${left}` });
        } else if (p === game.currentPlayer) {
          const what =
            game.phase === 'setupSettlement' || game.phase === 'setupRoad'
              ? 'Jij mag je dorp en weg plaatsen.'
              : game.phase === 'roll'
                ? 'Jij bent aan de beurt: gooi de dobbelstenen.'
                : 'Jij bent aan zet.';
          messages.set(m, { key: `${turnKey}|beurt`, body: `${what}${left}` });
        }
      }
    }

    return { turnKey, messages };
  }

  /**
   * Stuurt wie nu iets moet doen een seintje, als die Eiland niet in beeld heeft (alleen bij spellen op je
   * gemak): meteen een pushmelding, en wie een sms-nummer heeft even later een sms (zie `planSms`).
   */
  private notifyWaiting(room: Room) {
    const notify = this.opts.notify;
    if ((!notify && !this.opts.sms) || this.quiet === room) return;
    const now = this.opts.now();
    const waiting = this.waitingMessages(room, now);
    if (!waiting) return;
    const { turnKey, messages } = waiting;
    const url = `/?kamer=${room.code}`;
    for (const [m, { key, body, reply }] of messages) {
      if (m.bot || this.isAutopilot(room, m, now)) continue;
      // Wie het nu in beeld heeft, ziet het zelf: dat telt als gezien (ook als hij straks weggaat).
      const looking = m.conn !== null && m.visible !== false;
      // Een sms alleen als je iets moet doen, niet voor de uitslag.
      if (key !== 'einde') this.planWaitingSms(room, m, key, body, looking);
      const subscription = notify ? m.push : null;
      if ((reply ? m.replied : m.notified) === key) continue;
      if (!looking && !subscription) continue;
      if (reply) {
        m.replied = key;
        // Wie dit krijgt, weet ook dat hij aan zet is: daarover geen apart seintje meer deze beurt.
        m.notified = `${turnKey}|beurt`;
      } else m.notified = key;
      if (looking || !subscription || !notify) continue;
      const payload: PushPayload = { title: pushTitle(room), body, url, tag: `eiland-${room.code}` };
      void notify(subscription, payload).then((result) => {
        if (result === 'gone' && m.push === subscription) {
          m.push = null; // de browser heeft het abonnement opgezegd
          this.persist(room);
        }
      });
    }
  }

  // -------------------------------------------------------------------------
  // Sms-seintjes (Telnyx)
  // -------------------------------------------------------------------------

  /** Stap 1 van sms-seintjes aanzetten: een code naar het opgegeven nummer, om te bevestigen dat het van jou is. */
  private sendSmsCode(conn: Connection, input: string) {
    const member = this.sessions.get(conn)?.member;
    if (!member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen sms-seintjes krijgen.');
    const fail = (message: string) => conn.send({ type: 'sms', status: 'error', message });
    if (!this.opts.sms) return fail('De server kan op dit moment geen sms sturen.');
    const phone = normalizePhone(input);
    if (!phone) return fail('Vul een Nederlands mobiel nummer in, bijvoorbeeld 06 12345678.');
    const now = this.opts.now();
    const recent = (k: string) => (this.smsCodeTimes.get(k) ?? []).filter((t) => now - t < 3_600_000);
    const byMember = recent(member.token);
    const byPhone = recent(phone);
    if (byMember.length >= SMS_CODES_PER_HOUR || byPhone.length >= SMS_CODES_PER_HOUR) {
      return fail('Je hebt net al een paar codes gevraagd. Probeer het over een uur nog eens.');
    }
    this.smsCodeTimes.set(member.token, [...byMember, now]);
    this.smsCodeTimes.set(phone, [...byPhone, now]);
    const code = String(randomInt(10 ** SMS_CODE_LENGTH)).padStart(SMS_CODE_LENGTH, '0');
    this.smsCodes.set(member, { phone, code, expires: now + SMS_CODE_MS, tries: 0 });
    const text = `Je code voor Eiland: ${code}. Hij is 10 minuten geldig. Niet zelf aangevraagd? Dan kun je deze sms negeren.`;
    void this.sendSms(phone, smsText(text)).then((result) => {
      if (result === 'sent') return conn.send({ type: 'sms', status: 'codeSent', phone });
      if (this.smsCodes.get(member)?.code === code) this.smsCodes.delete(member);
      fail('De sms kon niet verstuurd worden. Klopt het nummer? Probeer het anders later nog eens.');
    });
  }

  /** Stap 2: de code uit de sms. Klopt hij, dan staat de sms aan voor deze kamer, met een bewijs voor je andere spellen. */
  private verifySmsCode(conn: Connection, code: string) {
    const session = this.sessions.get(conn);
    const member = session?.member;
    if (!session || !member) return this.error(conn, 'SPECTATOR', 'Alleen spelers kunnen sms-seintjes krijgen.');
    const fail = (message: string) => conn.send({ type: 'sms', status: 'error', message });
    const pending = this.smsCodes.get(member);
    if (!pending || this.opts.now() > pending.expires) {
      this.smsCodes.delete(member);
      return fail('Deze code is verlopen. Vraag een nieuwe aan.');
    }
    if (code !== pending.code) {
      if (++pending.tries >= SMS_CODE_TRIES) {
        this.smsCodes.delete(member);
        return fail('Te vaak een verkeerde code. Vraag een nieuwe aan.');
      }
      return fail('Die code klopt niet. Kijk nog eens in de sms.');
    }
    this.smsCodes.delete(member);
    member.sms = pending.phone;
    this.persist(session.room);
    conn.send({ type: 'sms', status: 'on', phone: pending.phone, proof: smsProof(this.opts.smsSecret, pending.phone) });
    this.opts.log(`kamer ${session.room.code}: sms-seintjes aan voor ${maskPhone(pending.phone)}`);
  }

  /** Sms aan voor deze kamer met een eerder bevestigd nummer (de browser stuurt dat naar al je spellen), of uit. */
  private setSms(conn: Connection, phone: string | null, proof?: string) {
    const session = this.sessions.get(conn);
    const member = session?.member;
    if (!session || !member) return this.error(conn, 'NOT_IN_ROOM', 'Alleen spelers kunnen seintjes krijgen.');
    if (phone === null) {
      if (member.sms) {
        member.sms = null;
        this.persist(session.room);
      }
      this.smsPlanned.delete(member);
      return;
    }
    if (!this.opts.sms) return;
    if (!proof || !checkSmsProof(this.opts.smsSecret, phone, proof)) return conn.send({ type: 'sms', status: 'invalid' });
    if (member.sms !== phone) {
      member.sms = phone;
      this.persist(session.room);
    }
    conn.send({ type: 'sms', status: 'on', phone });
  }

  /** Sms voor een situatie uit `waitingMessages`: gaat alleen als die situatie er dan nog is. */
  private planWaitingSms(room: Room, m: Member, key: string, body: string, looking: boolean) {
    this.planSms(room, m, key, body, looking, () => this.waitingMessages(room, this.opts.now())?.messages.get(m)?.key === key);
  }

  /**
   * Zet een sms klaar voor wie iets moet doen. Hij gaat pas na een tijdje (`smsDelayMs`, of langer als je
   * pushmeldingen hebt), zodat wie meteen komt kijken geen sms krijgt. Wie het in beeld heeft, ziet het zelf.
   */
  private planSms(room: Room, m: Member, key: string, body: string, looking: boolean, still: () => boolean) {
    if (!this.opts.sms || !m.sms || m.bot || m.smsSent === key) return;
    if (looking) {
      m.smsSent = key;
      this.smsPlanned.delete(m);
      return;
    }
    if (this.smsPlanned.get(m)?.key === key) return;
    const delay = m.push && this.opts.notify ? this.opts.smsDelayWithPushMs : this.opts.smsDelayMs;
    this.smsPlanned.set(m, { room, key, body, due: this.opts.now() + delay, still });
  }

  /** Na een herstart: de sms'jes die nog moesten komen opnieuw klaarzetten. */
  private replanSms(room: Room) {
    const now = this.opts.now();
    for (const [m, { key, body }] of this.waitingMessages(room, now)?.messages ?? []) {
      if (key !== 'einde' && !m.bot && !this.isAutopilot(room, m, now)) this.planWaitingSms(room, m, key, body, false);
    }
  }

  /** Vanuit `tick()`: wat klaarstaat en aan de beurt is, versturen (als het nog klopt en niet 's nachts). */
  private smsStep(now: number) {
    if (!this.opts.sms || this.smsPlanned.size === 0) return;
    for (const [m, planned] of this.smsPlanned) {
      const { room, key } = planned;
      if (this.rooms.get(room.code) !== room || !room.members.includes(m) || !m.sms || m.bot) {
        this.smsPlanned.delete(m);
        continue;
      }
      // Al even in beeld (niet alleen een verbinding op de achtergrond): je ziet het zelf.
      if (m.conn && m.visible !== false && now - (m.visibleSince ?? now) >= SMS_SEEN_MS) {
        m.smsSent = key;
        this.smsPlanned.delete(m);
        continue;
      }
      if (now < planned.due) continue;
      if (!planned.still()) {
        this.smsPlanned.delete(m);
        continue;
      }
      const morning = quietUntil(now, this.opts.smsQuietHours);
      if (morning !== null) {
        planned.due = morning;
        continue;
      }
      this.smsPlanned.delete(m);
      m.smsSent = key;
      this.persist(room);
      const link = this.opts.publicUrl ? `${this.opts.publicUrl}/?kamer=${room.code}` : null;
      void this.sendSms(m.sms, smsText(`${gameName(room.code, room.settings.name, room.host?.name)}: ${planned.body}`, link));
    }
  }

  /** Eén sms versturen, binnen de limieten (per dag voor alle kamers samen, en per nummer). */
  private async sendSms(phone: string, text: string): Promise<'sent' | 'failed'> {
    const send = this.opts.sms;
    if (!send) return 'failed';
    const now = this.opts.now();
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.smsDay) {
      this.smsDay = day;
      this.smsToday = 0;
      this.smsPerPhone.clear();
      for (const [k, times] of this.smsCodeTimes) if (times.every((t) => now - t >= 3_600_000)) this.smsCodeTimes.delete(k);
    }
    if (this.smsToday >= this.opts.smsPerDay) {
      if (this.smsLimitLogged !== day) {
        this.smsLimitLogged = day;
        this.opts.log(`sms: de limiet van ${this.opts.smsPerDay} per dag is bereikt (SMS_PER_DAY)`);
      }
      return 'failed';
    }
    const n = this.smsPerPhone.get(phone) ?? 0;
    if (n >= SMS_PER_PHONE_PER_DAY) return 'failed';
    this.smsToday++;
    this.smsPerPhone.set(phone, n + 1);
    return send(phone, text).catch(() => 'failed' as const);
  }

  // -------------------------------------------------------------------------
  // Hulpfuncties
  // -------------------------------------------------------------------------

  private attach(conn: Connection, room: Room, member: Member | null) {
    if (member) {
      member.conn = conn;
      member.lastSeen = this.opts.now();
      member.visible = true; // tot de browser zegt dat Eiland niet in beeld is
      member.visibleSince = member.lastSeen;
    }
    this.sessions.set(conn, { room, member });
    if (member) room.lastActivity = this.opts.now();

    conn.send({
      type: 'welcome',
      code: room.code,
      token: member?.token ?? null,
      protocol: PROTOCOL_VERSION,
      iceServers: this.opts.iceServers,
      pushKey: this.opts.notify ? this.opts.pushKey : null,
      botChat: this.opts.botChat !== null,
      sms: this.opts.sms !== null,
    });
    if (room.game) {
      const viewer = member ? member.id : null;
      conn.send({ type: 'events', events: eventsFor(room.events, viewer), replay: true });
      this.sendGame(conn, room, viewer);
    }
    conn.send({ type: 'chat', messages: room.chat, replay: true });
    this.broadcastRoom(room);
  }

  /** Haal een verbinding uit haar huidige kamer (bij wisselen van kamer). */
  private detach(conn: Connection) {
    if (this.sessions.has(conn)) this.leave(conn);
  }

  private addMember(room: Room, requested: string, pin?: string): Member {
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
      key: newKey(),
      conn: null,
      lastSeen: this.opts.now(),
      bot: false,
      away: false,
      timeouts: 0,
      ...(pin ? { pin: hashPin(pin) } : {}),
    };
    room.members.push(member);
    return member;
  }

  private removeLobbyMember(room: Room, member: Member) {
    const before = new Map(room.members.map((m) => [m, m.id]));
    room.members = room.members.filter((m) => m !== member);
    room.members.forEach((m, i) => (m.id = i));
    room.remapBanners(new Map(room.members.map((m) => [before.get(m)!, m.id])));
    if (room.hostToken === member.token) room.hostToken = room.members.find((m) => !m.bot)?.token ?? '';
    if (member.conn) this.sessions.delete(member.conn);
  }

  private deleteRoom(room: Room) {
    this.rooms.delete(room.code);
    this.opts.store.remove(room.code);
    const prev = room.prev ? this.rooms.get(room.prev) : undefined;
    if (prev?.next === room.code) this.broadcastRoom(prev);
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  /**
   * De spellen die nu bezig zijn, voor het startscherm (iedereen mag meekijken), de laatst actieve eerst.
   * Alleen wat elke toeschouwer ook ziet: namen, zichtbare punten, wie er aan zet is.
   */
  /**
   * Uitslag voor de ranglijst bewaren. Niet bij een trainingspotje (daar helpt de ultra-bot mee). Wie
   * uitstapte, telt als zichzelf (laatste), niet als de bot die verder speelde.
   */
  private recordResult(room: Room) {
    const game = room.game;
    if (!game || game.phase !== 'gameOver' || room.settings.training) return;
    const result: GameResult = {
      code: room.code,
      at: room.lastActivity,
      players: [...room.members]
        .sort((a, b) => a.id - b.id)
        .map((m) => ({
          name: m.name,
          ...(m.bot && !m.quit ? { bot: room.settings.botLevel } : {}),
          points: totalPoints(game, m.id),
          won: game.winner === m.id,
          ...(m.quit ? { quit: true } : {}),
          ...(!m.bot && m.botTurns ? { botTurns: m.botTurns } : {}),
        })),
    };
    this.opts.store.saveResult(result);
    this.rankingCache = null;
  }

  private rankingCache: { at: number; value: Promise<RankingResult> } | null = null;

  /**
   * De ranglijst uit alle bewaarde uitslagen. Een minuut lang dezelfde (het startscherm vraagt hem vaak op);
   * een nieuwe uitslag maakt hem meteen ongeldig.
   */
  ranking(): Promise<RankingResult> {
    const now = this.opts.now();
    if (!this.rankingCache || now - this.rankingCache.at > RANKING_CACHE_MS) {
      const store = this.opts.store;
      const value = store
        .flush()
        .then(() => store.results())
        .then(buildRanking);
      const entry = { at: now, value };
      this.rankingCache = entry;
      // Mislukt (database even weg): de volgende vraag probeert het opnieuw.
      value.catch(() => {
        if (this.rankingCache === entry) this.rankingCache = null;
      });
    }
    return this.rankingCache.value;
  }

  liveGames(): LiveGame[] {
    const games: LiveGame[] = [];
    for (const room of this.rooms.values()) {
      const game = room.status === 'playing' ? room.game : null;
      if (!game || game.phase === 'gameOver') continue;
      const players = [...room.members]
        .sort((a, b) => a.id - b.id)
        .map((m) => ({ name: m.name, bot: m.bot, points: publicPoints(game, m.id) }));
      games.push({
        code: room.code,
        ...(room.settings.name ? { title: room.settings.name } : {}),
        ...(room.host ? { host: room.host.name } : {}),
        players,
        current: game.currentPlayer,
        turn: game.turn,
        async: isAsyncGame(room.settings),
        watchers: room.spectators.size,
        at: room.lastActivity,
      });
    }
    return games.sort((a, b) => b.at - a.at).slice(0, MAX_LIVE_GAMES);
  }

  /** Naam van een speler (geen bot) in een lopend spel, voor het linkvoorbeeld van een seintje; anders `null`. */
  playerName(code: string, id: PlayerId): string | null {
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing') return null;
    const member = room.member(id);
    return member && !member.bot ? member.name : null;
  }

  /** Openbare samenvatting voor de uitnodiging (welkomstscherm en linkvoorbeeld), of `null`. */
  preview(code: string): RoomPreview | null {
    const room = this.rooms.get(code);
    if (!room) return null;
    const host = room.host ?? room.members.find((m) => !m.bot);
    return {
      code: room.code,
      status: room.status,
      host: host?.name ?? 'De host',
      players: room.members.map((m) => ({ name: m.name, bot: m.bot, pin: !m.bot && Boolean(m.pin) })),
      settings: { ...room.settings },
    };
  }

  private roomInfo(room: Room, you: PlayerId | null): RoomInfo {
    const now = this.opts.now();
    const next = this.nextGame(room);
    const nextRoom = next && room.next ? this.rooms.get(room.next) : undefined;
    return {
      code: room.code,
      status: room.status,
      players: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        connected: m.bot || m.conn !== null,
        isHost: m.token === room.hostToken,
        bot: m.bot,
        autopilot: !m.bot && this.isAutopilot(room, m, now),
        ...(!m.bot && m.away && m.selfBot ? { selfBot: true } : {}),
        ...(!m.bot && m.botTurns ? { botTurns: m.botTurns } : {}),
        rematch: Boolean(m.next && nextRoom?.members.some((x) => x.token === m.next)),
        key: m.key,
        call: m.call && m.conn ? { ...m.call } : null,
        pin: !m.bot && Boolean(m.pin),
      })),
      spectators: room.spectators.size,
      you,
      settings: room.settings,
      banners: room.banners.filter((b) => b.until > now),
      ...(you !== null && room.member(you)?.tradeBot ? { tradeBot: true } : {}),
      ...(next ? { next } : {}),
    };
  }

  private timer(room: Room): TurnTimer | null {
    const { clock, game } = room;
    if (!clock || !game || room.paused) return null;
    // Bij een ruilvoorstel wacht de klok op de anderen, niet op de aanbieder.
    const waiting = clock.kind === 'trade' ? waitingFor(game).filter((p) => p !== game.currentPlayer) : waitingFor(game);
    return {
      deadline: clock.deadline,
      serverTime: this.opts.now(),
      waitingFor: waiting,
      kind: clock.kind,
      span: clock.span,
      paused: clock.kind === 'discard' || clock.kind === 'trade' ? { player: game.currentPlayer, left: clock.left } : null,
    };
  }

  private forEach(room: Room, fn: (conn: Connection, viewer: PlayerId | null) => void) {
    for (const m of room.members) if (m.conn) fn(m.conn, m.id);
    for (const conn of room.spectators.keys()) fn(conn, null);
  }

  private broadcastRoom(room: Room) {
    this.forEach(room, (conn, viewer) => conn.send({ type: 'room', room: this.roomInfo(room, viewer) }));
    // Wie in het afgelopen spel kijkt, ziet wie er al in de wachtkamer van het volgende potje zit.
    const prev = room.prev ? this.rooms.get(room.prev) : undefined;
    if (prev?.next === room.code) this.broadcastRoom(prev);
  }

  private broadcastGame(room: Room) {
    if (room.game) this.forEach(room, (conn, viewer) => this.sendGame(conn, room, viewer));
  }

  private broadcastEvents(room: Room, events: GameEvent[]) {
    this.forEach(room, (conn, viewer) => conn.send({ type: 'events', events: eventsFor(events, viewer) }));
  }

  private sendGame(conn: Connection, room: Room, viewer: PlayerId | null) {
    const game = room.game!;
    conn.send({
      type: 'game',
      view: viewFor(game, viewer),
      legal: viewer === null ? [] : legalActions(game, viewer),
      timer: this.timer(room),
      ...(room.settings.training && viewer !== null ? { advice: this.advice(room, viewer) } : {}),
    });
  }

  /**
   * Trainingsmodus: wat de ultra-bot nu zou doen. Die rekent alleen met wat de speler zelf ook ziet
   * (eigen hand, open bord, aantallen kaarten), dus er lekt niets van de anderen uit.
   */
  private advice(room: Room, viewer: PlayerId) {
    const game = room.game!;
    if (game.phase === 'gameOver' || room.members.find((m) => m.id === viewer)?.bot) return null;
    const names = game.players.map((pl) => room.members.find((m) => m.id === pl.id)?.name ?? `speler ${pl.id + 1}`);
    return adviseAction(game, viewer, names);
  }

  private persist(room: Room, appended?: Appended) {
    const stored: StoredRoom = {
      code: room.code,
      status: room.status,
      hostToken: room.hostToken,
      settings: room.settings,
      members: room.members.map(({ token, name, id, bot, away, selfBot, tradeBot, push, notified, replied, sms, smsSent, pin, pinFails, pinLastFail, next, quit, botTurns, botTurn }) => ({
        token,
        name,
        id,
        bot,
        away,
        ...(away && selfBot ? { selfBot } : {}),
        ...(tradeBot ? { tradeBot } : {}),
        ...(push ? { push } : {}),
        ...(notified ? { notified } : {}),
        ...(replied ? { replied } : {}),
        ...(sms ? { sms } : {}),
        ...(smsSent ? { smsSent } : {}),
        ...(pin ? { pin } : {}),
        ...(pinFails ? { pinFails, ...(pinLastFail ? { pinLastFail } : {}) } : {}),
        ...(next ? { next } : {}),
        ...(quit ? { quit } : {}),
        ...(botTurns ? { botTurns, ...(botTurn ? { botTurn } : {}) } : {}),
      })),
      chat: room.chat,
      ...(room.next ? { next: room.next } : {}),
      ...(room.banners.length > 0 ? { banners: room.banners } : {}),
      game: room.game,
      initialGame: room.initialGame,
      createdAt: room.createdAt,
      updatedAt: this.opts.now(),
      lastActivity: room.lastActivity,
      deadline: room.deadline,
      clock: room.clock,
    };
    this.opts.store.save(stored, appended);
  }

  private error(conn: Connection, code: ServerErrorCode, message: string) {
    conn.send({ type: 'error', code, message });
  }
}

/** "24 uur", "3 uur", "45 minuten" (afgerond naar boven). */
export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return minutes === 1 ? 'nog 1 minuut' : `nog ${minutes} minuten`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? 'nog 1 uur' : `nog ${hours} uur`;
}

/** Hoeveel spelers er in de kamer passen: het gekozen aantal, anders het maximum. */
function capacity(room: Room): number {
  return room.settings.playerCount ?? MAX_PLAYERS;
}

function newKey(): string {
  return randomBytes(8).toString('hex');
}

/** De beurtfase van de oude klok per stap; alleen nog om opgeslagen spellen te herkennen. */
function legacySegmentKey(game: GameState): string {
  return `${game.turn}|${game.phase}|${game.currentPlayer}|${game.buildQueue?.[0] ?? ''}`;
}

/**
 * De klok na een herstart. Op je gemak blijft de bewaarde deadline gelden (een herstart
 * geeft geen extra tijd), ook voor spellen van vóór de klok per beurt. Samen online
 * begint de beurt opnieuw: het spel staat dan toch stil tot iemand terugkomt.
 */
/**
 * Instellingen uit de opslag: ontbrekende (nieuwere) instellingen krijgen de standaardwaarde, en
 * instellingen die niet meer bestaan (zoals de vroegere vriendelijke rover) vallen weg.
 */
export function restoredSettings(stored: Partial<RoomSettings>): RoomSettings {
  const known = Object.entries(stored).filter(([key, value]) => key in DEFAULT_SETTINGS && value !== undefined);
  const name = cleanRoomName(stored.name);
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(known), ...(name ? { name } : {}) };
}

/** Kop van een pushmelding: "Eiland · Familie" of "Eiland · kamer ABCDE". */
function pushTitle(room: Room): string {
  return `Eiland · ${room.name}`;
}

function restoredClock(room: Room, stored: StoredRoom, now: number): TurnClock | null {
  const game = room.game!;
  const fresh = advanceClock(null, game, room.settings.turnSeconds, now);
  if (!fresh || !isAsyncGame(room.settings)) return fresh;
  if (stored.clock && stored.clock.turnKey === fresh.turnKey) return advanceClock(stored.clock, game, room.settings.turnSeconds, now);
  if (!stored.clock && typeof stored.deadline === 'number' && stored.segment === legacySegmentKey(game)) {
    return { ...fresh, deadline: stored.deadline };
  }
  return fresh;
}
