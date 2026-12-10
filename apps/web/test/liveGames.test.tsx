import type { LiveGame } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveGames } from '../src/components/StartScreen';
import { fetchLiveGames, liveSummary } from '../src/online/liveGames';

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

describe('nu bezig: lopende spellen op het startscherm', () => {
  it('in één regel: beurt, wie aan zet is, soort spel en kijkers', () => {
    expect(liveSummary(game())).toBe('Beurt\u00a050 · Erik is aan zet · op je gemak');
    expect(liveSummary(game({ turn: 0, current: 0, async: false, watchers: 1 }))).toBe(
      'Opbouwronde · Hermen is aan zet · samen online · 1\u00a0kijker',
    );
    expect(liveSummary(game({ watchers: 3 }))).toContain('3\u00a0kijkers');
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
    const fetch = vi.fn(async () => new Response(JSON.stringify({ games: [game()] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await fetchLiveGames()).toEqual([game()]);
    expect(fetch).toHaveBeenCalledWith('/api/spellen', expect.anything());
    vi.stubGlobal('fetch', vi.fn(async () => new Response('kapot', { status: 500 })));
    expect(await fetchLiveGames()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await fetchLiveGames()).toBeNull();
  });
});
