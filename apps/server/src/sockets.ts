import type { IncomingMessage, Server } from 'node:http';
import { MAX_MESSAGE_BYTES, parseClientMessage, WS_PATH, type ServerMessage } from '@catan-online/protocol';
import { WebSocket, WebSocketServer } from 'ws';
import type { Connection, RoomManager } from './rooms.js';

export interface SocketOptions {
  /** Extra toegestane `Origin`-waarden naast de eigen host (bijv. een losse frontend). */
  allowedOrigins?: string[];
  heartbeatMs?: number;
  /** Token bucket: maximaal `burst` berichten, aangevuld met `perSecond` per seconde. */
  rate?: { burst: number; perSecond: number };
  /** Aparte, ruimere bucket voor WebRTC-signalering (bij het opzetten van een gesprek komen er even veel berichten). */
  signalRate?: { burst: number; perSecond: number };
}

/** Koppelt WebSockets op `/ws` aan de kamerbeheerder. */
export function attachSockets(server: Server, manager: RoomManager, options: SocketOptions = {}) {
  const {
    allowedOrigins = [],
    heartbeatMs = 25_000,
    rate = { burst: 30, perSecond: 8 },
    signalRate = { burst: 80, perSecond: 25 },
  } = options;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const alive = new WeakMap<WebSocket, boolean>();
  let nextId = 1;

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== WS_PATH || !originAllowed(req, allowedOrigins)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws: WebSocket) => {
    const conn: Connection = {
      id: nextId++,
      send(message: ServerMessage) {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
      },
      close(code, reason) {
        ws.close(code, reason);
      },
    };

    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));

    const general = bucket(rate);
    const signals = bucket(signalRate);
    let strikes = 0;

    ws.on('message', (data, isBinary) => {
      const message = isBinary ? null : parseClientMessage(data.toString());
      if (!(message?.type === 'signal' ? signals : general).take()) {
        if (++strikes > 50) return ws.close(1008, 'rate limit');
        // Signalering stil laten vallen; WebRTC herstelt zich (en de speler kan niets met deze melding).
        if (message?.type === 'signal') return;
        return conn.send({ type: 'error', code: 'RATE_LIMITED', message: 'Rustig aan: te veel berichten.' });
      }
      if (!message) return conn.send({ type: 'error', code: 'INVALID_MESSAGE', message: 'Ongeldig bericht.' });
      manager.handle(conn, message);
    });

    ws.on('close', () => manager.disconnect(conn));
    ws.on('error', () => ws.terminate());
  });

  // Hartslag: verbroken verbindingen opruimen en proxies (zoals bij Railway) niet laten time-outen.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, heartbeatMs);
  heartbeat.unref();

  return {
    wss,
    close() {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.close(1001, 'server restart');
      wss.close();
    },
  };
}

/** Token bucket: hooguit `burst` berichten achter elkaar, aangevuld met `perSecond` per seconde. */
function bucket({ burst, perSecond }: { burst: number; perSecond: number }) {
  let tokens = burst;
  let last = Date.now();
  return {
    take(): boolean {
      const now = Date.now();
      tokens = Math.min(burst, tokens + ((now - last) / 1000) * perSecond);
      last = now;
      if (tokens < 1) return false;
      tokens--;
      return true;
    },
  };
}

/** Browsers sturen altijd `Origin`; die moet bij deze host horen (of expliciet toegestaan zijn). */
function originAllowed(req: IncomingMessage, allowed: string[]): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // geen browser (bijv. tests of tools)
  if (allowed.includes(origin)) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}
