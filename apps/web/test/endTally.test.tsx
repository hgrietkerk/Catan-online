import { createGame, viewFor, type DevCardType, type GameState } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { startIntro } from '../src/components/OnlineScreen';
import { devCardTally, tallyText, WinnerDialog } from '../src/components/WinnerDialog';
import { computeStats } from '../src/game/stats';

const names = ['Anna', 'Bot Cas', 'Bram'];

/** Afgelopen spel: Bot Cas (1) won en kocht 4 kaarten (3 punten, 1 gespeelde ridder); Anna (0) kocht er één (geen punt). */
function finished(): GameState {
  const s = createGame({ playerCount: 3, seed: 'eind' });
  const cards = (types: DevCardType[]) => types.map((type) => ({ type, boughtOnTurn: 1 }));
  s.players[0]!.devCards = cards(['knight']);
  s.players[1]!.devCards = cards(['victoryPoint', 'victoryPoint', 'victoryPoint']);
  s.players[1]!.playedDevCards = ['knight'];
  s.phase = 'gameOver';
  s.winner = 1;
  return s;
}

describe('volgorde in het logboek', () => {
  it('de eerste regel zegt dat de volgorde geloot is en wie begint', () => {
    expect(startIntro(['Ada', 'Martijn', 'Bo', 'Cas'])).toBe('Spel gestart. Volgorde (geloot): Ada, Martijn, Bo, Cas. Ada begint.');
  });
});

describe('ontwikkelingskaarten in de eindstand', () => {
  it('per speler: hoeveel gekocht (gespeeld of nog in de hand) en hoeveel punten', () => {
    const view = viewFor(finished(), 0);
    expect(devCardTally(view)).toEqual([
      { player: 0, bought: 1, points: 0 },
      { player: 1, bought: 4, points: 3 },
    ]);
    // In de volgorde van de eindstand; wie niets kocht, valt weg.
    expect(devCardTally(view, [1, 2, 0]).map((t) => t.player)).toEqual([1, 0]);
    expect(tallyText({ player: 1, bought: 4, points: 3 })).toBe('4 gekocht, 3 punten');
    expect(tallyText({ player: 1, bought: 2, points: 1 })).toBe('2 gekocht, 1 punt');
    expect(tallyText({ player: 0, bought: 1, points: 0 })).toBe('1 gekocht, geen punt');
  });

  it('staat in het uitslagvenster, de winnaar eerst', () => {
    const view = viewFor(finished(), 0);
    const html = renderToStaticMarkup(
      <WinnerDialog view={view} names={names} me={0} stats={computeStats([], 3)} awards={[]} actions={null} onViewBoard={() => {}} />,
    );
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('Ontwikkelingskaarten Bot Cas 4 gekocht, 3 punten Anna 1 gekocht, geen punt');
    expect(text).not.toContain('Bram 0 gekocht');
  });

  it('niemand kocht er een: geen blok', () => {
    const s = finished();
    for (const p of s.players) {
      p.devCards = [];
      p.playedDevCards = [];
    }
    const html = renderToStaticMarkup(
      <WinnerDialog
        view={viewFor(s, 0)}
        names={names}
        me={0}
        stats={computeStats([], 3)}
        awards={[]}
        actions={null}
        onViewBoard={() => {}}
      />,
    );
    expect(html).not.toContain('Ontwikkelingskaarten');
  });
});
