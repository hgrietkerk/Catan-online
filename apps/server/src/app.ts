import { createServer, type Server } from 'node:http';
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
  const serveStatic = createStaticHandler(options.webDist);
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
