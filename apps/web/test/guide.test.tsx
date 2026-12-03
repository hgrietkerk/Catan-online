import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { costText, GUIDE_TOPICS, GuideButton, GuideDialog, modeNote } from '../src/components/Guide';
import { COSTS } from '@catan-online/engine';

const noop = () => {};
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");

describe('uitleg', () => {
  it('heeft vier onderwerpen in tabbladen', () => {
    expect(GUIDE_TOPICS.map((t) => t.label)).toEqual(['Spelregels', 'Online spelen', 'Op je gemak', 'Weg of stoppen']);
    const html = renderToStaticMarkup(<GuideDialog onClose={noop} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Zo werkt Eiland');
    expect(html.match(/role="tab"/g)).toHaveLength(4);
    expect(html).toContain('aria-label="Uitleg sluiten"');
  });

  it('spelregels: bouwkosten uit de engine en de huisregels van dit spel', () => {
    expect(costText(COSTS.road)).toBe('🌲 1 hout + 🧱 1 baksteen');
    expect(costText(COSTS.city)).toBe('🌾 2 graan + ⛰️ 3 erts');
    const standard = text(renderToStaticMarkup(<GuideDialog topic="rules" onClose={noop} />));
    expect(standard).toContain('Wie als eerste 10 punten heeft, wint.');
    expect(standard).toContain('Wie meer dan 7 kaarten heeft, legt de helft af');
    expect(standard).not.toContain('Vriendelijke rover');
    const house = text(
      renderToStaticMarkup(
        <GuideDialog topic="rules" context={{ victoryPoints: 12, discardLimit: 9, friendlyRobber: true }} onClose={noop} />,
      ),
    );
    expect(house).toContain('Wie als eerste 12 punten heeft, wint.');
    expect(house).toContain('Wie meer dan 9 kaarten heeft');
    expect(house).toContain('Vriendelijke rover');
  });

  it('op je gemak: wat er anders is en waar je op let', () => {
    const html = text(renderToStaticMarkup(<GuideDialog topic="async" context={{ turnSeconds: 86400 }} onClose={noop} />));
    expect(html).toContain('Dit spel: 24 uur per beurt, dus je speelt op je gemak.');
    expect(html).toContain('Wat is er anders?');
    expect(html).toContain('Zet seintjes aan.');
    expect(html).toContain('Zet op beginscherm');
    expect(html).toContain('De tijd geldt voor je hele beurt.');
    expect(html).toContain('jouw klok staat stil tot ze antwoorden');
    expect(html).toContain('Vergeet Beurt beëindigen niet.');
    expect(html).toContain('Jij krijgt geen seintje als ze antwoorden');
    expect(html).toContain('Seintje aan … via WhatsApp');
  });

  it('online spelen en weggaan of stoppen', () => {
    const online = text(renderToStaticMarkup(<GuideDialog topic="online" context={{ turnSeconds: 120 }} onClose={noop} />));
    expect(online).toContain('Dit spel: 2 minuten per beurt, dus jullie spelen samen online.');
    expect(online).toContain('Vanaf 10 minuten: jullie spelen op je gemak');
    expect(online).toContain('Ben je 30 seconden de verbinding kwijt');
    expect(online).toContain('Wacht je op anderen, dan staat jouw klok stil');
    expect(online).toContain('Laat je twee beurten achter elkaar de tijd verlopen');
    const leave = text(renderToStaticMarkup(<GuideDialog topic="leave" onClose={noop} />));
    expect(leave).toContain('Even weg — plek bewaren');
    expect(leave).toContain('Alleen de host kan dat.');
    expect(leave).toContain('21 dagen bij een spel op je gemak');
  });

  it('zegt alleen iets over "dit spel" als er een online spel is', () => {
    expect(modeNote(undefined)).toBeNull();
    expect(modeNote(null)).toContain('geen tijdslimiet');
    expect(modeNote(600)).toContain('op je gemak');
    expect(modeNote(540)).toContain('samen online');
  });

  it('de knop opent de uitleg pas na een tik', () => {
    const html = renderToStaticMarkup(<GuideButton />);
    expect(html).toContain('Uitleg');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain('role="dialog"');
  });
});
