import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClockNotes, expiryHint, pausedText, TurnClock } from '../src/components/TurnClock';

const names = ['Anna', 'Bram', 'Cem'];
const text = (html: string) => html.replace(/<[^>]+>/g, '');

describe('beurtklok in het spel', () => {
  it('bij afleggen of een ruilvoorstel: de klok van wie aan de beurt is staat stil', () => {
    const discard = { deadline: Date.now() + 60_000, waitingFor: [1, 2], kind: 'discard' as const, span: 120_000, paused: { player: 0, left: 80_000 } };
    expect(pausedText(discard, names, 0)).toBe('⏸ Jouw beurtklok staat stil (nog 1:20) tot iedereen heeft afgelegd.');
    expect(pausedText(discard, names, 1)).toBe('⏸ De beurtklok van Anna staat stil (nog 1:20) tot iedereen heeft afgelegd.');
    const trade = { ...discard, kind: 'trade' as const, waitingFor: [1] };
    expect(pausedText(trade, names, 0)).toBe('⏸ Jouw beurtklok staat stil (nog 1:20) tot er op je ruilvoorstel is geantwoord.');
    expect(pausedText({ ...trade, paused: null }, names, 0)).toBeNull();
  });

  it('zegt wat er gebeurt als jouw tijd op is', () => {
    expect(expiryHint('turn')).toContain('maakt een bot je beurt af');
    expect(expiryHint(undefined)).toContain('maakt een bot je beurt af');
    expect(expiryHint('discard')).toContain('legt een bot kaarten voor je af');
    expect(expiryHint('trade')).toContain('geldt je antwoord als nee');
    expect(expiryHint('build')).toContain('klaar met bouwen');
  });

  it('gebruikt de lengte van deze termijn voor de balk, en meldt een stilstaande klok', () => {
    const timer = { deadline: Date.now() + 30_000, waitingFor: [1], kind: 'trade' as const, span: 60_000, paused: { player: 0, left: 40_000 } };
    const html = renderToStaticMarkup(<TurnClock timer={timer} me={1} total={3600} />);
    expect(text(html)).toContain('0:30');
    expect(text(html)).toContain('tot ');
    expect(text(renderToStaticMarkup(<ClockNotes timer={timer} names={names} me={1} total={3600} />))).toContain(
      'De beurtklok van Anna staat stil (nog 0:40)',
    );
    const width = Number(/width:(\d+(?:\.\d+)?)%/.exec(html)![1]);
    expect(width).toBeGreaterThan(45);
    expect(width).toBeLessThanOrEqual(50);
  });
});
