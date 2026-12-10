import type { LiveGame } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveGames, LiveLocked } from '../src/components/StartScreen';
import { activityTime, activityTitle, fetchLiveGames, liveSummary } from '../src/online/liveGames';

const noop = () => {};

const game = (over: Partial<LiveGame> = {}): LiveGame => ({
  code: 'K7M2P',
  players: [
    { name: 'Hermen', bot: false, points: 6 },
    { name: 'Erik', bot: false, points: 3 },
    { name: 'Bot Bo', bot: true, points: 4 },
  ],
  current: 1,
  turn: 50,
  async: true,
  watchers: 0,
  at: 0,
  ...over,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Lokale tijd: woensdag 10 december 2026, 14:00.
const NOW = new Date(2026, 11, 10, 14, 0).getTime();
const local = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).getTime();

describe('nu bezig: lopende spellen op het startscherm', () => {
  it('laatst actief met datum en tijd: vandaag, gisteren, anders de datum (met jaartal als het een ander jaar was)', () => {
    expect(activityTime(local(2026, 12, 10, 9, 5), NOW)).toBe('vandaag 09:05');
    expect(activityTime(local(2026, 12, 10, 0, 1), NOW)).toBe('vandaag 00:01');
    expect(activityTime(local(2026, 12, 9, 23, 59), NOW)).toBe('gisteren 23:59');
    expect(activityTime(local(2026, 12, 8, 14, 32), NOW)).toBe('8 dec 14:32');
    expect(activityTime(local(2026, 3, 1, 7, 0), NOW)).toBe('1 mrt 07:00');
    expect(activityTime(local(2025, 12, 28, 20, 15), NOW)).toBe('28 dec 2025 20:15');
    // Klok van de server een tikje voor: gewoon vandaag.
    expect(activityTime(NOW + 60_000, NOW)).toBe('vandaag 14:01');
    expect(activityTitle(local(2026, 12, 8, 14, 32))).toBe('dinsdag 8 december 2026 om 14:32');
  });

  it('in één regel: beurt, wie aan zet is, soort spel en kijkers', () => {
    expect(liveSummary(game())).toBe('Beurt\u00a050 · Erik is aan zet · op je gemak');
    expect(liveSummary(game({ turn: 0, current: 0, async: false, watchers: 1 }))).toBe(
      'Opbouwronde · Hermen is aan zet · samen online · 1\u00a0kijker',
    );
    expect(liveSummary(game({ watchers: 3 }))).toContain('3\u00a0kijkers');
  });

  it('per spel wanneer er voor het laatst iets gebeurde, met de volledige datum bij aanwijzen', () => {
    const at = local(2026, 12, 8, 14, 32);
    const html = renderToStaticMarkup(<LiveGames games={[game({ host: 'Hans', at })]} sessions={[]} onOnline={noop} now={NOW} />);
    expect(html).toContain(
      `<span class="live-when">Laatst actief <time dateTime="${new Date(at).toISOString()}" title="dinsdag 8 december 2026 om 14:32">8 dec 14:32</time></span>`,
    );
  });

  it('per spel de naam (nooit de code), de spelers met punten (wie aan zet is vet) en Meekijken', () => {
    const html = renderToStaticMarkup(
      <LiveGames
        games={[game({ title: 'Familie', host: 'Hermen' }), game({ code: 'ABCDE', host: 'Hans Guido' })]}
        sessions={[]}
        onOnline={noop}
      />,
    );
    expect(html).toContain('Nu bezig');
    expect(html).toContain('niemands kaarten');
    expect(html).toContain('<span class="room-name">Familie</span>');
    expect(html).toContain('<span class="room-name">Spel van Hans Guido</span>');
    expect(html).not.toContain('ABCDE');
    expect(html).not.toContain('K7M2P');
    expect(html).toContain('Hermen<span class="live-points">6 ★</span>');
    expect(html).toMatch(/<li class="is-current">[^]*?Erik/);
    expect(html).toContain('Bot Bo<span class="badge muted-badge">bot</span>');
    expect(html).toContain('aria-label="Meekijken in Familie"');
    expect(html).toContain('aria-label="Meekijken in het spel van Hans Guido"');
  });

  it('twee spellen van dezelfde host zonder eigen naam: de code klein erachter', () => {
    const html = renderToStaticMarkup(
      <LiveGames games={[game({ host: 'Hans' }), game({ code: 'ABCDE', host: 'Hans' })]} sessions={[]} onOnline={noop} />,
    );
    expect(html).toContain('<span class="room-name">Spel van Hans</span><span class="code room-code-hint"> K7M2P</span>');
    expect(html).toContain('<span class="room-name">Spel van Hans</span><span class="code room-code-hint"> ABCDE</span>');
    expect(html).toContain('aria-label="Meekijken in het spel van Hans (ABCDE)"');
  });

  it('in je eigen spel: Verder spelen in plaats van Meekijken', () => {
    const html = renderToStaticMarkup(
      <LiveGames games={[game({ title: 'Familie' })]} sessions={[{ code: 'K7M2P', token: 't'.repeat(24) }]} onOnline={noop} />,
    );
    expect(html).toContain('>Verder spelen<');
    expect(html).not.toContain('>Meekijken<');
  });

  it('niets bezig: geen blok', () => {
    expect(renderToStaticMarkup(<LiveGames games={[]} sessions={[]} onOnline={noop} />)).toBe('');
  });

  it('ophalen bij de server; bij een fout blijft het vorige overzicht staan', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ games: [game()] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await fetchLiveGames()).toEqual({ games: [game()] });
    expect(fetch).toHaveBeenCalledWith('/api/spellen', expect.anything());
    expect(fetch.mock.calls[0]![1]!.headers).toEqual({ accept: 'application/json' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('kapot', { status: 500 })));
    expect(await fetchLiveGames()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await fetchLiveGames()).toBeNull();
  });
});

describe('nu bezig met een wachtwoord', () => {
  const answer = (status: number, body: unknown) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));

  it('het wachtwoord gaat mee als Bearer; de server zegt waarom het niet lukt', async () => {
    const ok = answer(200, { games: [game()] });
    vi.stubGlobal('fetch', ok);
    expect(await fetchLiveGames('kijken-mag')).toEqual({ games: [game()] });
    expect(ok.mock.calls[0]![1]!.headers).toEqual({ accept: 'application/json', authorization: 'Bearer kijken-mag' });
    vi.stubGlobal('fetch', answer(401, { error: '…', reason: 'needed' }));
    expect(await fetchLiveGames()).toEqual({ problem: 'needed' });
    vi.stubGlobal('fetch', answer(401, { error: '…', reason: 'wrong' }));
    expect(await fetchLiveGames('fout-fout')).toEqual({ problem: 'wrong' });
    vi.stubGlobal('fetch', answer(429, { error: '…', reason: 'locked' }));
    expect(await fetchLiveGames('kijken-mag')).toEqual({ problem: 'locked' });
    vi.stubGlobal('fetch', answer(404, { error: '…', reason: 'off' }));
    expect(await fetchLiveGames()).toEqual({ problem: 'off' });
    // Een 404 zonder reden (bijv. een oude server): gewoon een fout.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Niet gevonden', { status: 404 })));
    expect(await fetchLiveGames()).toBeNull();
  });

  it('op slot: alleen een ingeklapte kop, geen spellen en nog geen wachtwoordveld', () => {
    const html = renderToStaticMarkup(<LiveGames games={[game({ title: 'Familie' })]} access="locked" sessions={[]} onOnline={noop} />);
    expect(html).toContain('Nu bezig');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Met wachtwoord');
    expect(html).not.toContain('Familie');
    expect(html).not.toContain('Meekijken');
    expect(html).not.toContain('type="password"');
  });

  it('uitgeklapt: het wachtwoordveld met uitleg', () => {
    const html = renderToStaticMarkup(<LiveLocked initialOpen />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('Inklappen');
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain('>Openen<');
    expect(html).toContain('Meekijken met de link van een speler kan altijd.');
  });

  it('geopend met het wachtwoord: de spellen met Op slot; ook als er niets loopt', () => {
    const html = renderToStaticMarkup(<LiveGames games={[game({ title: 'Familie' })]} unlocked onLock={noop} sessions={[]} onOnline={noop} />);
    expect(html).toContain('Familie');
    expect(html).toContain('Op slot');
    const empty = renderToStaticMarkup(<LiveGames games={[]} unlocked onLock={noop} sessions={[]} onOnline={noop} />);
    expect(empty).toContain('Er is nu geen spel bezig.');
    expect(empty).toContain('Op slot');
    // Zonder wachtwoord op de server: geen Op slot.
    expect(renderToStaticMarkup(<LiveGames games={[game()]} sessions={[]} onOnline={noop} />)).not.toContain('Op slot');
  });

  it('wachtwoord op de server te kort: Nu bezig staat uit, geen blok', () => {
    expect(renderToStaticMarkup(<LiveGames games={[]} access="off" sessions={[]} onOnline={noop} />)).toBe('');
  });
});
