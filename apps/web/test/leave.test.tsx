import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EndGameDialog, homeMessage, LobbyCancelDialog, lobbyHomeMessage, QuitGameDialog, quitMessage } from '../src/components/EndGameDialog';
import { BotModePicker, botModeOf, botTurnsNote, selfBotMessage } from '../src/components/SelfBot';

const noop = () => {};
/** Zichtbare tekst, zonder tags en met gewone spaties. */
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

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

describe('uit de wachtkamer', () => {
  it('naar het startscherm: je plek blijft', () => {
    expect(lobbyHomeMessage('het spel van Hans')).toBe('Je plek in het spel van Hans blijft bewaard. Je gaat terug via Verder spelen.');
  });

  it('de host annuleert met anderen aan tafel: opheffen of alleen zelf weg', () => {
    const one = text(
      renderToStaticMarkup(<LobbyCancelDialog others={['Anna']} successor="Anna" onEnd={noop} onLeave={noop} onClose={noop} />),
    );
    expect(one).toContain('Wachtkamer opheffen?');
    expect(one).toContain('Anna zit al aan tafel. Hef je de wachtkamer op, dan moet die ook weg en werkt de uitnodiging niet meer.');
    expect(one).toContain('Kies Alleen ik ga weg: dan wordt Anna host.');
    const many = text(
      renderToStaticMarkup(<LobbyCancelDialog others={['Anna', 'Bram', 'Cem']} successor="Anna" onEnd={noop} onLeave={noop} onClose={noop} />),
    );
    expect(many).toContain('Anna, Bram en Cem zitten al aan tafel.');
    expect(many).toContain('dan moeten zij ook weg');
    const html = renderToStaticMarkup(<LobbyCancelDialog others={['Anna']} successor="Anna" onEnd={noop} onLeave={noop} onClose={noop} />);
    expect(html).toContain('class="danger">Ja, opheffen<');
    expect(html).toContain('>Alleen ik ga weg<');
    expect(html).toContain('>Nee<');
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

describe('bot voor mij en de ranglijst', () => {
  it('zegt hoeveel beurten de bot mag spelen, en hoeveel hij er al speelde', () => {
    expect(botTurnsNote(0)).toBe('Speelt de bot meer dan 2 van je beurten, dan eindig je op de ranglijst als laatste. De ruilbot mag altijd.');
    expect(botTurnsNote(2)).toBe(
      'De bot speelde al 2 van je beurten. Speelt de bot meer dan 2 van je beurten, dan eindig je op de ranglijst als laatste. De ruilbot mag altijd.',
    );
    expect(botTurnsNote(3)).toBe('De bot speelde 3 van je beurten: op de ranglijst eindig je in dit potje als laatste.');
  });

  it('in het menu alleen als het potje voor de ranglijst telt', () => {
    const noop = () => {};
    expect(renderToStaticMarkup(<BotModePicker mode="off" onChange={noop} ranked botTurns={1} />)).toContain('De bot speelde al 1 van je beurten.');
    expect(renderToStaticMarkup(<BotModePicker mode="off" onChange={noop} />)).not.toContain('ranglijst');
  });
});
