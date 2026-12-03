import { adviseAction, createGame, type Advice } from '@catan-online/engine';
import { DEFAULT_SETTINGS } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { AdvicePanel, adviceTip } from '../src/components/AdvicePanel';
import { Board } from '../src/components/Board';
import { settingPills } from '../src/game/settings';
import { newHotseatGame } from '../src/game/useHotseatGame';

const advice: Advice = {
  action: { type: 'buildCity', vertex: 12 },
  title: 'Bouw een stad bij 8 graan en 5 erts.',
  reasons: ['Een stad is 2 punten (een dorp 1) en levert dubbel op.', 'Steden eerst: zo kom je het snelst aan punten.'],
  plan: 'Je spaart voor een dorp: je mist nog 1 hout.',
};

const panel = (props: Partial<Parameters<typeof AdvicePanel>[0]> = {}) =>
  renderToStaticMarkup(<AdvicePanel advice={advice} hidden={false} onToggle={() => {}} onDo={() => {}} {...props} />);

describe('trainingsmodus: advies van de ultra-bot', () => {
  it('toont wat te doen, waarom, het plan en de knop Doe dit', () => {
    const html = panel();
    expect(html).toContain('De ultra-bot zou dit doen');
    expect(html).toContain('Bouw een stad bij 8 graan en 5 erts.');
    expect(html).toContain('<li>Steden eerst: zo kom je het snelst aan punten.</li>');
    expect(html).toContain('Je spaart voor een dorp: je mist nog 1 hout.');
    expect(html).toContain('>Doe dit</button>');
    expect(html).toContain('>Verbergen</button>');
  });

  it('zonder zet (wachten) geen knop Doe dit; ingeklapt alleen een knopje', () => {
    expect(panel({ onDo: null })).not.toContain('Doe dit');
    const hidden = panel({ hidden: true });
    expect(hidden).toContain('Advies tonen');
    expect(hidden).not.toContain('Bouw een stad');
  });

  it('groot scherm: zwevend zoals de chat, met greep, hoekje en inklapknop', () => {
    const html = panel({ floating: true });
    expect(html.startsWith('<section class="advice panel floating"')).toBe(true);
    expect(html).toContain('aria-label="Advies verplaatsen"');
    expect(html).toContain('aria-label="Advies breder of smaller maken"');
    expect(html).toContain('aria-label="Advies verbergen"');
    expect(html).not.toContain('Advies terug op zijn plek');
    expect(html).toContain('<li>Steden eerst: zo kom je het snelst aan punten.</li>');
    expect(html).toContain('>Doe dit</button>');
    // Niet zwevend (telefoon): niets te verslepen.
    expect(panel()).not.toContain('Advies verplaatsen');
  });

  describe('onthouden plek', () => {
    afterEach(() => {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    });

    it('staat waar je hem neerzette, met een knop om terug te zetten; ingeklapt op dezelfde plek', () => {
      const store = new Map([['eiland.adviceLayout', JSON.stringify({ x: 0, y: 1, w: 360, h: null })]]);
      (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      };
      const html = panel({ floating: true });
      expect(html).toContain('width:360px');
      expect(html).toContain('right:auto');
      expect(html).toContain('aria-label="Advies terug op zijn plek"');
      const pill = panel({ floating: true, hidden: true });
      expect(pill).toContain('class="advice-show floating"');
      expect(pill).toContain('translate(0%, -100%)');
      expect(pill).not.toContain('width:360px');
      // Op de telefoon telt de bewaarde plek niet.
      expect(panel()).not.toContain('width:360px');
    });
  });

  it('wijst de plek aan op het bord', () => {
    expect(adviceTip(advice)).toEqual({ vertex: 12 });
    expect(adviceTip({ ...advice, action: { type: 'placeRoad', edge: 3 } })).toEqual({ edge: 3 });
    expect(adviceTip({ ...advice, action: { type: 'moveRobber', hex: 7 } })).toEqual({ hex: 7 });
    expect(adviceTip({ ...advice, action: { type: 'endTurn' } })).toBeNull();
    expect(adviceTip(null)).toBeNull();

    const state = createGame({ playerCount: 4, seed: 'tip' });
    const empty = { vertices: new Set<number>(), edges: new Set<number>(), hexes: new Set<number>() };
    const board = (tip: Parameters<typeof Board>[0]['tip']) =>
      renderToStaticMarkup(<Board state={state} highlights={empty} tip={tip} onVertex={() => {}} onEdge={() => {}} onHex={() => {}} />);
    expect(board({ vertex: 12 })).toContain('data-tip-vertex="12"');
    expect(board({ edge: 3 })).toContain('data-tip-edge="3"');
    expect(board({ hex: 7 })).toContain('data-tip-hex="7"');
    expect(board(null)).not.toContain('data-tip');
  });

  it('is een kamerinstelling, standaard uit, en staat dan in de pillen', () => {
    expect(DEFAULT_SETTINGS.training).toBe(false);
    expect(settingPills(DEFAULT_SETTINGS)).not.toContain('Training: advies van de ultra-bot');
    expect(settingPills({ ...DEFAULT_SETTINGS, training: true })).toContain('Training: advies van de ultra-bot');
  });

  it('aan één scherm: training hoort bij het spel, niet bij de spelregels', () => {
    const game = newHotseatGame(['Anna', 'Bram', 'Cem'], 'seed', { victoryPointsToWin: 8, training: true });
    expect(game.training).toBe(true);
    expect(game.state.config).not.toHaveProperty('training');
    expect(newHotseatGame(['Anna', 'Bram', 'Cem'], 'seed').training).toBeUndefined();
    // Het advies werkt ook in de browser (dezelfde engine).
    expect(adviseAction(game.state, 0, ['Anna', 'Bram', 'Cem'])?.title).toMatch(/^Zet je eerste dorp bij /);
  });
});
