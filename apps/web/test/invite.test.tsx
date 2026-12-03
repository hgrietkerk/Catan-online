import { DEFAULT_SETTINGS, type RoomPreview } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteScreen, inviteRules } from '../src/components/InviteScreen';

const preview = (settings: Partial<RoomPreview['settings']> = {}): RoomPreview => ({
  code: 'K7M2P',
  status: 'lobby',
  host: 'Hans Guido',
  players: [{ name: 'Hans Guido', bot: false }],
  settings: { ...DEFAULT_SETTINGS, ...settings },
});

describe('welkomstscherm van een uitnodiging', () => {
  it('vertelt in gewone zinnen hoe de host het spel heeft ingesteld', () => {
    expect(inviteRules(preview({ playerCount: 4, turnSeconds: 24 * 3600, chatFilter: false }))).toEqual([
      '👥 We spelen met 4 spelers (bots tellen mee).',
      '⏱ Iedereen heeft 24 uur per beurt. Je speelt op je gemak: je kunt Eiland sluiten en krijgt een seintje als je aan de beurt bent.',
      '💬 De chat is niet gecensureerd (volwassenenversie, 18+).',
      '🏆 Wie het eerst 10 punten heeft, wint.',
    ]);
    expect(inviteRules(preview({ turnSeconds: 120, victoryPoints: 12, discardLimit: 9, friendlyRobber: true }))).toEqual([
      '👥 We spelen met 2 tot 6 spelers; Hans Guido start het spel.',
      '⏱ Iedereen heeft 2 minuten per beurt; we spelen tegelijk online.',
      '💬 De chat is netjes: grove woorden worden sterretjes.',
      '🏆 Wie het eerst 12 punten heeft, wint; afleggen bij een 7 vanaf 10 kaarten; de rover is vriendelijk voor wie minder dan 3 punten heeft.',
    ]);
    expect(inviteRules(preview({ turnSeconds: null }))[1]).toBe('⏱ Er is geen tijdslimiet per beurt.');
  });

  it('laadt eerst de uitnodiging', () => {
    const html = renderToStaticMarkup(<InviteScreen code="K7M2P" onJoin={() => {}} onHome={() => {}} />);
    expect(html).toContain('Uitnodiging laden');
    expect(html).toContain('Eiland');
  });
});
