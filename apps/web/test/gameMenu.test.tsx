import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameMenu, type MenuItem } from '../src/components/GameMenu';

const items: MenuItem[] = [
  { label: 'Spelers', icon: '👥', open: true, onSelect: () => {} },
  { label: 'Gesprek', icon: '🎙️', open: false, onSelect: () => {} },
  { label: 'Logboek', icon: '📜', open: false, onSelect: () => {} },
];

describe('menu in de kopbalk', () => {
  it('dicht: alleen de knop Menu', () => {
    const html = renderToStaticMarkup(<GameMenu items={items} leave={{ label: 'Verlaten', onClick: () => {} }} />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('>Menu<');
    expect(html).not.toContain('Spelers');
    expect(html).not.toContain('Verlaten');
  });

  it('open: zijlade-onderdelen (met wat al open staat) en onderaan Verlaten', () => {
    const html = renderToStaticMarkup(<GameMenu items={items} leave={{ label: 'Verlaten', onClick: () => {} }} defaultOpen />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*Spelers.*>open</);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('Gesprek');
    expect(html).toContain('Logboek');
    expect(html).toContain('<button type="button" class="menu-leave">Verlaten</button>');
    // Verlaten staat als laatste.
    expect(html.lastIndexOf('Logboek')).toBeLessThan(html.indexOf('Verlaten'));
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
