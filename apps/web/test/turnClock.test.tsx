import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClockNotes, expiryHint, formatElapsed, pausedText, showsPausedClock, TurnClock, waitedMs } from '../src/components/TurnClock';

const names = ['Anna', 'Bram', 'Cem'];
const text = (html: string) => html.replace(/<[^>]+>/g, '');

describe('beurtklok in het spel', () => {
  it('bij afleggen of een ruilvoorstel: hoe lang wie aan de beurt is al wacht (tikt mee)', () => {
    const now = 1_000_000;
    // Termijn van 2 minuten, nog 1 minuut over: er wordt al 1:00 gewacht.
    const discard = { deadline: now + 60_000, waitingFor: [1, 2], kind: 'discard' as const, span: 120_000, paused: { player: 0, left: 80_000 } };
    expect(pausedText(discard, names, 0, now)).toBe('⏱ Je wacht nu 1:00 tot iedereen heeft afgelegd.');
    expect(pausedText(discard, names, 1, now)).toBe('⏱ Anna wacht nu 1:00 tot iedereen heeft afgelegd.');
    const trade = { ...discard, kind: 'trade' as const, waitingFor: [1] };
    expect(pausedText(trade, names, 0, now + 12_000)).toBe('⏱ Je wacht nu 1:12 op de antwoorden op je ruilvoorstel.');
    expect(pausedText(trade, names, 1, now)).toBe('⏱ Anna wacht nu 1:00 op jouw antwoord op het ruilvoorstel.');
    expect(pausedText(trade, names, 2, now)).toBe('⏱ Anna wacht nu 1:00 op de antwoorden op het ruilvoorstel.');
    expect(pausedText(trade, names, null, now)).toBe('⏱ Anna wacht nu 1:00 op de antwoorden op het ruilvoorstel.');
    expect(pausedText({ ...trade, paused: null }, names, 0, now)).toBeNull();
  });

  it('de wachttijd: minuten en seconden, vanaf een uur ook uren', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(45.9)).toBe('0:45');
    expect(formatElapsed(192)).toBe('3:12');
    expect(formatElapsed(3600 + 5 * 60 + 12)).toBe('1:05:12');
    expect(formatElapsed(-3)).toBe('0:00');
    const timer = { deadline: 10_000, waitingFor: [1], kind: 'trade' as const, span: 8_000, paused: { player: 0, left: 1 } };
    expect(waitedMs(timer, 5_000)).toBe(3_000);
    expect(waitedMs(timer, 0)).toBe(0); // nooit negatief
    expect(waitedMs({ ...timer, span: undefined }, 5_000)).toBe(0);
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
    // Termijn van 60 s, nog 30 s: Anna wacht al 0:30 (Bram moet antwoorden).
    expect(text(renderToStaticMarkup(<ClockNotes timer={timer} names={names} me={1} total={3600} />))).toMatch(
      /^⏱ Anna wacht nu 0:(29|30|31) op jouw antwoord op het ruilvoorstel\.$/,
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
    // De termijn van 24 uur loopt nog 18 u 08 m: Anna wacht al 5 u 52 m.
    const note = text(renderToStaticMarkup(<ClockNotes timer={trade} names={names} me={0} total={24 * 3600} actor={0} />));
    expect(note).toMatch(/^⏱ Je wacht nu 5:51:5\d op de antwoorden op je ruilvoorstel\.$/);
    // Geen "staat stil" en geen tijdstip meer: dat staat al in de beurtbalk.
    expect(note).not.toContain('staat stil');
    expect(note).not.toContain('tot ');
    // Bram moet antwoorden: hij ziet zijn eigen termijn in de balk, en hoe lang Anna al wacht in de tekst eronder.
    expect(text(renderToStaticMarkup(<TurnClock timer={trade} me={1} total={24 * 3600} actor={0} />))).toContain('18 u 08 m');
    expect(text(renderToStaticMarkup(<ClockNotes timer={trade} names={names} me={1} total={24 * 3600} actor={0} />))).toMatch(
      /^⏱ Anna wacht nu 5:51:5\d op jouw antwoord op het ruilvoorstel\.$/,
    );
  });

  it('samen online: de tijd in de tekst is een strakke klok, de beurtbalk toont de stilstaande beurtklok', () => {
    const now = Date.now();
    const trade = { deadline: now + 30_000, waitingFor: [1], kind: 'trade' as const, span: 60_000, paused: { player: 0, left: 80_000 } };
    const html = renderToStaticMarkup(<ClockNotes timer={trade} names={names} me={2} total={120} actor={0} />);
    expect(html).toMatch(/<strong class="clock-waited">0:(29|30|31)<\/strong>/);
    expect(text(html)).toContain('Anna wacht nu');
    const bar = text(renderToStaticMarkup(<TurnClock timer={trade} me={0} total={120} actor={0} />));
    expect(bar).toContain('⏸ 1:20');
  });
});
