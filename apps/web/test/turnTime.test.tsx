import { TURN_SECONDS_STEPS } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { exactSeconds, formatTurnTime, nearestStep, TurnTimePicker } from '../src/components/TurnTimePicker';
import { turnTimeOptions } from '../src/game/settings';
import { isValidTurnSeconds } from '@catan-online/protocol';

describe('tijd per beurt: 1 minuut tot 24 uur', () => {
  it('leesbare tijden', () => {
    expect(formatTurnTime(null)).toBe('Geen limiet');
    expect(formatTurnTime(60)).toBe('1 minuut');
    expect(formatTurnTime(90)).toBe('1½ minuut');
    expect(formatTurnTime(120)).toBe('2 minuten');
    expect(formatTurnTime(45 * 60)).toBe('45 minuten');
    expect(formatTurnTime(3600)).toBe('1 uur');
    expect(formatTurnTime(7 * 3600 + 15 * 60)).toBe('7 uur 15 min');
    expect(formatTurnTime(24 * 3600)).toBe('24 uur');
  });

  it('de schuif springt naar de dichtstbijzijnde stap', () => {
    expect(TURN_SECONDS_STEPS[nearestStep(120)]).toBe(120);
    expect(TURN_SECONDS_STEPS[nearestStep(24 * 3600)]).toBe(24 * 3600);
    expect(TURN_SECONDS_STEPS[nearestStep(25 * 60)]).toBe(1800); // 25 min → 30 min
    expect(TURN_SECONDS_STEPS[nearestStep(7 * 3600)]).toBe(8 * 3600);
  });

  it('precies invullen: uren en minuten, begrensd op 1 minuut tot 24 uur', () => {
    expect(exactSeconds('0', '5')).toBe(300);
    expect(exactSeconds('7', '15')).toBe(7 * 3600 + 15 * 60);
    expect(exactSeconds('', '45')).toBe(45 * 60);
    expect(exactSeconds('0', '0')).toBe(60);
    expect(exactSeconds('30', '0')).toBe(24 * 3600);
    expect(exactSeconds('1.5', '')).toBe(5400);
    expect(exactSeconds('x', '1')).toBeNull();
    expect(exactSeconds('-1', '1')).toBeNull();
  });

  it('de host krijgt een schuif en invulvelden; anderen zien alleen de keuze', () => {
    const host = renderToStaticMarkup(<TurnTimePicker value={120} editable onChange={() => {}} />);
    expect(host).toContain('2 minuten');
    expect(host).toContain('Samen online');
    expect(host).toContain('type="range"');
    expect(host).toContain('aria-label="Uren per beurt"');
    expect(host).toContain('aria-label="Minuten per beurt"');

    const guest = renderToStaticMarkup(<TurnTimePicker value={12 * 3600} editable={false} onChange={() => {}} />);
    expect(guest).toContain('12 uur');
    expect(guest).toContain('Op je gemak');
    expect(guest).not.toContain('type="range"');

    const none = renderToStaticMarkup(<TurnTimePicker value={null} editable onChange={() => {}} />);
    expect(none).toContain('Geen limiet');
    expect(none).toContain('Zonder klok');
    expect(none).not.toContain('Samen online');
    expect(none).toMatch(/type="checkbox" checked=""/);
    expect(none).not.toContain('type="range"');
  });

  it('vanaf 10 minuten is het op je gemak', () => {
    expect(renderToStaticMarkup(<TurnTimePicker value={540} editable={false} onChange={() => {}} />)).toContain('Samen online');
    expect(renderToStaticMarkup(<TurnTimePicker value={600} editable={false} onChange={() => {}} />)).toContain('Op je gemak');
  });
});

describe('knoppen voor de tijd per beurt in de wachtkamer', () => {
  const labels = (current: number | null) => turnTimeOptions(current).map((o) => o.label);

  it('ook 12 en 24 uur, voor potjes op je gemak', () => {
    expect(labels(120)).toEqual(['1 min', '2 min', '5 min', '1 uur', '12 uur', '24 uur', 'Geen limiet']);
    // De server accepteert ze ook.
    for (const o of turnTimeOptions(120)) expect(isValidTurnSeconds(o.value)).toBe(true);
  });

  it('een eigen tijd staat op zijn plek tussen de vaste knoppen', () => {
    expect(labels(90)).toEqual(['1 min', '1½ minuut', '2 min', '5 min', '1 uur', '12 uur', '24 uur', 'Geen limiet']);
    expect(labels(4 * 3600)).toEqual(['1 min', '2 min', '5 min', '1 uur', '4 uur', '12 uur', '24 uur', 'Geen limiet']);
    expect(labels(20 * 3600)).toEqual(['1 min', '2 min', '5 min', '1 uur', '12 uur', '20 uur', '24 uur', 'Geen limiet']);
    expect(labels(null)).toHaveLength(7);
  });
});
