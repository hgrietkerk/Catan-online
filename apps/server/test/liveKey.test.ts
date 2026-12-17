import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIVE_GAMES_PATH, RANKING_PATH, type ServerMessage } from '@catan-online/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';

const KEY = 'kijken-mag';

/** Nu bezig met een wachtwoord (`LIVE_GAMES_KEY`): alleen wie het heeft, ziet de lopende spellen. */
describe('nu bezig afgeschermd met een wachtwoord', () => {
  const apps: Record<'open' | 'dicht' | 'kort', ReturnType<typeof createApp>> = {} as never;
  const ports: Record<string, number> = {};

  beforeAll(async () => {
    const web = mkdtempSync(join(tmpdir(), 'eiland-nu-bezig-'));
    writeFileSync(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
    apps.open = createApp({ webDist: web, heartbeatMs: 60_000 });
    apps.dicht = createApp({ webDist: web, heartbeatMs: 60_000, liveGamesKey: `  ${KEY} ` });
    apps.kort = createApp({ webDist: web, heartbeatMs: 60_000, liveGamesKey: 'kijken' });
    for (const [name, app] of Object.entries(apps)) {
      await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
      ports[name] = (app.server.address() as AddressInfo).port;
    }
  });
  afterAll(async () => {
    for (const app of Object.values(apps)) await app.close();
  });

  const get = (which: keyof typeof apps, authorization?: string, path = LIVE_GAMES_PATH) =>
    new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
      const headers: Record<string, string> = authorization ? { authorization } : {};
      const req = request({ host: '127.0.0.1', port: ports[which], path, headers }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode!, body: JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end();
    });

  /** Een lopend spel van HG met een bot, via een echte WebSocket. */
  const startGame = async (which: keyof typeof apps) => {
    const ws = new WebSocket(`ws://127.0.0.1:${ports[which]}/ws`);
    const messages: ServerMessage[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'create', name: 'HG' }));
    for (let i = 0; i < 100 && !messages.some((m) => m.type === 'welcome'); i++) await new Promise((r) => setTimeout(r, 20));
    ws.send(JSON.stringify({ type: 'addBot' }));
    ws.send(JSON.stringify({ type: 'start' }));
    for (let i = 0; i < 100 && !messages.some((m) => m.type === 'room' && m.room.status === 'playing'); i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    return ws;
  };

  it('zonder wachtwoord op de server: voor iedereen te zien', async () => {
    const ws = await startGame('open');
    const res = await get('open');
    expect(res.status).toBe(200);
    expect(res.body.games).toEqual([expect.objectContaining({ host: 'HG' })]);
    ws.close();
  });

  it('met wachtwoord: zonder of met een fout wachtwoord niets, met het goede de spellen', async () => {
    const ws = await startGame('dicht');
    expect(await get('dicht')).toEqual({ status: 401, body: { error: 'Nu bezig is afgeschermd met een wachtwoord.', reason: 'needed' } });
    expect(await get('dicht', 'Bearer fout-fout')).toEqual({ status: 401, body: { error: 'Dat wachtwoord klopt niet.', reason: 'wrong' } });
    const ok = await get('dicht', `Bearer ${KEY}`);
    expect(ok.status).toBe(200);
    expect(ok.body.games).toEqual([expect.objectContaining({ host: 'HG' })]);
    ws.close();
  });

  it('de ranglijst: zonder wachtwoord op de server open, anders achter hetzelfde wachtwoord als Nu bezig', async () => {
    expect(await get('open', undefined, RANKING_PATH)).toEqual({ status: 200, body: { players: [], games: 0 } });
    expect((await get('dicht', undefined, RANKING_PATH)).body.reason).toBe('needed');
    expect((await get('dicht', 'Bearer fout-fout', RANKING_PATH)).body.reason).toBe('wrong');
    expect(await get('dicht', `Bearer ${KEY}`, RANKING_PATH)).toEqual({ status: 200, body: { players: [], games: 0 } });
    expect((await get('kort', undefined, RANKING_PATH)).status).toBe(404);
  });

  it('zonder wachtwoord vragen telt niet als foute poging (het startscherm vraagt het steeds op)', async () => {
    for (let i = 0; i < 40; i++) expect((await get('dicht')).status).toBe(401);
    expect((await get('dicht', `Bearer ${KEY}`)).status).toBe(200);
  });

  it('te veel foute pogingen: even dicht, ook voor het goede wachtwoord', async () => {
    let last = 0;
    for (let i = 0; i < 25 && last !== 429; i++) last = (await get('dicht', `Bearer gok-${i}-gok`)).status;
    expect(last).toBe(429);
    expect(await get('dicht', `Bearer ${KEY}`)).toEqual({
      status: 429,
      body: { error: 'Te veel foute pogingen. Probeer het over een minuut opnieuw.', reason: 'locked' },
    });
  });

  it('wachtwoord korter dan 8 tekens: Nu bezig staat voor iedereen uit (nooit per ongeluk open)', async () => {
    expect(await get('kort')).toEqual({ status: 404, body: { error: 'Nu bezig staat uit op deze server.', reason: 'off' } });
    expect((await get('kort', 'Bearer kijken')).status).toBe(404);
  });
});
