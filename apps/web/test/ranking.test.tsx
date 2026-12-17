import { RANKING_PATH, type RankingEntry, type RankingResult } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Ranking, RANKING_SHOWN, rankingHint, rankingPlaces } from '../src/components/Ranking';
import { fetchRanking } from '../src/online/ranking';

const entry = (name: string, rating: number, extra: Partial<RankingEntry> = {}): RankingEntry => ({
  name,
  rating,
  games: 5,
  wins: 2,
  at: 1,
  ...extra,
});

const ranking: RankingResult = {
  games: 7,
  players: [
    entry('Anna', 1040, { games: 6, wins: 4 }),
    entry('Ultra', 1030, { bot: 'ultra' }),
    entry('Bram', 1010, { games: 1, wins: 1 }),
    entry('Cem', 1010),
    entry('Dewi', 960),
  ],
};

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('ranglijst op het startscherm', () => {
  it('plekken: alleen spelers krijgen een nummer, gelijke score is gelijke plek', () => {
    expect(rankingPlaces(ranking.players)).toEqual([1, null, 2, 2, 4]);
  });

  it('in de kop: je eigen plek, anders wie er bovenaan staat', () => {
    expect(rankingHint(ranking, 'cem')).toBe('Jij staat 2e');
    expect(rankingHint(ranking, 'Anna')).toBe('Jij staat bovenaan');
    expect(rankingHint(ranking, 'Ultra')).toBe('Anna staat bovenaan');
    expect(rankingHint(ranking)).toBe('Anna staat bovenaan');
    expect(rankingHint({ games: 0, players: [] })).toBe('Nog geen potjes');
    expect(rankingHint(null)).toBe('');
  });

  it('dicht: alleen de kop', () => {
    const html = renderToStaticMarkup(<Ranking ranking={ranking} me="Bram" initialOpen={false} />);
    expect(html).toContain('aria-expanded="false"');
    expect(text(html)).toContain('Ranglijst Jij staat 2e');
    expect(html).not.toContain('ladder-list');
  });

  it('open: score, potjes en gewonnen; jij, bots en voorlopige scores herkenbaar', () => {
    const html = renderToStaticMarkup(<Ranking ranking={ranking} me="bram" initialOpen />);
    const t = text(html);
    expect(t).toContain('1 Anna 6 potjes · 4 gewonnen 1040');
    expect(t).toContain('· Bot ultra 5 potjes · 2 gewonnen 1030');
    expect(t).toContain('2 Bram jij voorlopig 1 potje · 1 gewonnen 1010');
    expect(html.match(/ladder-row is-me/g)).toHaveLength(1);
    expect(html.match(/ladder-row is-bot/g)).toHaveLength(1);
    expect(html).toContain('medal-1');
    expect(t).toContain('Hoe werkt de score?');
    expect(t).toContain('niet hoe vaak');
  });

  it('leeg: zegt dat er nog geen potjes zijn (of dat hij laadt)', () => {
    expect(text(renderToStaticMarkup(<Ranking ranking={{ games: 0, players: [] }} initialOpen />))).toContain('Nog geen afgelopen potjes');
    expect(text(renderToStaticMarkup(<Ranking ranking={null} initialOpen />))).toContain('De ranglijst wordt geladen');
  });

  it('veel spelers: eerst de bovenste tien, met een knop voor de rest', () => {
    const many: RankingResult = { games: 30, players: Array.from({ length: 14 }, (_, i) => entry(`Speler ${i + 1}`, 1100 - i)) };
    const html = renderToStaticMarkup(<Ranking ranking={many} initialOpen />);
    expect(html.match(/<li /g)).toHaveLength(RANKING_SHOWN);
    expect(text(html)).toContain('Toon iedereen (14)');
  });
});

describe('ranglijst ophalen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stuurt het wachtwoord van Nu bezig mee en geeft de lijst', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(ranking), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await fetchRanking('geheim-woord')).toEqual(ranking);
    expect(fetch).toHaveBeenCalledWith(RANKING_PATH, { headers: { accept: 'application/json', authorization: 'Bearer geheim-woord' } });
  });

  it('wachtwoord nodig of fout: dat zegt hij; een andere fout geeft niets', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'x', reason: 'needed' }), { status: 401 }));
    expect(await fetchRanking()).toEqual({ problem: 'needed' });
    vi.stubGlobal('fetch', async () => new Response('kapot', { status: 503 }));
    expect(await fetchRanking()).toBeNull();
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    expect(await fetchRanking()).toBeNull();
  });
});
