import { createGame } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, describeRules, HouseRules } from '../src/components/HouseRules';

describe('huisregels', () => {
  it('alleen het puntendoel en de grens voor afleggen; geen vriendelijke rover meer', () => {
    expect(DEFAULT_RULES).toEqual({ victoryPoints: 10, discardLimit: 7 });
    const fields = renderToStaticMarkup(<HouseRules value={DEFAULT_RULES} onChange={() => {}} />);
    expect(fields).toContain('Spel tot');
    expect(fields).toContain('Afleggen bij een 7 vanaf');
    expect(fields).not.toMatch(/rover|checkbox/i);
    const list = renderToStaticMarkup(<HouseRules value={DEFAULT_RULES} />);
    expect(list).not.toMatch(/rover/i);
  });

  it('in het spel: alleen wat afwijkt van de standaard', () => {
    expect(describeRules(createGame({ playerCount: 3, seed: 1 }).config)).toBeNull();
    expect(describeRules(createGame({ playerCount: 3, seed: 1, victoryPointsToWin: 12, discardLimit: 9 }).config)).toBe(
      'tot 12 punten · afleggen vanaf 10 kaarten',
    );
    // Een oud opgeslagen spel met de vroegere vriendelijke rover: daar zeggen we niets meer over.
    const old = { ...createGame({ playerCount: 3, seed: 1 }).config, friendlyRobber: true };
    expect(describeRules(old)).toBeNull();
  });
});
