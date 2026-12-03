import { DEFAULT_SETTINGS, type RoomPreview } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteScreen } from '../src/components/InviteScreen';
import { settingPills } from '../src/game/settings';

const preview = (settings: Partial<RoomPreview['settings']> = {}): RoomPreview => ({
  code: 'K7M2P',
  status: 'lobby',
  host: 'Hans Guido',
  players: [{ name: 'Hans Guido', bot: false }],
  settings: { ...DEFAULT_SETTINGS, ...settings },
});

describe('welkomstscherm van een uitnodiging', () => {
  it('toont de instellingen van de host als korte pillen', () => {
    expect(settingPills(preview({ playerCount: 4, turnSeconds: 24 * 3600, chatFilter: false }).settings)).toEqual([
      '4 spelers',
      '24 uur per beurt',
      'Op je gemak',
      'Tot 10 punten',
      'Chat zonder filter (18+)',
    ]);
    expect(settingPills(preview({ turnSeconds: 120, victoryPoints: 12, discardLimit: 9, friendlyRobber: true }).settings)).toEqual([
      '2 tot 6 spelers',
      '2 minuten per beurt',
      'Tot 12 punten',
      'Nette chat',
      'Afleggen vanaf 10 kaarten',
      'Vriendelijke rover',
    ]);
    expect(settingPills(preview({ turnSeconds: null }).settings)[1]).toBe('Geen tijdslimiet');
  });

  it('laadt eerst de uitnodiging', () => {
    const html = renderToStaticMarkup(<InviteScreen code="K7M2P" onJoin={() => {}} onResume={() => {}} onHome={() => {}} />);
    expect(html).toContain('Uitnodiging laden');
    expect(html).toContain('Eiland');
  });
});
