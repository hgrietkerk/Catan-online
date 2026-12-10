import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EndGameDialog, homeMessage, QuitGameDialog, quitMessage } from '../src/components/EndGameDialog';
import { BotModePicker, botModeOf, selfBotMessage } from '../src/components/SelfBot';

const noop = () => {};

describe('naar het startscherm of het spel stoppen', () => {
  it('op het startscherm staat wat er met je plek gebeurt', () => {
    expect(homeMessage('Familie', true, true)).toBe('Je plek in Familie blijft bewaard. Het spel loopt door; je gaat terug via Verder spelen.');
    expect(homeMessage('kamer ABCDE', false, true)).toBe(
      'Je plek in kamer ABCDE blijft bewaard. Na 30 seconden speelt een bot voor je, tot je terug bent via Verder spelen.',
    );
    expect(homeMessage('Familie', false, false)).toContain('Het spel pauzeert tot je terug bent');
  });

  it('de host stopt het spel pas na bevestiging', () => {
    const html = renderToStaticMarkup(<EndGameDialog others={['Anna', 'Bram']} onEnd={noop} onClose={noop} />);
    expect(html).toContain('Spel stoppen voor iedereen?');
    expect(html).toContain('ook voor Anna, Bram');
    expect(html).toContain('Ja, stop het spel');
    expect(html).toContain('>Nee<');
    expect(html).toContain('Ga dan naar het startscherm: je plek blijft bewaard.');
  });

  it('alleen tegen bots heet het gewoon "Spel stoppen?"', () => {
    const html = renderToStaticMarkup(<EndGameDialog others={[]} onEnd={noop} onClose={noop} />);
    expect(html).toContain('>Spel stoppen?<');
    expect(html).toContain('Het spel is dan voorbij en de kamer verdwijnt.');
  });
});

describe('uit het spel stappen (wie geen host is)', () => {
  it('pas na bevestiging, met wat er dan gebeurt', () => {
    const html = renderToStaticMarkup(<QuitGameDialog label="Familie" onQuit={noop} onClose={noop} />);
    expect(html).toContain('Uit dit spel stappen?');
    expect(html).toContain('Een bot neemt je plek in Familie voorgoed over');
    expect(html).toContain('je kunt niet meer terug');
    expect(html).toContain('Ja, stap uit');
    expect(html).toContain('>Nee<');
    expect(html).toContain('Ga dan naar het startscherm: je plek blijft bewaard.');
  });

  it('op het startscherm staat dat de bot verder speelt', () => {
    expect(quitMessage('kamer ABCDE')).toBe('Je bent uit kamer ABCDE gestapt. Een bot speelt je plek verder.');
  });
});

describe('bot voor mij', () => {
  it('in het menu: uit, alleen ruilen of alles, met uitleg', () => {
    const off = renderToStaticMarkup(<BotModePicker mode="off" onChange={noop} />);
    expect(off).toContain('Bot voor mij');
    expect(off.split('<button').length - 1).toBe(3);
    expect(off).toMatch(/aria-pressed="true"[^>]*>Uit</);
    expect(off).toContain('Je speelt alles zelf.');
    const trade = renderToStaticMarkup(<BotModePicker mode="trade" onChange={noop} />);
    expect(trade).toMatch(/aria-pressed="true"[^>]*>Ruilen</);
    expect(trade).toContain('ja als je er een dorp of stad mee kunt bouwen, anders na een minuut nee');
    expect(trade).toContain('De anderen zien dit niet.');
    expect(renderToStaticMarkup(<BotModePicker mode="all" onChange={noop} />)).toMatch(/aria-pressed="true"[^>]*>Alles</);
  });

  it('speelt de bot alles (ook als de tijd verliep), dan staat de keuze op Alles', () => {
    expect(botModeOf(true, true)).toBe('all');
    expect(botModeOf(false, true)).toBe('trade');
    expect(botModeOf(false, false)).toBe('off');
  });

  it('de melding boven het bord zegt waarom de bot speelt', () => {
    expect(selfBotMessage(true)).toContain('De bot speelt nu voor jou');
    expect(selfBotMessage(false)).toContain('de tijd een paar keer verliep');
  });
});
