import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ADMIN_ROOMS_PATH, cleanPin, cleanRoomCode, cleanSeatKeys, LIVE_GAMES_PATH, MY_GAMES_PATH, RANKING_PATH, TURN_PARAM, type ClaimResult, type MyGamesResult, type SeatLookupResult } from '@catan-online/protocol';
import { createKeyGate } from './admin.js';
import { clientAddress, createLookupLimiter, publicOrigin, renderLinkPreview } from './invite.js';
import { RoomManager, type RoomManagerOptions } from './rooms.js';
import { attachSockets, type SocketOptions } from './sockets.js';
import { createStaticHandler } from './static.js';

export interface AppOptions extends SocketOptions {
  /** Map met de gebouwde web-app (`apps/web/dist`). */
  webDist: string;
  rooms?: RoomManagerOptions;
  sweepMs?: number;
  /** Hoe vaak bots en timers bijgewerkt worden (ms). */
  tickMs?: number;
  /** Extra (niet-geheime) informatie voor `/health`, bijv. of er een database is ingesteld. */
  health?: Record<string, string | number | boolean>;
  /** Beheersleutel (`ADMIN_KEY`): wie hem heeft, ziet alle kamers en kan ze hard stoppen. Leeg = uit. */
  adminKey?: string | null;
  /**
   * Wachtwoord voor *Nu bezig* (`LIVE_GAMES_KEY`): alleen wie het heeft, ziet de lopende spellen. Leeg = voor
   * iedereen zichtbaar; te kort (minder dan 8 tekens) = voor niemand.
   */
  liveGamesKey?: string | null;
}

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': [
    "default-src 'self'",
    "connect-src 'self' ws: wss:",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
};

const CLAIM_STATUS: Record<Exclude<ClaimResult, { token: string }>['reason'], number> = {
  wrong: 403,
  locked: 429,
  'no-pin': 409,
  unknown: 404,
  'not-found': 404,
  invalid: 400,
};

const MY_GAMES_STATUS: Record<Extract<MyGamesResult, { error: string }>['reason'], number> = {
  wrong: 403,
  locked: 429,
  invalid: 400,
};

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** Een klein JSON-bericht lezen (hooguit 1 kB); `null` als het niet klopt. */
function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    let body = '';
    let done = false;
    const finish = (value: Record<string, unknown> | null) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    req.setEncoding('utf8');
    const onData = (chunk: string) => {
      body += chunk;
      if (body.length > 1024) {
        // Te groot: meteen antwoorden en de rest ongelezen laten wegvloeien.
        req.off('data', onData);
        req.resume();
        finish(null);
      }
    };
    req.on('data', onData);
    req.on('end', () => {
      try {
        const data: unknown = JSON.parse(body);
        finish(typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : null);
      } catch {
        finish(null);
      }
    });
    req.on('error', () => finish(null));
  });
}

export function createApp(options: AppOptions): { server: Server; manager: RoomManager; close: () => Promise<void> } {
  const manager = new RoomManager(options.rooms);
  // Kamersamenvattingen (uitnodiging): beperkt per IP-adres.
  const allowLookup = createLookupLimiter();
  const lookup = (req: Parameters<typeof clientAddress>[0], raw: string | null) => {
    const code = raw ? cleanRoomCode(raw) : null;
    if (!code) return { code: null, allowed: true };
    return { code, allowed: allowLookup(clientAddress(req)) };
  };
  const serveStatic = createStaticHandler(options.webDist, (req, html) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const { code, allowed } = lookup(req, url.searchParams.get('kamer'));
    const preview = code && allowed ? manager.preview(code) : null;
    // Seintje aan wie aan zet is: `&beurt=<plek>`.
    const seat = url.searchParams.get(TURN_PARAM);
    const turn = code && preview && seat && /^[0-9]$/.test(seat) ? manager.playerName(code, Number(seat)) : null;
    return renderLinkPreview(html, { origin: publicOrigin(req), path: url.pathname + url.search, preview, turn });
  });
  const startedAt = Date.now();
  const admin = createKeyGate(options.adminKey);
  const liveKey = options.liveGamesKey?.trim() || null;
  const live = createKeyGate(liveKey);
  /** Mag dit verzoek *Nu bezig* en de ranglijst zien? Zo niet, dan is het antwoord al verstuurd. */
  const liveAllowed = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (!liveKey) return true;
    if (!live) {
      sendJson(res, 404, { error: 'Nu bezig staat uit op deze server.', reason: 'off' });
      return false;
    }
    const access = live(req.headers.authorization);
    if (access === 'ok') return true;
    if (access === 'missing') sendJson(res, 401, { error: 'Nu bezig is afgeschermd met een wachtwoord.', reason: 'needed' });
    else if (access === 'locked') sendJson(res, 429, { error: 'Te veel foute pogingen. Probeer het over een minuut opnieuw.', reason: 'locked' });
    else sendJson(res, 401, { error: 'Dat wachtwoord klopt niet.', reason: 'wrong' });
    return false;
  };

  const server = createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);

    const path = (req.url ?? '/').split('?')[0];
    if (path === '/health') {
      void manager.store.check().then((db) => {
        res.writeHead(db ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(
          JSON.stringify({ ok: db, uptime: Math.round((Date.now() - startedAt) / 1000), ...manager.stats(), ...options.health }),
        );
      });
      return;
    }
    const apiRoom = /^\/api\/kamer\/([^/]+)$/.exec(path ?? '');
    if (apiRoom && req.method === 'GET') {
      const { code, allowed } = lookup(req, apiRoom[1]!);
      const preview = code && allowed ? manager.preview(code) : null;
      const status = !allowed ? 429 : preview ? 200 : 404;
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(preview ?? { error: status === 429 ? 'Te veel verzoeken, probeer het zo opnieuw.' : 'Deze kamer bestaat niet (meer).' }));
      return;
    }
    const apiClaim = /^\/api\/kamer\/([^/]+)\/plek$/.exec(path ?? '');
    if (apiClaim) {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Alleen POST.', reason: 'invalid' });
      const { code, allowed } = lookup(req, apiClaim[1]!);
      if (!allowed) return sendJson(res, 429, { error: 'Te veel verzoeken, probeer het zo opnieuw.', reason: 'locked', retryIn: 60_000 });
      if (!code) return sendJson(res, 404, { error: 'Deze kamer bestaat niet (meer).', reason: 'not-found' });
      void readJson(req).then((body) => {
        const pin = cleanPin(body?.pin);
        if (!pin || typeof body?.name !== 'string') return sendJson(res, 400, { error: 'Vul je naam en een pincode van 4 cijfers in.', reason: 'invalid' });
        const result = manager.claim(code, body.name, pin);
        sendJson(res, 'token' in result ? 200 : CLAIM_STATUS[result.reason], result);
      });
      return;
    }
    if (path === LIVE_GAMES_PATH) {
      // Alleen wat toeschouwers ook zien. Openbaar, tenzij er een wachtwoord is (`LIVE_GAMES_KEY`).
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Alleen GET.' });
      if (!liveAllowed(req, res)) return;
      return sendJson(res, 200, { games: manager.liveGames() });
    }
    if (path === RANKING_PATH) {
      // Namen en uitslagen: achter hetzelfde wachtwoord als Nu bezig (als dat er is).
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Alleen GET.' });
      if (!liveAllowed(req, res)) return;
      void manager.ranking().then(
        (result) => sendJson(res, 200, result),
        () => sendJson(res, 503, { error: 'De ranglijst is even niet beschikbaar.' }),
      );
      return;
    }
    if (path === MY_GAMES_PATH) {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Alleen POST.', reason: 'invalid' });
      if (!allowLookup(clientAddress(req))) {
        return sendJson(res, 429, { error: 'Te veel verzoeken, probeer het zo opnieuw.', reason: 'locked', retryIn: 60_000 });
      }
      void readJson(req).then((body) => {
        // Kamers die deze browser al kent: het token is de sleutel, geen pincode nodig.
        if (body && 'seats' in body) {
          const seats = cleanSeatKeys(body.seats);
          if (!seats) return sendJson(res, 400, { error: 'Ongeldige lijst met plekken.', reason: 'invalid' });
          const result: SeatLookupResult = { games: manager.gamesForSeats(seats), gone: manager.goneSeats(seats) };
          return sendJson(res, 200, result);
        }
        const pin = cleanPin(body?.pin);
        if (!pin || typeof body?.name !== 'string') return sendJson(res, 400, { error: 'Vul je naam en een pincode van 4 cijfers in.', reason: 'invalid' });
        const result = manager.findGames(body.name, pin);
        sendJson(res, 'games' in result ? 200 : MY_GAMES_STATUS[result.reason], result);
      });
      return;
    }
    if (path === ADMIN_ROOMS_PATH || path?.startsWith(`${ADMIN_ROOMS_PATH}/`)) {
      // Eerst de sleutel, dan pas de rest: zonder sleutel verraadt het antwoord niets over kamers.
      if (!admin) return sendJson(res, 404, { error: 'Beheer staat uit op deze server.', reason: 'off' });
      const access = admin(req.headers.authorization);
      if (access === 'locked') return sendJson(res, 429, { error: 'Te veel foute pogingen. Probeer het over een minuut opnieuw.', reason: 'locked' });
      if (access !== 'ok') return sendJson(res, 401, { error: 'Die beheersleutel klopt niet.', reason: 'wrong' });
      if (path === ADMIN_ROOMS_PATH) {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'Alleen GET.' });
        return sendJson(res, 200, { rooms: manager.adminRooms() });
      }
      if (req.method !== 'DELETE') return sendJson(res, 405, { error: 'Alleen DELETE.' });
      const code = cleanRoomCode(path.slice(ADMIN_ROOMS_PATH.length + 1));
      if (!code || !manager.adminStop(code)) return sendJson(res, 404, { error: 'Deze kamer bestaat niet (meer).', reason: 'not-found' });
      return sendJson(res, 200, { ok: true });
    }
    if (serveStatic(req, res)) return;
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Niet gevonden\n');
  });

  const sockets = attachSockets(server, manager, options);
  const sweeper = setInterval(() => manager.sweep(), options.sweepMs ?? 60_000);
  sweeper.unref();
  const ticker = setInterval(() => manager.tick(), options.tickMs ?? 250);
  ticker.unref();

  return {
    server,
    manager,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(sweeper);
        clearInterval(ticker);
        sockets.close();
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
