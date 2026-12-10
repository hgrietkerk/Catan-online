import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TurnBar } from '../src/components/GameTable';
import type { TurnStatus } from '../src/game/turnStatus';

const status = (over: Partial<TurnStatus> = {}): TurnStatus => ({
  actor: 1,
  mine: false,
  title: 'Bot Ada is aan zet',
  detail: 'Gooit de dobbelstenen',
  primary: null,
  waiting: '',
  ...over,
});

const bar = (flash: number, over: Partial<TurnStatus> = {}) =>
  renderToStaticMarkup(
    <TurnBar status={status(over)} names={['Hermen', 'Bot Ada']} timer={null} turnSeconds={null} me={0} flash={flash} onPrimary={null} />,
  );

describe('beurtwissel in de beurtbalk (niet meer op het bord)', () => {
  it('bij het openen geen animatie; bij elke wissel wisselt de klasse, zodat hij opnieuw begint', () => {
    expect(bar(0)).toContain('class="turnbar"');
    expect(bar(1)).toContain('class="turnbar flash-a"');
    expect(bar(2)).toContain('class="turnbar flash-b"');
    expect(bar(3)).toContain('class="turnbar flash-a"');
    expect(bar(1, { mine: true, title: 'Jij bent aan zet' })).toContain('class="turnbar mine flash-a"');
    expect(bar(1)).toContain('Bot Ada is aan zet');
  });

  it('de grote melding midden op het bord is weg; met minder beweging licht de balk niet op', () => {
    const table = readFileSync(new URL('../src/components/GameTable.tsx', import.meta.url), 'utf8');
    expect(table).not.toContain('turn-banner');
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    expect(css).not.toContain('.turn-banner');
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.turnbar\.flash-a,\s*\.turnbar\.flash-b,[^}]*animation: none/);
  });
});
