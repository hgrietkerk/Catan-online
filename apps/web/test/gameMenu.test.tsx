import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameMenu, type MenuItem } from '../src/components/GameMenu';

const items: MenuItem[] = [
  { label: 'Spelers', icon: '👥', open: true, onSelect: () => {} },
  { label: 'Gesprek', icon: '🎙️', open: false, onSelect: () => {} },
  { label: 'Logboek', icon: '📜', open: false, onSelect: () => {} },
];

describe('menu in de kopbalk', () => {
  const home = { label: 'Naar startscherm', onClick: () => {} };

  it('dicht: alleen de knop Menu', () => {
    const html = renderToStaticMarkup(<GameMenu items={items} leave={home} />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('>Menu<');
    expect(html).not.toContain('Spelers');
    expect(html).not.toContain('Naar startscherm');
  });

  it('open: zijlade-onderdelen (met wat al open staat) en onderaan Naar startscherm', () => {
    const html = renderToStaticMarkup(<GameMenu items={items} leave={home} defaultOpen />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*Spelers.*>open</);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('Gesprek');
    expect(html).toContain('Logboek');
    expect(html).toContain('<button type="button" class="menu-leave">Naar startscherm</button>');
    // Staat als laatste; zonder host-keuze geen "Spel stoppen".
    expect(html.lastIndexOf('Logboek')).toBeLessThan(html.indexOf('Naar startscherm'));
    expect(html).not.toContain('menu-end');
  });

  it('de host ziet klein onder de knop: Spel stoppen voor iedereen', () => {
    const html = renderToStaticMarkup(
      <GameMenu items={items} leave={home} end={{ label: 'Spel stoppen voor iedereen', onClick: () => {} }} defaultOpen />,
    );
    expect(html).toContain('<button type="button" class="menu-end">Spel stoppen voor iedereen</button>');
    expect(html.indexOf('Naar startscherm')).toBeLessThan(html.indexOf('Spel stoppen'));
  });

  it('aan één scherm: extra instelling boven Nieuw spel', () => {
    const html = renderToStaticMarkup(
      <GameMenu
        items={items.filter((i) => i.label !== 'Gesprek')}
        extra={
          <label className="menu-check">
            <input type="checkbox" /> Handen afschermen
          </label>
        }
        leave={{ label: 'Nieuw spel', onClick: () => {} }}
        defaultOpen
      />,
    );
    expect(html).not.toContain('Gesprek');
    expect(html).toContain('class="menu-extra"');
    expect(html.indexOf('Handen afschermen')).toBeLessThan(html.indexOf('Nieuw spel'));
  });
});
