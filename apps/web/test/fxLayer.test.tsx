import { createGame } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FxLayer } from '../src/components/FxLayer';

describe('effectenlaag', () => {
  it('een canvas over het scherm, buiten bereik van de muis, met de eigen grondstoficonen voor de kaarten', () => {
    const s = createGame({ playerCount: 4, seed: 'laag' });
    const html = renderToStaticMarkup(<FxLayer events={[]} board={s} me={0} stage={{ current: null }} />);
    expect(html).toContain('<canvas class="fx-layer" aria-hidden="true"></canvas>');
    expect(html.split('data-resource=').length - 1).toBe(5);
  });
});
