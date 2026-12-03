import { createServer, type Server } from 'node:http';
import { cleanRoomCode, TURN_PARAM } from '@catan-online/protocol';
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
