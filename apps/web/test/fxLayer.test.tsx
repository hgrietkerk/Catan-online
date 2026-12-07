import { createGame } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FxLayer, handPoint } from '../src/components/FxLayer';

describe('effectenlaag', () => {
  it('een canvas over het scherm, buiten bereik van de muis, met de eigen grondstoficonen voor de kaarten', () => {
    const s = createGame({ playerCount: 4, seed: 'laag' });
    const html = renderToStaticMarkup(<FxLayer events={[]} board={s} me={0} stage={{ current: null }} />);
    expect(html).toContain('<canvas class="fx-layer" aria-hidden="true"></canvas>');
    expect(html.split('data-resource=').length - 1).toBe(5);
  });

  it('jouw kaarten vliegen naar de kaart van die grondstof in je hand, niet naar het midden van de balk', () => {
    const dock = { left: 12, top: 800, width: 1300, height: 90 };
    const hand = { left: 150, top: 810, width: 230, height: 72 };
    const wood = { left: 155, top: 818, width: 100, height: 64 };
    expect(handPoint(wood, hand, dock)).toEqual({ x: 205, y: 850 });
    // Op de telefoon schuift de hand: een kaart buiten beeld wordt de rand van het zichtbare deel.
    expect(handPoint({ ...wood, left: 500 }, hand, dock)).toEqual({ x: 380, y: 850 });
    // Geen kaart (nog) te zien: links in de hand, waar de kaarten liggen.
    expect(handPoint(null, hand, dock)).toEqual({ x: 210, y: 846 });
    expect(handPoint(null, null, dock)).toEqual({ x: 662, y: 845 });
    expect(handPoint(null, { ...hand, width: 0 }, null)).toBeNull();
  });
});
