import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerMessage } from '@catan-online/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';
import { createLookupLimiter } from '../src/invite.js';

// Zelfde linkvoorbeeld-tags als in apps/web/index.html.
const INDEX = `<!doctype html><html><head><title>Eiland — voor supermannen</title>
    <meta name="description" content="Bouw, ruil en koloniseer." />
    <meta property="og:title" content="Eiland — voor supermannen" />
    <meta property="og:description" content="Bouw, ruil en koloniseer." />
    <meta property="og:image" content="/og-image.jpg" />
    <!-- /linkvoorbeeld -->
</head><body></body></html>`;

let app: ReturnType<typeof createApp>;
let port: number;

beforeAll(async () => {
  const web = mkdtempSync(join(tmpdir(), 'eiland-uitnodiging-'));
  writeFileSync(join(web, 'index.html'), INDEX);
  app = createApp({ webDist: web, heartbeatMs: 60_000 });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  port = (app.server.address() as AddressInfo).port;
});

afterAll(() => app.close());

function get(path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode!, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

function post(path: string, body: string) {
  return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode!, body: text, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

/** Maakt via de WebSocket een kamer met deze host en instellingen; geeft de code. */
async function createRoom(host: string, settings: Record<string, unknown>): Promise<string> {
  return (await openRoom(host, settings)).code;
}

/**
 * Kamer met deze host en instellingen. Met `start`: plus een bot, en het spel begint; `seat` is dan
 * de plek van de host (bij de start krijgt iedereen een willekeurige plek).
 */
async function openRoom(host: string, settings: Record<string, unknown>, start = false): Promise<{ code: string; seat: number }> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const messages: ServerMessage[] = [];
  ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'create', name: host }));
  const wait = async (pred: (m: ServerMessage) => boolean) => {
    for (let i = 0; i < 100 && !messages.some(pred); i++) await new Promise((r) => setTimeout(r, 20));
    return messages.find(pred)!;
  };
  const welcome = (await wait((m) => m.type === 'welcome')) as Extract<ServerMessage, { type: 'welcome' }>;
  ws.send(JSON.stringify({ type: 'settings', settings }));
  await wait((m) => m.type === 'room' && m.room.settings.playerCount === settings.playerCount);
  if (!start) return { code: welcome.code, seat: 0 };
  ws.send(JSON.stringify({ type: 'addBot' }));
  await wait((m) => m.type === 'room' && m.room.players.length === 2);
  ws.send(JSON.stringify({ type: 'start' }));
  const playing = (await wait((m) => m.type === 'room' && m.room.status === 'playing')) as Extract<ServerMessage, { type: 'room' }>;
  return { code: welcome.code, seat: playing.room.you! };
}

describe('uitnodiging via http', () => {
  it('samenvatting van een kamer als JSON', async () => {
    const code = await createRoom('Hans Guido', { playerCount: 4, turnSeconds: 86400, chatFilter: false });
    const res = await get(`/api/kamer/${code.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(res.body)).toMatchObject({
      code,
      status: 'lobby',
      host: 'Hans Guido',
      players: [{ name: 'Hans Guido', bot: false }],
      settings: { playerCount: 4, turnSeconds: 86400, chatFilter: false },
    });
    expect((await get('/api/kamer/ZZZZZ')).status).toBe(404);
    expect((await get('/api/kamer/%E0%A4%A')).status).toBe(404); // rare invoer: geen crash
  });

  it('linkvoorbeeld voor WhatsApp: titel en beschrijving per kamer, volledige URLs', async () => {
    const code = await createRoom('Hans Guido', { playerCount: 4, turnSeconds: 86400, chatFilter: false });
    const res = await get(`/?kamer=${code}`, { host: 'eiland.example.com', 'x-forwarded-proto': 'https' });
    expect(res.body).toContain('<meta property="og:title" content="Hans Guido nodigt je uit voor een rondje Eiland" />');
    expect(res.body).toContain(
      '<meta property="og:description" content="4 spelers · 24 uur per beurt (op je gemak) · chat zonder filter (18+). Tik op de link om mee te doen." />',
    );
    expect(res.body).toContain('<meta property="og:image" content="https://eiland.example.com/og-image.jpg" />');
    expect(res.body).toContain(`<meta property="og:url" content="https://eiland.example.com/?kamer=${code}" />`);
    expect(res.headers['cache-control']).toBe('no-cache');

    // Zonder (bestaande) kamer: het standaardvoorbeeld.
    const plain = await get('/?kamer=ZZZZZ', { host: 'eiland.example.com' });
    expect(plain.body).toContain('<meta property="og:title" content="Eiland — voor supermannen" />');
    expect(plain.body).toContain('content="http://eiland.example.com/og-image.jpg"');
  });

  it('seintje aan wie aan zet is (&beurt=…): eigen titel in plaats van de uitnodiging', async () => {
    const { code, seat } = await openRoom('Hermen', { playerCount: null, turnSeconds: 86400 }, true);
    const res = await get(`/?kamer=${code}&beurt=${seat}`, { host: 'eiland.example.com', 'x-forwarded-proto': 'https' });
    expect(res.body).toContain('<meta property="og:title" content="Hermen, je bent aan zet in Eiland" />');
    expect(res.body).toContain(
      '<meta property="og:description" content="Spel van Hermen: het spel wacht op jou. Tik op de link om verder te spelen." />',
    );
    expect(res.body).toContain(`<meta property="og:url" content="https://eiland.example.com/?kamer=${code}&amp;beurt=${seat}" />`);

    // De bot, een plek die niet bestaat of onzin: gewoon het voorbeeld van de kamer.
    for (const other of [String(1 - seat), '5', 'Erik', '-1', '10']) {
      const res = await get(`/?kamer=${code}&beurt=${other}`);
      expect(res.body).toContain('<meta property="og:title" content="Hermen nodigt je uit voor een rondje Eiland" />');
    }
  });

  it('seintje-link terwijl de kamer nog in de wachtkamer is: de uitnodiging', async () => {
    const code = await createRoom('Hans Guido', { playerCount: 3 });
    const res = await get(`/?kamer=${code}&beurt=0`);
    expect(res.body).toContain('<meta property="og:title" content="Hans Guido nodigt je uit voor een rondje Eiland" />');
  });

  it('namen worden veilig in de HTML gezet', async () => {
    const code = await createRoom('"><script>x', { playerCount: 3 });
    const res = await get(`/?kamer=${code}`);
    expect(res.body).not.toContain('<script>x');
    expect(res.body).toContain('content="&quot;&gt;&lt;script&gt;x nodigt je uit voor een rondje Eiland"');
  });
});

describe('plek terugnemen met naam en pincode via http', () => {
  it('goede pincode: het token; anders een duidelijke fout', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages: ServerMessage[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'create', name: 'Hermen', pin: '2468' }));
    for (let i = 0; i < 100 && !messages.some((m) => m.type === 'welcome'); i++) await new Promise((r) => setTimeout(r, 20));
    const welcome = messages.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>;
    const path = `/api/kamer/${welcome.code}/plek`;

    const ok = await post(path, JSON.stringify({ name: 'hermen', pin: '2468' }));
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({ token: welcome.token });

    const wrong = await post(path, JSON.stringify({ name: 'Hermen', pin: '1111' }));
    expect(wrong.status).toBe(403);
    expect(JSON.parse(wrong.body)).toMatchObject({ reason: 'wrong', left: 9 });

    expect((await post(path, JSON.stringify({ name: 'Erik', pin: '2468' }))).status).toBe(404);
    expect((await post(path, JSON.stringify({ name: 'Hermen', pin: '12' }))).status).toBe(400);
    expect((await post(path, 'geen json')).status).toBe(400);
    expect((await post(path, JSON.stringify({ name: 'x'.repeat(2000), pin: '2468' }))).status).not.toBe(200);
    expect((await post('/api/kamer/ZZZZZ/plek', JSON.stringify({ name: 'Hermen', pin: '2468' }))).status).toBe(404);
    expect((await get(path)).status).toBe(405);
    ws.close();
  });
});

describe('al je spellen ophalen via http', () => {
  it('goede naam en pincode: je spellen met token; anders een duidelijke fout', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages: ServerMessage[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'create', name: 'Wieteke', pin: '1357' }));
    for (let i = 0; i < 100 && !messages.some((m) => m.type === 'welcome'); i++) await new Promise((r) => setTimeout(r, 20));
    const welcome = messages.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>;

    const ok = await post('/api/mijn-spellen', JSON.stringify({ name: 'wieteke', pin: '1357' }));
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(ok.body)).toEqual({
      games: [{ code: welcome.code, token: welcome.token, status: 'lobby', name: 'Wieteke', others: [], yourTurn: false, turn: null, at: expect.any(Number), host: 'Wieteke' }],
    });

    const wrong = await post('/api/mijn-spellen', JSON.stringify({ name: 'Wieteke', pin: '2468' }));
    expect(wrong.status).toBe(403);
    expect(JSON.parse(wrong.body)).toMatchObject({ reason: 'wrong' });
    expect((await post('/api/mijn-spellen', JSON.stringify({ name: 'Wieteke', pin: '12' }))).status).toBe(400);
    expect((await post('/api/mijn-spellen', 'geen json')).status).toBe(400);
    expect((await get('/api/mijn-spellen')).status).toBe(405);

    // Met de bewaarde plek (token): zonder pincode.
    const seats = await post('/api/mijn-spellen', JSON.stringify({ seats: [{ code: welcome.code, token: welcome.token }, { code: 'ZZZZZ', token: 'z'.repeat(32) }] }));
    expect(seats.status).toBe(200);
    expect(JSON.parse(seats.body).games.map((g: { code: string }) => g.code)).toEqual([welcome.code]);
    expect(JSON.parse(seats.body).gone).toEqual(['ZZZZZ']);
    expect((await post('/api/mijn-spellen', JSON.stringify({ seats: 'onzin' }))).status).toBe(400);
    ws.close();
  });
});

describe('lopende spellen via http', () => {
  it('iedereen ziet de spellen die bezig zijn (geen wachtkamers), zonder tokens of pincodes', async () => {
    const { code } = await openRoom('Truus', { playerCount: null, turnSeconds: 86400, name: 'Kerst' }, true);
    const lobby = await createRoom('Wachter', { playerCount: 3 });
    const res = await get('/api/spellen');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { games } = JSON.parse(res.body) as { games: { code: string }[] };
    expect(games.find((g) => g.code === code)).toMatchObject({ code, title: 'Kerst', async: true, turn: 0, watchers: 0 });
    expect(games.some((g) => g.code === lobby)).toBe(false);
    expect(res.body).not.toMatch(/token|pin/);
    expect((await post('/api/spellen', '{}')).status).toBe(405);
  });
});

describe('limiet op kamersamenvattingen', () => {
  it('hooguit een handvol per IP-adres achter elkaar, daarna langzaam weer aangevuld', () => {
    const time = { now: 0 };
    const allow = createLookupLimiter({ burst: 3, perSecond: 0.5, now: () => time.now });
    expect([allow('a'), allow('a'), allow('a'), allow('a')]).toEqual([true, true, true, false]);
    expect(allow('b')).toBe(true); // ander adres
    time.now += 2000;
    expect(allow('a')).toBe(true);
    expect(allow('a')).toBe(false);
  });
});
