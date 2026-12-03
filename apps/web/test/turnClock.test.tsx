import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClockNotes, expiryHint, formatUntil, pausedText, showsPausedClock, TurnClock } from '../src/components/TurnClock';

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

  it('wacht wie aan zet is op antwoord: de beurtbalk toont diens stilstaande klok, niet de termijn van de anderen', () => {
    // Anna (0) is aan zet en wacht 22 u 17 m op haar klok; Bram en Cem hebben nog 18 u 08 m om te antwoorden.
    const hours = 3600_000;
    const now = Date.now();
    const trade = {
      deadline: now + 18 * hours + 8 * 60_000 + 500,
      waitingFor: [1, 2],
      kind: 'trade' as const,
      span: 24 * hours,
      paused: { player: 0, left: 22 * hours + 17 * 60_000 },
    };
    expect(showsPausedClock(trade, 0, 0)).toBe(true); // Anna zelf
    expect(showsPausedClock(trade, 0, null)).toBe(true); // meekijker
    expect(showsPausedClock(trade, 0, 1)).toBe(false); // Bram moet antwoorden: hij houdt zijn termijn
    expect(showsPausedClock(trade, 1, 0)).toBe(false); // de balk gaat niet over Anna
    expect(showsPausedClock({ ...trade, paused: null }, 0, 0)).toBe(false);
    // Afleggen: moet Anna zelf ook afleggen, dan telt haar termijn om af te leggen.
    expect(showsPausedClock({ ...trade, kind: 'discard', waitingFor: [0, 2] }, 0, 1)).toBe(false);

    const bar = text(renderToStaticMarkup(<TurnClock timer={trade} me={0} total={24 * 3600} actor={0} />));
    expect(bar).toContain('⏸ 22 u 17 m');
    expect(bar).toContain('staat stil');
    expect(bar).not.toContain('18 u');
    const note = text(renderToStaticMarkup(<ClockNotes timer={trade} names={names} me={0} total={24 * 3600} actor={0} />));
    expect(note).toBe(
      `⏸ Jouw beurtklok staat stil tot er op je ruilvoorstel is geantwoord. De anderen kunnen antwoorden tot ${formatUntil(trade.deadline)}.`,
    );
    // Bram moet antwoorden: hij ziet zijn eigen termijn in de balk, en Anna's klok in de tekst eronder.
    expect(text(renderToStaticMarkup(<TurnClock timer={trade} me={1} total={24 * 3600} actor={0} />))).toContain('18 u 08 m');
    expect(text(renderToStaticMarkup(<ClockNotes timer={trade} names={names} me={1} total={24 * 3600} actor={0} />))).toContain(
      'De beurtklok van Anna staat stil (nog 22 u 17 m)',
    );
  });

  it('samen online: hoeveel tijd de anderen nog hebben om te antwoorden of af te leggen', () => {
    const now = Date.now();
    const trade = { deadline: now + 30_000, waitingFor: [1], kind: 'trade' as const, span: 60_000, paused: { player: 0, left: 80_000 } };
    expect(pausedText(trade, names, 0, { total: 120, now })).toBe(
      '⏸ Jouw beurtklok staat stil tot er op je ruilvoorstel is geantwoord. De anderen hebben nog 0:30 om te antwoorden.',
    );
    expect(pausedText(trade, names, 2, { total: 120, now })).toBe(
      '⏸ De beurtklok van Anna staat stil tot er op het ruilvoorstel is geantwoord. Nog 0:30 om te antwoorden.',
    );
    expect(pausedText({ ...trade, kind: 'discard' }, names, 0, { total: 120, now })).toBe(
      '⏸ Jouw beurtklok staat stil tot iedereen heeft afgelegd. Nog 0:30 om af te leggen.',
    );
    const bar = text(renderToStaticMarkup(<TurnClock timer={trade} me={0} total={120} actor={0} />));
    expect(bar).toContain('⏸ 1:20');
  });
});
