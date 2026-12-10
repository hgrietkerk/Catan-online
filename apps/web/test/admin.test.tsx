import { ADMIN_ROOMS_PATH, type AdminRoom } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPanel, AdminRooms } from '../src/components/AdminPanel';
import { adminSummary, ago, fetchAdminRooms, loadAdminKey, saveAdminKey, stopAdminRoom, wantsAdmin } from '../src/online/admin';

// Eenvoudige localStorage voor de tests (vitest draait hier zonder browser).
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  },
});

const NOW = Date.UTC(2026, 11, 10, 12);
const HOUR = 3_600_000;

const room = (over: Partial<AdminRoom> = {}): AdminRoom => ({
  code: 'K7M2P',
  host: 'HG',
  status: 'playing',
  players: [
    { name: 'HG', bot: false, online: false, pin: false },
    { name: 'Bot Ada', bot: true, online: false, pin: false },
  ],
  watchers: 0,
  turn: 11,
  async: false,
  created: NOW - 30 * 24 * HOUR,
  at: NOW - 3 * 24 * HOUR,
  ...over,
});

beforeEach(() => store.clear());
afterEach(() => vi.unstubAllGlobals());

describe('beheer: teksten', () => {
  it('hoe lang geleden', () => {
    expect(ago(NOW - 20_000, NOW)).toBe('net');
    expect(ago(NOW - 5 * 60_000, NOW)).toBe('5 min geleden');
    expect(ago(NOW - 3 * HOUR, NOW)).toBe('3 uur geleden');
    expect(ago(NOW - 24 * HOUR, NOW)).toBe('1 dag geleden');
    expect(ago(NOW - 50 * HOUR, NOW)).toBe('2 dagen geleden');
    expect(ago(NOW + 1000, NOW)).toBe('net');
  });

  it('één regel per kamer: stand, soort spel, laatst actief, wie er online is en of er pincodes zijn', () => {
    expect(adminSummary(room(), NOW)).toBe('Beurt 11 · samen online · actief 3 dagen geleden · niemand online · zonder pincodes');
    expect(
      adminSummary(
        room({
          status: 'lobby',
          turn: null,
          async: true,
          watchers: 1,
          at: NOW - 2 * HOUR,
          players: [
            { name: 'Anna', bot: false, online: true, pin: true },
            { name: 'Bram', bot: false, online: false, pin: true },
          ],
        }),
        NOW,
      ),
    ).toBe('Wachtkamer · op je gemak · actief 2 uur geleden · 1 online · 1 kijker');
    expect(adminSummary(room({ turn: 0 }), NOW)).toMatch(/^Opbouwronde · /);
    expect(adminSummary(room({ status: 'finished' }), NOW)).toMatch(/^Afgelopen · /);
    // Alleen bots (iedereen uitgestapt): geen "zonder pincodes".
    expect(
      adminSummary(
        room({
          players: [{ name: 'Bot Bo', bot: true, online: false, pin: false }],
        }),
        NOW,
      ),
    ).not.toContain('pincodes');
  });

  it('?beheer in de link opent het inlogvak', () => {
    expect(wantsAdmin('?beheer')).toBe(true);
    expect(wantsAdmin('?kamer=K7M2P&beheer=1')).toBe(true);
    expect(wantsAdmin('?kamer=K7M2P')).toBe(false);
    expect(wantsAdmin('')).toBe(false);
  });
});

describe('beheer: praten met de server', () => {
  it('stuurt de sleutel als Bearer mee en vertaalt fouten', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ rooms: [room()] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await fetchAdminRooms('geheime-sleutel-123')).toEqual({
      rooms: [room()],
    });
    expect(fetch).toHaveBeenCalledWith(ADMIN_ROOMS_PATH, {
      headers: {
        authorization: 'Bearer geheime-sleutel-123',
        accept: 'application/json',
      },
    });
    for (const [status, problem] of [
      [401, 'wrong'],
      [429, 'locked'],
      [404, 'off'],
      [500, 'offline'],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status })),
      );
      expect(await fetchAdminRooms('x')).toEqual({ problem });
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('geen net'))),
    );
    expect(await fetchAdminRooms('x')).toEqual({ problem: 'offline' });
  });

  it('stoppen: DELETE op de kamer; een kamer die al weg is, is ook goed', async () => {
    const fetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await stopAdminRoom('sleutel', 'K7M2P')).toBe('stopped');
    expect(fetch).toHaveBeenCalledWith(`${ADMIN_ROOMS_PATH}/K7M2P`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer sleutel', accept: 'application/json' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"reason":"not-found"}', { status: 404 })),
    );
    expect(await stopAdminRoom('sleutel', 'K7M2P')).toBe('gone');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"reason":"off"}', { status: 404 })),
    );
    expect(await stopAdminRoom('sleutel', 'K7M2P')).toBe('off');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 })),
    );
    expect(await stopAdminRoom('sleutel', 'K7M2P')).toBe('wrong');
  });

  it('de sleutel blijft op dit apparaat tot je uitlogt', () => {
    expect(loadAdminKey()).toBe('');
    saveAdminKey('geheime-sleutel-123');
    expect(loadAdminKey()).toBe('geheime-sleutel-123');
    saveAdminKey(null);
    expect(loadAdminKey()).toBe('');
  });
});

describe('beheer op het startscherm', () => {
  it('onzichtbaar voor iedereen zonder sleutel of ?beheer', () => {
    expect(renderToStaticMarkup(<AdminPanel />)).toBe('');
  });

  it('met ?beheer: een inlogvak voor de beheersleutel', () => {
    vi.stubGlobal('location', { search: '?beheer' });
    const html = renderToStaticMarkup(<AdminPanel />);
    expect(html).toContain('<h2 id="admin-title">Beheer</h2>');
    expect(html).toContain('Beheersleutel');
    expect(html).toContain('type="password"');
    expect(html).toContain('Inloggen');
  });

  it('met een bewaarde sleutel: het beheerpaneel (de kamers komen daarna van de server)', () => {
    saveAdminKey('geheime-sleutel-123');
    const html = renderToStaticMarkup(<AdminPanel />);
    expect(html).toContain('Vernieuwen');
    expect(html).toContain('Uitloggen');
    expect(html).toContain('Alle kamers op de server, de laatst actieve eerst.');
    expect(html).not.toContain('Beheersleutel');
  });
});

describe('beheer: de lijst met kamers', () => {
  it('per kamer naam met code, de regel, spelers (bot/online) en een knop om te stoppen', () => {
    const html = renderToStaticMarkup(
      <AdminRooms
        rooms={[
          room(),
          room({ code: 'UVBJQ', title: 'Familie', host: 'Anna', players: [{ name: 'Anna', bot: false, online: true, pin: true }] }),
        ]}
        now={NOW}
        onStop={() => {}}
      />,
    );
    expect(html).toContain('<span class="room-name">Spel van HG</span><span class="code room-code-hint"> K7M2P</span>');
    expect(html).toContain('Beurt 11 · samen online · actief 3 dagen geleden · niemand online · zonder pincodes');
    expect(html).toContain('Bot Ada<span class="badge muted-badge">bot</span>');
    expect(html).toContain('Anna<span class="badge online-badge">online</span>');
    expect(html).toContain('aria-label="Spel van HG (K7M2P) stoppen"');
    expect(html).toContain('aria-label="Familie (UVBJQ) stoppen"');
    expect(html.match(/>Stoppen</g)).toHaveLength(2);
  });
});
