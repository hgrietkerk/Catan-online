import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';

let app: ReturnType<typeof createApp>;
let base: string;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eiland-'));
  const web = join(dir, 'web');
  mkdirSync(join(web, 'assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>Eiland</title>');
  writeFileSync(join(web, 'assets', 'app-123.js'), 'console.log(1)');
  writeFileSync(join(dir, 'geheim.txt'), 'GEHEIM');
  app = createApp({ webDist: web, heartbeatMs: 60_000, health: { databaseConfig: 'missing' } });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

afterAll(() => app.close());

/** Ruwe GET zonder URL-normalisatie door de client. */
function get(path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
    const [host, port] = base.split(':');
    const req = request({ host, port: Number(port), path, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode!, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

class Client {
  ws: WebSocket;
  messages: ServerMessage[] = [];
  private waiters: (() => void)[] = [];
  constructor(origin?: string) {
    this.ws = new WebSocket(`ws://${base}/ws`, origin ? { origin } : {});
    this.ws.on('message', (d) => {
      this.messages.push(JSON.parse(d.toString()));
      this.waiters.splice(0).forEach((w) => w());
    });
  }
  open() {
    return new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', reject);
    });
  }
  send(m: ClientMessage | string) {
    this.ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  }
  /** Wacht op het eerstvolgende bericht van dit type dat nog niet geconsumeerd is. */
  async next<T extends ServerMessage['type']>(type: T, timeoutMs = 2000): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const i = this.messages.findIndex((m) => m.type === type);
      if (i >= 0) return this.messages.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
      if (Date.now() > deadline) throw new Error(`Geen ${type} ontvangen`);
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 50);
      });
    }
  }
  /** Wacht op een bericht van dit type dat aan de voorwaarde voldoet (eerdere worden overgeslagen). */
  async until<T extends ServerMessage['type']>(type: T, predicate: (m: Extract<ServerMessage, { type: T }>) => boolean) {
    for (;;) {
      const m = await this.next(type);
      if (predicate(m)) return m;
    }
  }
  close() {
    this.ws.close();
  }
}

describe('http', () => {
  it('health', async () => {
    const res = await get('/health');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, rooms: expect.any(Number), store: 'memory', databaseConfig: 'missing' });
  });

  it('serveert de web-app met beveiligingsheaders en SPA-fallback', async () => {
    const index = await get('/');
    expect(index.status).toBe(200);
    expect(index.body).toContain('<title>Eiland</title>');
    expect(index.headers['cache-control']).toBe('no-cache');
    expect(index.headers['content-security-policy']).toContain("default-src 'self'");
    expect(index.headers['x-content-type-options']).toBe('nosniff');
    expect((await get('/?kamer=ABCDE')).body).toContain('Eiland');
    expect((await get('/kamer/ABCDE')).body).toContain('Eiland');
  });

  it('assets lang cachen; ontbrekende bestanden 404', async () => {
    const asset = await get('/assets/app-123.js');
    expect(asset.headers['cache-control']).toContain('immutable');
    expect(asset.headers['content-type']).toContain('javascript');
    expect((await get('/assets/bestaat-niet.js')).status).toBe(404);
  });

  it('laat geen bestanden buiten de web-map zien', async () => {
    for (const path of ['/../geheim.txt', '/%2e%2e/geheim.txt', '/assets/..%2f..%2fgeheim.txt', '/..%5cgeheim.txt']) {
      const res = await get(path);
      expect(res.body).not.toContain('GEHEIM');
    }
  });
});

describe('websocket', () => {
  it('weigert verbindingen van een andere website', async () => {
    const evil = new Client('https://kwaadaardig.example');
    await expect(evil.open()).rejects.toThrow();
  });

  it('accepteert dezelfde origin', async () => {
    const c = new Client(`http://${base}`);
    await c.open();
    c.close();
  });

  it('ongeldige berichten krijgen een foutmelding', async () => {
    const c = new Client();
    await c.open();
    c.send('{kapot');
    expect((await c.next('error')).code).toBe('INVALID_MESSAGE');
    c.send({ type: 'start' });
    expect((await c.next('error')).code).toBe('NOT_IN_ROOM');
    c.close();
  });

  it('twee spelers: kamer maken, meedoen, starten, spelen en opnieuw verbinden', async () => {
    const a = new Client();
    const b = new Client();
    await Promise.all([a.open(), b.open()]);

    a.send({ type: 'create', name: 'Anna' });
    const welcome = await a.next('welcome');
    b.send({ type: 'join', code: welcome.code, name: 'Bram' });
    await b.next('welcome');
    a.send({ type: 'start' });

    // Een nieuw spel begint met een lege geschiedenis.
    expect((await a.next('events')).events).toEqual([]);
    expect((await b.next('events')).events).toEqual([]);
    const [ga, gb] = await Promise.all([a.next('game'), b.next('game')]);
    expect(ga.view.me!.id).not.toBe(gb.view.me!.id);
    const [first, firstGame] = ga.view.currentPlayer === ga.view.me!.id ? [a, ga] : [b, gb];
    const second = first === a ? b : a;

    first.send({ type: 'action', seq: 1, action: firstGame.legal[0]! });
    const ev = await second.next('events');
    expect(ev.events[0]!.type).toBe('settlementPlaced');

    // De tweede speler verliest de verbinding: de eerste ziet dat.
    second.close();
    const room = await first.until('room', (m) => m.room.players.some((p) => !p.connected));
    expect(room.room.players.filter((p) => !p.connected)).toHaveLength(1);
    first.close();
  });

  it('hervatten na een verbroken verbinding', async () => {
    const a = new Client();
    await a.open();
    a.send({ type: 'create', name: 'Anna' });
    const { code, token } = await a.next('welcome');
    a.close();
    await new Promise((r) => setTimeout(r, 50));

    const again = new Client();
    await again.open();
    again.send({ type: 'resume', code, token: token! });
    expect(await again.next('welcome')).toMatchObject({ code, token });
    expect((await again.next('room')).room).toMatchObject({ you: 0, players: [{ name: 'Anna', connected: true }] });
    again.close();
  });
});
