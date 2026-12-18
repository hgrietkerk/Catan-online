/**
 * Protocol tussen browser en server. Alle berichten zijn JSON over één
 * WebSocket-verbinding op `/ws`.
 *
 * Verloop:
 *   client → `create` of `join`  → server → `welcome` (met sessietoken) + `room`
 *   client → `resume` (na herladen of verbindingsverlies) → idem + `game` + `events` (replay)
 *   andere browser: `POST /api/kamer/CODE/plek` met naam en pincode → token → `resume`
 *   host   → `start` → iedereen ontvangt `room` + `game`
 *   speler → `action` → iedereen ontvangt `events` + `game`, of de speler krijgt `rejected`
 */
import type { Action, Advice, GameEvent, PlayerId, PlayerReview, PlayerView, RuleError } from '@catan-online/engine';

export { filterProfanity } from './profanity.js';
export * from './labels.js';

export const PROTOCOL_VERSION = 1;
export const WS_PATH = '/ws';

export const MIN_PLAYERS = 2;
/** Vanaf 5 spelers: groter bord en een bouwronde na elke beurt. */
export const MAX_PLAYERS = 6;
export const MAX_NAME_LENGTH = 16;
/** Eigen naam van een spel (kamer), naast de code: kort, zodat hij overal in een knop past. */
export const MAX_ROOM_NAME_LENGTH = 8;
export const MAX_CHAT_LENGTH = 300;
/** Een spandoek achter het vliegtuigje: kort, anders past het niet in de lucht. */
export const MAX_BANNER_LENGTH = 40;
/** Hoe lang een spandoek rondvliegt (uren); ook voor wie op je gemak speelt en maar af en toe kijkt. */
export const BANNER_HOURS = [1, 2, 4, 8] as const;
export type BannerHours = (typeof BANNER_HOURS)[number];
export const DEFAULT_BANNER_HOURS: BannerHours = 2;
/**
 * Na een dorp of stad (niet in de opbouwronde) speelt bij iedereen een bouwfilmpje: inzoomen, het huis
 * bouwt zich op, uitzoomen. Bots wachten zo lang met hun volgende zet, zodat het filmpje niet wordt afgebroken.
 */
export const BUILD_FILM_MS = 3500;
/** Ruim genoeg voor een WebRTC-beschrijving (SDP) met audio en video. */
export const MAX_MESSAGE_BYTES = 32 * 1024;
export const MAX_SDP_LENGTH = 24_000;
export const MAX_CANDIDATES_PER_MESSAGE = 30;

/** Kamercodes zonder verwarrende tekens (geen 0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

/**
 * Pincode (4 cijfers) waarmee je je plek terugkrijgt in een andere browser of op een ander apparaat:
 * open de kamerlink, kies je naam en vul je pincode in. Na `PIN_FREE_TRIES` foute pogingen moet je
 * voor elke volgende poging `PIN_RETRY_MS` wachten (tot het een keer lukt).
 */
export const PIN_LENGTH = 4;
export const PIN_FREE_TRIES = 10;
export const PIN_RETRY_MS = 5 * 60_000;

/** Een geldige pincode (precies 4 cijfers), of `null`. */
export function cleanPin(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9]{4}$/.test(value) ? value : null;
}

/** Pad om met naam en pincode je plek terug te nemen (`POST`, body `{ name, pin }`). */
export function claimPath(code: string): string {
  return `/api/kamer/${encodeURIComponent(code)}/plek`;
}

/**
 * Antwoord op het terugnemen van je plek. `token` bij succes; anders `error` met `reason`:
 * `wrong` (nog `left` vrije pogingen; bij 0 moet je `retryIn` ms wachten), `locked` (wacht `retryIn` ms),
 * `no-pin` (deze speler heeft geen pincode) of `unknown` (geen speler met die naam).
 */
export type ClaimResult =
  | { token: string }
  | { error: string; reason: 'wrong' | 'locked' | 'no-pin' | 'unknown' | 'not-found' | 'invalid'; left?: number; retryIn?: number };

/**
 * Pad om al je lopende spellen op te halen (`POST`). Twee manieren:
 * - body `{ name, pin }`: voor een nieuw apparaat, een andere browser of het icoon op je beginscherm
 *   (dat heeft eigen opslag). Een foute poging telt mee voor elke plek met die naam, net als bij het
 *   terugnemen van één plek. Alleen spellen die nog lopen (wachtkamer of bezig).
 * - body `{ seats: [{ code, token }] }`: hoe het ervoor staat in de kamers die deze browser al kent
 *   (Verder spelen en de kamerknoppen in de kopbalk). Het token is de sleutel; plekken die niet (meer)
 *   bestaan, vallen weg. Afgelopen spellen komen mee (`finished`, met de winnaar).
 */
export const MY_GAMES_PATH = '/api/mijn-spellen';

/** Een bewaarde plek: kamercode en token. */
export interface SeatKey {
  code: string;
  token: string;
}

/** Zoveel plekken tegelijk opvragen (`MY_GAMES_PATH` met `seats`). */
export const MAX_SEAT_LOOKUP = 12;

/**
 * Antwoord op `MY_GAMES_PATH` met `seats`: je spellen (wachtkamer, bezig of afgelopen), en in `gone` de
 * codes van plekken die niet meer bestaan (kamer opgeheven of opgeruimd, of je plek is weg). Naar een
 * afgelopen spel kun je terug voor de uitslag, de terugblik en het gesprek.
 */
export interface SeatLookupResult {
  games: MyGame[];
  gone: string[];
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** Een geldige lijst plekken (hooguit `MAX_SEAT_LOOKUP`), of `null`. */
export function cleanSeatKeys(value: unknown): SeatKey[] | null {
  if (!Array.isArray(value) || value.length > MAX_SEAT_LOOKUP) return null;
  const seats: SeatKey[] = [];
  for (const item of value) {
    const code = typeof item === 'object' && item !== null ? cleanRoomCode((item as SeatKey).code) : null;
    const token = typeof item === 'object' && item !== null ? (item as SeatKey).token : null;
    if (!code || typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null;
    seats.push({ code, token });
  }
  return seats;
}

/** Een spel waarin je meespeelt (antwoord op `MY_GAMES_PATH`). */
export interface MyGame {
  code: string;
  /** Daarmee hervat je je plek (`resume`). */
  token: string;
  /** `finished`: afgelopen; de uitslag blijft staan zolang de kamer bestaat (zie `winner`). */
  status: RoomStatus;
  /** Je naam in deze kamer. */
  name: string;
  /** De anderen aan tafel, in volgorde. */
  others: string[];
  /** Er wordt op jou gewacht (jouw beurt, afleggen, een ruilvoorstel). */
  yourTurn: boolean;
  /** Beurtnummer (0 = opbouwronde); `null` in de wachtkamer. */
  turn: number | null;
  /** Afgelopen spel: wie er won (naam). */
  winner?: string;
  /** Laatst iets gebeurd (ms sinds 1970). */
  at: number;
  /** Eigen naam van het spel (als de host er een koos). */
  title?: string;
  /** Naam van de host: zonder eigen naam heet het spel "Spel van <host>". */
  host?: string;
}

/**
 * Antwoord op `MY_GAMES_PATH`. `games` (de laatst actieve eerst), met `locked` als er nog spellen
 * met die naam zijn die even op slot zitten door te veel foute pogingen. Anders `error` met `reason`:
 * `wrong` (geen spel met die naam en pincode; zegt niet of de naam bestaat), `locked` (wacht
 * `retryIn` ms) of `invalid`.
 */
export type MyGamesResult =
  | { games: MyGame[]; locked?: number }
  | { error: string; reason: 'wrong' | 'locked' | 'invalid'; retryIn?: number };

/**
 * Alle spellen die nu bezig zijn, voor het startscherm (`GET`, antwoord `{ games: LiveGame[] }`). Staat er een
 * wachtwoord op de server (`LIVE_GAMES_KEY`), dan alleen met `Authorization: Bearer <wachtwoord>`; anders
 * `{ error, reason }` met een `LiveGamesProblem` (401 `needed` of `wrong`, 429 `locked`, 404 `off`).
 */
export const LIVE_GAMES_PATH = '/api/spellen';

/**
 * Waarom *Nu bezig* niets geeft: er is een wachtwoord nodig (`needed`), het klopt niet (`wrong`), te veel foute
 * pogingen (`locked`), of het wachtwoord op de server is te kort en *Nu bezig* staat voor iedereen uit (`off`).
 */
export type LiveGamesProblem = 'needed' | 'wrong' | 'locked' | 'off';

/** Zoveel lopende spellen laat het startscherm hooguit zien (de laatst actieve eerst). */
export const MAX_LIVE_GAMES = 20;

/** Een spel dat nu bezig is: wat iedereen op het startscherm ziet (alleen open informatie). */
export interface LiveGame {
  code: string;
  /** Eigen naam van het spel (als de host er een koos). */
  title?: string;
  /** Naam van de host: zonder eigen naam heet het spel "Spel van <host>". */
  host?: string;
  /** In beurtvolgorde (index = speler-id), met de punten die iedereen kan zien. */
  players: { name: string; bot: boolean; points: number }[];
  /** Wie er nu aan zet is (speler-id). */
  current: number;
  /** Beurtnummer (0 = opbouwronde). */
  turn: number;
  /** Op je gemak (over dagen verspreid) of samen online. */
  async: boolean;
  /** Hoeveel mensen er nu meekijken. */
  watchers: number;
  /** Laatst iets gebeurd (ms sinds 1970). */
  at: number;
}

// ---------------------------------------------------------------------------
// Ranglijst
// ---------------------------------------------------------------------------

/**
 * De ranglijst voor het startscherm (`GET`, antwoord `RankingResult`). Hetzelfde wachtwoord als *Nu bezig*
 * (`LIVE_GAMES_KEY`), met dezelfde antwoorden als het ontbreekt of niet klopt (`LiveGamesProblem`).
 */
export const RANKING_PATH = '/api/ranglijst';

/** Iedereen begint met deze score; wie gemiddeld speelt, blijft er ongeveer op. */
export const RANKING_START = 1000;

/**
 * Zoveel van je eigen beurten mag de bot voor je spelen (je bent even druk; zo loopt het spel door). Speelt hij er
 * meer, dan eindig je in dat potje op de ranglijst als laatste. De ruilbot (alleen ruilvoorstellen) telt niet mee.
 */
export const RANKING_MAX_BOT_TURNS = 2;

/** Onder dit aantal potjes is een score nog voorlopig (hij kan dan nog flink bewegen). */
export const RANKING_PROVISIONAL_GAMES = 3;

/** Eén regel van de ranglijst: een speler, herkend aan zijn naam. Bots staan er niet op. */
export interface RankingEntry {
  /** De naam zoals de speler hem het laatst schreef. */
  name: string;
  /** Score (Elo): hoger is beter, `RANKING_START` is gemiddeld. Hangt niet af van hoeveel je speelt. */
  rating: number;
  /** Meegetelde potjes (met minstens één andere speler) en hoeveel daarvan gewonnen. */
  games: number;
  wins: number;
  /** Laatst gespeeld (ms sinds 1970). */
  at: number;
}

export interface RankingResult {
  /** Hoogste score eerst. */
  players: RankingEntry[];
  /** Aantal meegetelde potjes. */
  games: number;
}

// ---------------------------------------------------------------------------
// Beheer (alleen met de beheersleutel uit `ADMIN_KEY` op de server)
// ---------------------------------------------------------------------------

/**
 * Alle kamers (`GET`), en een kamer hard stoppen (`DELETE <pad>/<code>`). De sleutel gaat mee als
 * `Authorization: Bearer <sleutel>`. Staat beheer uit op de server, dan is het antwoord 404.
 */
export const ADMIN_ROOMS_PATH = '/api/beheer/kamers';

/** Zo lang moet de beheersleutel minstens zijn; korter en beheer blijft uit. Geldt ook voor het wachtwoord van *Nu bezig*. */
export const ADMIN_KEY_MIN_LENGTH = 8;

/** Een kamer zoals de beheerder hem ziet: wat er speelt en wie er zijn, zonder tokens of pincodes. */
export interface AdminRoom {
  code: string;
  /** Eigen naam van het spel (als de host er een koos). */
  title?: string;
  /** Naam van de host. */
  host?: string;
  status: RoomStatus;
  /** Op volgorde van de plekken. `online`: nu verbonden; `pin`: heeft een pincode (geen bot). */
  players: { name: string; bot: boolean; online: boolean; pin: boolean }[];
  /** Hoeveel mensen er nu meekijken. */
  watchers: number;
  /** Beurtnummer (0 = opbouwronde), of `null` in de wachtkamer. */
  turn: number | null;
  /** Op je gemak (over dagen verspreid) of samen online. */
  async: boolean;
  /** Aangemaakt en laatst iets gebeurd (ms sinds 1970). */
  created: number;
  at: number;
}

// ---------------------------------------------------------------------------
// Client → server
// ---------------------------------------------------------------------------

/** Beurttijd in seconden: van 1 minuut tot 24 uur (`null` = geen limiet). */
export const MIN_TURN_SECONDS = 60;
export const MAX_TURN_SECONDS = 24 * 3600;

/**
 * Stappen voor de schuif in de lobby. Daartussen mag ook: elke beurttijd van
 * 1 minuut tot 24 uur in hele halve minuten (zie `isValidTurnSeconds`).
 */
export const TURN_SECONDS_STEPS: readonly number[] = [
  60, 90, 120, 180, 240, 300, 420, 600, 900, 1200, 1800, 2700,
  3600, 5400, 2 * 3600, 3 * 3600, 4 * 3600, 6 * 3600, 8 * 3600, 12 * 3600, 16 * 3600, 20 * 3600, 24 * 3600,
];

/** Vanaf deze beurttijd (10 minuten) speel je "op je gemak" (offline). */
export const ASYNC_TURN_SECONDS = 600;

/** Bedenktijd per bouwer in de bouwronde (5–6 spelers), als er een beurttijd is. */
export const BUILD_ROUND_SECONDS = 30;

/** Geldige beurttijd: `null` of 1 minuut tot 24 uur, in hele halve minuten. */
export function isValidTurnSeconds(v: unknown): v is number | null {
  return v === null || (Number.isInteger(v) && (v as number) >= MIN_TURN_SECONDS && (v as number) <= MAX_TURN_SECONDS && (v as number) % 30 === 0);
}

/**
 * Op je gemak spelen: iedereen doet zijn zet wanneer het uitkomt (hooguit de
 * beurttijd). Het spel loopt door als niemand online is, wie de app sluit wordt
 * niet door een bot vervangen, en wie aan zet is krijgt een seintje.
 * Zonder tijdslimiet (`null`) ook: "geen limiet" betekent dat het spel echt wacht.
 */
export function isAsyncGame(settings: Pick<RoomSettings, 'turnSeconds'>): boolean {
  return settings.turnSeconds === null || settings.turnSeconds >= ASYNC_TURN_SECONDS;
}

export const VICTORY_POINT_OPTIONS: readonly number[] = [8, 10, 12, 15];
export const DISCARD_LIMIT_OPTIONS: readonly number[] = [7, 9];
export type BotLevelSetting = 'easy' | 'normal' | 'hard' | 'ultra';
export const BOT_LEVEL_OPTIONS: readonly BotLevelSetting[] = ['easy', 'normal', 'hard', 'ultra'];
/** Tempo van de bots (en de invaller voor een afwezige speler). */
export type BotSpeedSetting = 'fast' | 'normal' | 'slow';
export const BOT_SPEED_OPTIONS: readonly BotSpeedSetting[] = ['fast', 'normal', 'slow'];

/** Instellingen van een kamer (gekozen door de host in de lobby). */
export interface RoomSettings {
  turnSeconds: number | null;
  /**
   * Met hoeveel spelers (bots tellen mee) er gespeeld wordt: meer spelers kunnen
   * er dan niet bij. `null` = open (2 tot 6). Starten doet altijd de host, ook als
   * het aantal compleet is (met seintjes aan en Eiland dicht krijgt de host dan een seintje).
   */
  playerCount: number | null;
  /** Huisregels */
  victoryPoints: number;
  discardLimit: number;
  /** Speelsterkte van de bots in deze kamer. */
  botLevel: BotLevelSetting;
  /** Hoe snel de bots spelen. */
  botSpeed: BotSpeedSetting;
  /** Scheldwoorden in de chat vervangen door sterretjes. */
  chatFilter: boolean;
  /** Trainingsmodus: de ultra-bot kijkt mee en geeft elke speler advies bij zijn of haar zet. */
  training: boolean;
  /**
   * Eigen naam van het spel (hooguit `MAX_ROOM_NAME_LENGTH` tekens), gekozen door de host. Staat waar
   * anders "Kamer ABCDE" staat; de link blijft de code. Ontbreekt = geen naam (in een wijziging: `''`).
   */
  name?: string;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  turnSeconds: 120,
  playerCount: null,
  victoryPoints: 10,
  discardLimit: 7,
  botLevel: 'normal',
  botSpeed: 'normal',
  chatFilter: true,
  training: false,
};

/** Emoji-reacties die spelers elkaar kunnen sturen (vaste lijst: geen willekeurige tekst). */
export const REACTIONS = ['👍', '😂', '😮', '😡', '😭', '👏', '🤝', '🙏'] as const;
export type Reaction = (typeof REACTIONS)[number];

/** Controleert een (gedeeltelijke) wijziging van de instellingen; `null` bij ongeldige waarden. */
export function cleanSettings(value: unknown): Partial<RoomSettings> | null {
  if (!isObject(value)) return null;
  const result: Partial<RoomSettings> = {};
  for (const [key, v] of Object.entries(value)) {
    switch (key) {
      case 'turnSeconds':
        if (!isValidTurnSeconds(v)) return null;
        result.turnSeconds = v;
        break;
      case 'playerCount':
        if (v !== null && !(Number.isInteger(v) && (v as number) >= MIN_PLAYERS && (v as number) <= MAX_PLAYERS)) return null;
        result.playerCount = v as number | null;
        break;
      case 'victoryPoints':
        if (!VICTORY_POINT_OPTIONS.includes(v as number)) return null;
        result.victoryPoints = v as number;
        break;
      case 'discardLimit':
        if (!DISCARD_LIMIT_OPTIONS.includes(v as number)) return null;
        result.discardLimit = v as number;
        break;
      case 'botSpeed':
        if (!BOT_SPEED_OPTIONS.includes(v as BotSpeedSetting)) return null;
        result.botSpeed = v as BotSpeedSetting;
        break;
      case 'chatFilter':
        if (typeof v !== 'boolean') return null;
        result.chatFilter = v;
        break;
      case 'training':
        if (typeof v !== 'boolean') return null;
        result.training = v;
        break;
      case 'name': {
        // Leeg of null: de naam weghalen.
        const name = v === null ? '' : cleanRoomName(v);
        if (name === null) return null;
        result.name = name;
        break;
      }
      case 'botLevel':
        if (!BOT_LEVEL_OPTIONS.includes(v as BotLevelSetting)) return null;
        result.botLevel = v as BotLevelSetting;
        break;
      default:
        return null;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * "Bot voor mij": `off` (zelf spelen), `trade` (de bot beantwoordt alleen ruilvoorstellen: ja als het je
 * een dorp of stad oplevert, anders na een minuut nee) of `all` (de bot speelt alles, zoals `away`).
 */
export type BotMode = 'off' | 'trade' | 'all';
export const BOT_MODES: readonly BotMode[] = ['off', 'trade', 'all'];

export type ClientMessage =
  /** `pin`: om later op een ander apparaat terug te komen (zie `PIN_LENGTH`). */
  | { type: 'create'; name: string; pin?: string }
  | { type: 'join'; code: string; name: string; pin?: string }
  | { type: 'resume'; code: string; token: string }
  /** Meekijken in een spel dat al loopt (vanaf het startscherm); nooit meedoen. `name` staat bij je chatberichten. */
  | { type: 'watch'; code: string; name?: string }
  | { type: 'leave' }
  /** Het spel voor iedereen stoppen en de kamer opheffen (alleen de host). */
  | { type: 'end' }
  /** Uit dit spel stappen (niet de host): een bot neemt je plek voorgoed over, terugkomen kan niet meer. */
  | { type: 'quit' }
  | { type: 'start' }
  | { type: 'action'; seq: number; action: Action }
  | { type: 'chat'; text: string }
  /** Host, in de lobby: instellingen wijzigen (alleen de meegegeven velden). */
  | { type: 'settings'; settings: Partial<RoomSettings> }
  /** Host, in de lobby: een bot toevoegen of een speler/bot verwijderen. */
  | { type: 'addBot' }
  | { type: 'removePlayer'; player: PlayerId }
  /** "Ik speel zelf weer": de automatische piloot uitzetten. */
  | { type: 'back' }
  /** Even niet meedoen: de bot speelt meteen voor je, tot je zelf weer speelt (`back` of een eigen zet). */
  | { type: 'away' }
  /** "Bot voor mij" in het menu: uit, alleen ruilvoorstellen beantwoorden, of alles (zoals `away`). */
  | { type: 'botMode'; mode: BotMode }
  /** Een emoji-reactie naar de hele kamer. */
  | { type: 'react'; emoji: Reaction }
  /** Een speler die lang nadenkt een seintje geven. */
  | { type: 'poke'; player: PlayerId }
  /**
   * Na afloop: "nog een potje". Je gaat naar de wachtkamer van het volgende potje (zie `RoomInfo.next`): de eerste
   * maakt hem, met dezelfde instellingen en bots; wie daarna komt, schuift aan. Het afgelopen spel blijft staan met
   * de uitslag en het gesprek, zodat iedereen zelf kiest (ook wie er nu niet is). Niet meedoen = niets sturen.
   */
  | { type: 'rematch' }
  /** Spraak/video: meedoen of ophangen, en of je microfoon en camera aan staan. */
  | { type: 'call'; joined: boolean; mic: boolean; cam: boolean }
  /** WebRTC-signalering naar één andere speler (via de server doorgegeven). `to` = de `key` van die speler. */
  | { type: 'signal'; to: string; data: SignalData }
  /** Pushmeldingen voor deze kamer aan (met het abonnement van de browser) of uit (`null`). */
  | { type: 'push'; subscription: PushSubscriptionData | null }
  /** Sms-seintjes: stuur een code naar dit mobiele nummer (om te bevestigen dat het van jou is). */
  | { type: 'smsCode'; phone: string }
  /** Sms-seintjes: de code uit de sms. Klopt hij, dan staat de sms aan voor deze kamer (antwoord: `sms` met `proof`). */
  | { type: 'smsVerify'; code: string }
  /**
   * Sms-seintjes voor deze kamer aan met een eerder bevestigd nummer (`proof` uit het antwoord op `smsVerify`),
   * of uit (`phone: null`). De browser stuurt dit naar elk spel waar je in zit.
   */
  | { type: 'sms'; phone: string; proof: string }
  | { type: 'sms'; phone: null }
  /**
   * Of Eiland in beeld is (tab op de voorgrond, telefoon niet op slot). Verbonden maar niet in beeld
   * telt voor seintjes als weg: dan krijg je toch een melding als je iets moet doen.
   */
  | { type: 'presence'; visible: boolean }
  /** Je eigen pincode instellen of wijzigen. */
  | { type: 'setPin'; pin: string }
  /** Host: een nieuwe pincode maken voor een speler die de zijne kwijt is (alleen de host krijgt hem te zien). */
  | { type: 'resetPin'; player: PlayerId }
  /** Na afloop: de terugblik van de ultra-bot op jouw spel (pech of eigen keuzes?). */
  | { type: 'review' }
  /** Een spandoek laten vliegen met een bericht aan de anderen (vervangt je vorige spandoek). */
  | { type: 'banner'; text: string; hours: BannerHours }
  /** Je eigen spandoek weghalen. */
  | { type: 'bannerDown' };

// ---------------------------------------------------------------------------
// Pushmeldingen (Web Push)
// ---------------------------------------------------------------------------

/** Zoals `PushSubscription.toJSON()` van de browser. */
export interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Inhoud van een pushmelding (de service worker toont hem). */
export interface PushPayload {
  title: string;
  body: string;
  /** Pagina die opent bij een klik (bijv. `/?kamer=ABCDE`). */
  url: string;
  /** Meldingen met dezelfde tag vervangen elkaar (één per kamer). */
  tag: string;
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** Controleert een pushabonnement: een https-adres en de twee sleutels. */
export function cleanPushSubscription(v: unknown): PushSubscriptionData | null {
  if (!isObject(v) || !isShortString(v.endpoint, 1000) || !isObject(v.keys)) return null;
  let url: URL;
  try {
    url = new URL(v.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const { p256dh, auth } = v.keys;
  if (!isShortString(p256dh, 200) || !isShortString(auth, 100) || !BASE64URL.test(p256dh) || !BASE64URL.test(auth)) return null;
  return { endpoint: v.endpoint, keys: { p256dh, auth } };
}

// ---------------------------------------------------------------------------
// Sms-seintjes
// ---------------------------------------------------------------------------

/** Lengte van de code in de bevestigings-sms. */
export const SMS_CODE_LENGTH = 6;

/**
 * Een Nederlands mobiel nummer in de vorm `+316xxxxxxxx`, of `null`. Spaties, streepjes, punten en
 * haakjes mogen; `06…`, `+316…`, `00316…` en `+31 (0)6…` worden allemaal herkend.
 */
export function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 32) return null;
  let digits = value.trim().replace(/[\s().-]/g, '');
  if (digits.startsWith('+')) digits = `00${digits.slice(1)}`;
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith('00310')) digits = `0031${digits.slice(5)}`; // +31 (0)6…
  if (digits.startsWith('0031')) digits = `0${digits.slice(4)}`;
  return /^06\d{8}$/.test(digits) ? `+31${digits.slice(1)}` : null;
}

/** Een nummer zo tonen dat alleen het begin en de laatste twee cijfers te zien zijn: `06 •• •• •• 78`. */
export function maskPhone(phone: string): string {
  const local = phone.startsWith('+31') ? `0${phone.slice(3)}` : phone;
  return `${local.slice(0, 2)} •• •• •• ${local.slice(-2)}`;
}

/** Antwoord van de server op de sms-berichten. */
export type SmsReply =
  /** De code is verstuurd naar `phone`. */
  | { type: 'sms'; status: 'codeSent'; phone: string }
  /** De sms staat aan voor deze kamer. Na `smsVerify` met `proof`: bewaar die, dan hoef je niet opnieuw te bevestigen. */
  | { type: 'sms'; status: 'on'; phone: string; proof?: string }
  /** Het bewijs klopt niet (meer): opnieuw bevestigen. */
  | { type: 'sms'; status: 'invalid' }
  | { type: 'sms'; status: 'error'; message: string };

// ---------------------------------------------------------------------------
// Spraak en video (WebRTC)
// ---------------------------------------------------------------------------

export interface IceCandidateData {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment?: string | null;
}

/** Signaleringsbericht tussen twee browsers: een sessiebeschrijving of een bundel ICE-kandidaten. */
export type SignalData =
  | { kind: 'description'; description: { type: 'offer' | 'answer'; sdp: string } }
  | { kind: 'candidates'; candidates: IceCandidateData[] };

/** Zoals `RTCIceServer`: STUN (adres ontdekken) en eventueel TURN (doorgeefserver). */
export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

// ---------------------------------------------------------------------------
// Server → client
// ---------------------------------------------------------------------------

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface RoomPlayer {
  /** Tijdens de lobby: volgorde van binnenkomst. Na de start: de speler-id in het spel. */
  id: PlayerId;
  name: string;
  connected: boolean;
  isHost: boolean;
  /** Een computerspeler. */
  bot: boolean;
  /** Een mens voor wie de bot tijdelijk speelt (weg, meermaals de tijd laten verlopen of zelf gekozen). */
  autopilot: boolean;
  /** De bot speelt omdat deze speler daar zelf voor koos (zie `away`). */
  selfBot?: boolean;
  /** Zoveel eigen beurten speelde de bot al voor deze speler (zie `RANKING_MAX_BOT_TURNS`); ontbreekt bij 0. */
  botTurns?: number;
  /** Na afloop: zit al in de wachtkamer van het volgende potje (zie `RoomInfo.next`). */
  rematch: boolean;
  /** Vaste sleutel voor spraak/video (verandert niet als de beurtvolgorde wordt geloot). */
  key: string;
  /** Doet mee met spraak/video (`null` = niet), met de stand van microfoon en camera. */
  call: { mic: boolean; cam: boolean } | null;
  /** Heeft een pincode (kan dus op een ander apparaat terugkomen). */
  pin: boolean;
}

export interface RoomInfo {
  code: string;
  status: RoomStatus;
  players: RoomPlayer[];
  spectators: number;
  /** Jouw speler-id, of `null` als je toeschouwer bent. */
  you: PlayerId | null;
  settings: RoomSettings;
  /** Spandoeken die nu rondvliegen (hooguit één per speler). */
  banners?: Banner[];
  /** Alleen voor jou (de anderen zien het niet): de bot beantwoordt je ruilvoorstellen (`botMode` `trade`). */
  tradeBot?: boolean;
  /** Na afloop: de wachtkamer voor het volgende potje, zodra iemand op "Nog een potje" drukte. */
  next?: NextGame;
}

/** De wachtkamer voor het volgende potje, gezien vanuit het afgelopen spel (zie `rematch`). */
export interface NextGame {
  /** Wie hem maakte (de host van het volgende potje). */
  host: string;
  /** Wie er al in zit (mensen en bots), op volgorde van binnenkomst. */
  players: string[];
  /** Nog in de wachtkamer en nog plek: je kunt aanschuiven. Anders maakt "Nog een potje" een nieuwe. */
  open: boolean;
}

/**
 * Een bericht op het spandoek achter het vliegtuigje. Het vliegt tot `until` af en toe over het eiland,
 * bij iedereen die Eiland open heeft; daarna verdwijnt het vanzelf.
 */
export interface Banner {
  /** Uniek binnen de kamer: zo weet de app dat een spandoek nieuw is (en meteen moet vliegen). */
  id: string;
  player: PlayerId;
  from: string;
  text: string;
  /** Unix-tijd in milliseconden: sinds en tot wanneer hij vliegt. */
  at: number;
  until: number;
}

/** Spandoektekst: één regel, zonder dubbele spaties, hooguit `MAX_BANNER_LENGTH` tekens. */
export function cleanBannerText(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const text = v.replace(/\s+/g, ' ').trim().slice(0, MAX_BANNER_LENGTH).trim();
  return text || null;
}

/** Openbare samenvatting van een kamer voor wie een uitnodiging opent (`GET /api/kamer/CODE`). */
export interface RoomPreview {
  code: string;
  status: RoomStatus;
  /** Naam van de host (wie de kamer heeft ingesteld). */
  host: string;
  /** In volgorde van speler-id. `pin`: kan met naam en pincode terugkomen. */
  players: { name: string; bot: boolean; pin?: boolean }[];
  settings: RoomSettings;
}

/** "1 minuut", "1½ minuut", "15 minuten", "1 uur", "7 uur 15 min", "24 uur"; `null` = "Geen limiet". */
export function formatTurnTime(seconds: number | null): string {
  if (seconds === null) return 'Geen limiet';
  if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    if (seconds % 60 >= 30) return `${minutes}½ minuut`;
    return minutes === 1 ? '1 minuut' : `${minutes} minuten`;
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return minutes ? `${hours} uur ${minutes} min` : `${hours} uur`;
}

/** Kop van een uitnodiging: "Hans nodigt je uit voor een rondje Eiland". */
export function inviteTitle(host: string): string {
  return `${host} nodigt je uit voor een rondje Eiland`;
}

/**
 * Seintje via WhatsApp aan wie aan zet is: de link krijgt `&beurt=<plek>` (een nummer, geen naam,
 * zodat niemand eigen tekst in het voorbeeld kan zetten). Het linkvoorbeeld wordt dan
 * "Hermen, je bent aan zet in Eiland" in plaats van de uitnodiging.
 */
export const TURN_PARAM = 'beurt';

/** Kop van een seintje: "Hermen, je bent aan zet in Eiland". */
export function turnNudgeTitle(name: string): string {
  return `${name}, je bent aan zet in Eiland`;
}

/** Beschrijving bij een seintje. */
export function turnNudgeDescription(preview: Pick<RoomPreview, 'code' | 'host' | 'settings'>): string {
  return `${gameName(preview.code, preview.settings.name, preview.host)}: het spel wacht op jou. Tik op de link om verder te spelen.`;
}

/** De instellingen in één regel, voor het voorbeeld van de link in WhatsApp en andere apps. */
export function inviteDescription(preview: Pick<RoomPreview, 'status' | 'settings'>): string {
  const { settings } = preview;
  if (preview.status === 'playing') return 'Het spel is al begonnen: tik op de link om mee te kijken.';
  if (preview.status === 'finished') return 'Dit spel is afgelopen.';
  const parts = [
    settings.playerCount ? `${settings.playerCount} spelers` : `${MIN_PLAYERS} tot ${MAX_PLAYERS} spelers`,
    settings.turnSeconds === null
      ? 'geen tijdslimiet'
      : `${formatTurnTime(settings.turnSeconds)} per beurt${isAsyncGame(settings) ? ' (op je gemak)' : ''}`,
    settings.chatFilter ? 'nette chat' : 'chat zonder filter (18+)',
  ];
  if (settings.victoryPoints !== DEFAULT_SETTINGS.victoryPoints) parts.push(`tot ${settings.victoryPoints} punten`);
  return `${parts.join(' · ')}. Tik op de link om mee te doen.`;
}

/** Aftelklok: wie moet er handelen en tot wanneer (servertijd, ms). */
/**
 * Wat de klok nu telt. De tijd per beurt geldt voor je hele beurt (`turn`) en staat stil
 * zolang het spel op anderen wacht; die krijgen een eigen termijn: afleggen bij een 7
 * (`discard`), antwoorden op een ruilvoorstel (`trade`) of de bouwronde (`build`).
 */
export type TimerKind = 'turn' | 'discard' | 'trade' | 'build';

export interface TurnTimer {
  deadline: number;
  serverTime: number;
  waitingFor: PlayerId[];
  kind?: TimerKind;
  /** Lengte van deze termijn in ms (voor de voortgangsbalk). */
  span?: number;
  /** Tijdens afleggen of ruilen: de beurtklok van `player` staat stil met nog `left` ms. */
  paused?: { player: PlayerId; left: number } | null;
}

export interface ChatMessage {
  from: string;
  player: PlayerId | null;
  text: string;
  /** Unix-tijd in milliseconden. */
  at: number;
  /** Dit bericht vloog als spandoek (in de chat blijft het staan, ook als het spandoek weg is). */
  banner?: boolean;
  /** Van een toeschouwer (meekijken): de chat zet er "kijker" bij, zodat niemand een speler of Eiland nadoet. */
  watcher?: boolean;
}

export type ServerErrorCode =
  | 'INVALID_MESSAGE'
  | 'RATE_LIMITED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'INVALID_SESSION'
  | 'SESSION_REPLACED'
  | 'NOT_IN_ROOM'
  | 'NOT_HOST'
  | 'NOT_ENOUGH_PLAYERS'
  | 'GAME_NOT_STARTED'
  | 'ALREADY_STARTED'
  | 'SPECTATOR'
  | 'SERVER_FULL'
  | 'INVALID_SETTINGS'
  | 'REMOVED'
  /** Het spel is gestopt en de kamer bestaat niet meer. */
  | 'ROOM_CLOSED'
  | 'TOO_SOON';

export type ServerMessage =
  /**
   * `token` is `null` voor toeschouwers (die kunnen niet hervatten als speler). `iceServers` voor spraak/video.
   * `pushKey`: publieke VAPID-sleutel als de server pushmeldingen kan sturen.
   * `botChat`: bots antwoorden in de chat (de server is gekoppeld aan Claude).
   * `sms`: de server kan sms-seintjes sturen.
   */
  | {
      type: 'welcome';
      code: string;
      token: string | null;
      protocol: number;
      iceServers?: IceServerConfig[];
      pushKey?: string | null;
      botChat?: boolean;
      sms?: boolean;
    }
  | { type: 'room'; room: RoomInfo }
  /**
   * Gefilterde spelstatus voor deze ontvanger, plus de legale acties die hij/zij nu heeft.
   * `advice`: in de trainingsmodus wat de ultra-bot nu zou doen (alleen voor spelers, `null` als je niets hoeft te doen).
   */
  | { type: 'game'; view: PlayerView; legal: Action[]; timer: TurnTimer | null; advice?: Advice | null }
  /** Nieuwe events (al gefilterd). `replay: true` = volledige geschiedenis na (her)verbinden. */
  | { type: 'events'; events: GameEvent[]; replay?: boolean }
  | { type: 'rejected'; seq: number; error: RuleError }
  | { type: 'chat'; messages: ChatMessage[]; replay?: boolean }
  | { type: 'reaction'; player: PlayerId; emoji: Reaction }
  /** `by` port `player` (naar iedereen, zodat de hele tafel het ziet). */
  | { type: 'poked'; by: PlayerId; player: PlayerId }
  /** WebRTC-signalering van een andere speler (`from` = diens `key`). */
  | { type: 'signal'; from: string; data: SignalData }
  /** Alleen voor de host: de nieuwe pincode die hij/zij voor `player` heeft gemaakt (om door te geven). */
  | { type: 'pinIssued'; player: PlayerId; pin: string }
  /** Je eigen pincode is opgeslagen. */
  | { type: 'pinSaved' }
  /**
   * Antwoord op `review`: jouw terugblik (`null` = niet beschikbaar, bijv. een spel van vóór het actielog),
   * plus het netto geluk van iedere speler in kaarten (dat is openbaar: dobbelstenen, rover en stelen ziet iedereen).
   */
  | { type: 'review'; review: PlayerReview | null; luck: number[] }
  | SmsReply
  | { type: 'error'; code: ServerErrorCode; message: string };

// ---------------------------------------------------------------------------
// Validatie
// ---------------------------------------------------------------------------

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Formaat van `RoomPlayer.key`. */
export const MEMBER_KEY = /^[a-f0-9]{8,32}$/;

function isShortString(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length <= max;
}

/** Controleert een signaleringsbericht (alleen de vorm en de grootte; de browser controleert de inhoud). */
export function cleanSignal(v: unknown): SignalData | null {
  if (!isObject(v)) return null;
  if (v.kind === 'description') {
    const d = v.description;
    if (!isObject(d) || (d.type !== 'offer' && d.type !== 'answer') || !isShortString(d.sdp, MAX_SDP_LENGTH)) return null;
    return { kind: 'description', description: { type: d.type, sdp: d.sdp } };
  }
  if (v.kind === 'candidates') {
    if (!Array.isArray(v.candidates) || v.candidates.length === 0 || v.candidates.length > MAX_CANDIDATES_PER_MESSAGE) return null;
    const candidates: IceCandidateData[] = [];
    for (const c of v.candidates) {
      if (!isObject(c) || !isShortString(c.candidate, 1000)) return null;
      if (c.sdpMid !== null && !isShortString(c.sdpMid, 64)) return null;
      if (c.sdpMLineIndex !== null && !(Number.isInteger(c.sdpMLineIndex) && (c.sdpMLineIndex as number) >= 0 && (c.sdpMLineIndex as number) < 64)) return null;
      const ufrag = c.usernameFragment;
      if (ufrag !== undefined && ufrag !== null && !isShortString(ufrag, 256)) return null;
      candidates.push({
        candidate: c.candidate,
        sdpMid: (c.sdpMid as string | null) ?? null,
        sdpMLineIndex: (c.sdpMLineIndex as number | null) ?? null,
        ...(typeof ufrag === 'string' ? { usernameFragment: ufrag } : {}),
      });
    }
    return { kind: 'candidates', candidates };
  }
  return null;
}

function isSeat(v: unknown): v is PlayerId {
  return Number.isInteger(v) && (v as number) >= 0 && (v as number) < MAX_PLAYERS;
}

/** Normaliseert een naam: witruimte samenvoegen, inkorten. Geeft `null` als er niets overblijft. */
export function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  return name.length > 0 ? name : null;
}

/**
 * Normaliseert de naam van een spel: geen stuurtekens, witruimte samenvoegen, hooguit
 * `MAX_ROOM_NAME_LENGTH` tekens (een emoji telt als één). `''` = geen naam; `null` als het geen tekst is.
 */
export function cleanRoomName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Stuurtekens en tekens die de leesrichting omdraaien of onzichtbaar zijn eruit (de ZWJ van emoji blijft).
  const text = value.replace(/[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, '').replace(/\s+/g, ' ').trim();
  return graphemes(text).slice(0, MAX_ROOM_NAME_LENGTH).join('').trim();
}

/** Tijdens het typen: hooguit `MAX_ROOM_NAME_LENGTH` tekens (spaties blijven, die gaan er pas bij opslaan af). */
export function clipRoomName(value: string): string {
  return graphemes(value).slice(0, MAX_ROOM_NAME_LENGTH).join('');
}

/** Tekens zoals je ze ziet (een emoji met huidskleur of een vlag is één teken). */
function graphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter('nl', { granularity: 'grapheme' }).segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

/**
 * Hoe een spel heet, als kop of knop: de eigen naam ("Familie"), anders "Spel van Hans" (de host).
 * Alleen als de host onbekend is (oude opslag): "Kamer ABCDE". De code zelf blijft op de achtergrond.
 */
export function gameName(code: string, name?: string | null, host?: string | null): string {
  return name ? name : host ? `Spel van ${host}` : `Kamer ${code}`;
}

/** Hoe een spel heet midden in een zin: "Familie", "het spel van Hans" of (host onbekend) "kamer ABCDE". */
export function roomLabel(code: string, name?: string | null, host?: string | null): string {
  return name ? name : host ? `het spel van ${host}` : `kamer ${code}`;
}

export function cleanRoomCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH) return null;
  return [...code].every((c) => ROOM_CODE_ALPHABET.includes(c)) ? code : null;
}

/**
 * Leest een binnenkomend bericht. Controleert alleen de vorm; de spelregels
 * (inclusief alle actieparameters) worden door de engine gecontroleerd.
 */
export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > MAX_MESSAGE_BYTES) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(data) || typeof data.type !== 'string') return null;

  switch (data.type) {
    case 'create': {
      const name = cleanName(data.name);
      const pin = cleanPin(data.pin);
      if (data.pin !== undefined && !pin) return null;
      return name ? { type: 'create', name, ...(pin ? { pin } : {}) } : null;
    }
    case 'join': {
      const name = cleanName(data.name);
      const code = cleanRoomCode(data.code);
      const pin = cleanPin(data.pin);
      if (data.pin !== undefined && !pin) return null;
      return name && code ? { type: 'join', code, name, ...(pin ? { pin } : {}) } : null;
    }
    case 'setPin': {
      const pin = cleanPin(data.pin);
      return pin ? { type: 'setPin', pin } : null;
    }
    case 'resume': {
      const code = cleanRoomCode(data.code);
      const token = typeof data.token === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(data.token) ? data.token : null;
      return code && token ? { type: 'resume', code, token } : null;
    }
    case 'watch': {
      const code = cleanRoomCode(data.code);
      const name = cleanName(data.name);
      return code ? { type: 'watch', code, ...(name ? { name } : {}) } : null;
    }
    case 'leave':
    case 'end':
    case 'quit':
    case 'start':
    case 'addBot':
    case 'back':
    case 'away':
    case 'review':
    case 'bannerDown':
      return { type: data.type };
    case 'settings': {
      const settings = cleanSettings(data.settings);
      return settings ? { type: 'settings', settings } : null;
    }
    case 'removePlayer':
    case 'poke':
    case 'resetPin':
      return isSeat(data.player) ? { type: data.type, player: data.player } : null;
    case 'react':
      return REACTIONS.includes(data.emoji as Reaction) ? { type: 'react', emoji: data.emoji as Reaction } : null;
    case 'rematch':
      // `ready: false` (toch niet) kwam van oudere versies; niet meedoen is nu gewoon niets doen.
      return data.ready === undefined || data.ready === true ? { type: 'rematch' } : null;
    case 'botMode':
      return BOT_MODES.includes(data.mode as BotMode) ? { type: 'botMode', mode: data.mode as BotMode } : null;
    case 'presence':
      return typeof data.visible === 'boolean' ? { type: 'presence', visible: data.visible } : null;
    case 'call':
      return typeof data.joined === 'boolean' && typeof data.mic === 'boolean' && typeof data.cam === 'boolean'
        ? { type: 'call', joined: data.joined, mic: data.mic, cam: data.cam }
        : null;
    case 'signal': {
      const signal = cleanSignal(data.data);
      return typeof data.to === 'string' && MEMBER_KEY.test(data.to) && signal ? { type: 'signal', to: data.to, data: signal } : null;
    }
    case 'push': {
      if (data.subscription === null) return { type: 'push', subscription: null };
      const subscription = cleanPushSubscription(data.subscription);
      return subscription ? { type: 'push', subscription } : null;
    }
    case 'smsCode':
      return typeof data.phone === 'string' && data.phone.length <= 32 ? { type: 'smsCode', phone: data.phone } : null;
    case 'smsVerify':
      return typeof data.code === 'string' && new RegExp(`^\\d{${SMS_CODE_LENGTH}}$`).test(data.code) ? { type: 'smsVerify', code: data.code } : null;
    case 'sms': {
      if (data.phone === null) return { type: 'sms', phone: null };
      const phone = normalizePhone(data.phone);
      const proof = typeof data.proof === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(data.proof) ? data.proof : null;
      return phone && proof ? { type: 'sms', phone, proof } : null;
    }
    case 'action': {
      const seq = data.seq;
      const action = data.action;
      if (!Number.isInteger(seq) || !isObject(action) || typeof action.type !== 'string') return null;
      return { type: 'action', seq: seq as number, action: action as unknown as Action };
    }
    case 'banner': {
      const text = cleanBannerText(data.text);
      const hours = BANNER_HOURS.find((h) => h === data.hours);
      return text && hours ? { type: 'banner', text, hours } : null;
    }
    case 'chat': {
      if (typeof data.text !== 'string') return null;
      const text = data.text.trim().slice(0, MAX_CHAT_LENGTH);
      return text ? { type: 'chat', text } : null;
    }
    default:
      return null;
  }
}
