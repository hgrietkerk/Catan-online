import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BOT_EXPLANATION, LeaveDialog, pauseExplanation } from '../src/components/LeaveDialog';
import { BotModePicker, botModeOf, selfBotMessage } from '../src/components/SelfBot';

const noop = () => {};

describe('verlaten: even weg of het spel stoppen', () => {
  it('de host kan het spel voor iedereen stoppen', () => {
    const html = renderToStaticMarkup(
      <LeaveDialog async={false} isHost hostName="Hans" others={['Anna']} onPause={noop} onEnd={noop} onClose={noop} />,
    );
    expect(html).toContain('Even weg — plek bewaren');
    expect(html).toContain('Spel stoppen voor iedereen');
    expect(html).toContain('Annuleren');
  });

  it('alleen tegen bots heet het gewoon "Spel stoppen"', () => {
    const html = renderToStaticMarkup(<LeaveDialog async={false} isHost hostName="Hans" others={[]} onPause={noop} onEnd={noop} onClose={noop} />);
    expect(html).toContain('>Spel stoppen<');
    expect(html).toContain('het spel pauzeert tot je terugkomt');
  });

  it('een andere speler kan alleen even weg', () => {
    const html = renderToStaticMarkup(
      <LeaveDialog async isHost={false} hostName="Hans" others={['Hans']} onPause={noop} onEnd={noop} onClose={noop} />,
    );
    expect(html).toContain('Alleen Hans kan het spel voor iedereen stoppen.');
    expect(html).not.toContain('Spel stoppen');
  });

  it('je kunt weggaan en de bot meteen voor je laten spelen, als er andere mensen meedoen', () => {
    const html = renderToStaticMarkup(
      <LeaveDialog async isHost={false} hostName="Hans" others={['Hans']} onPause={noop} onBot={noop} onEnd={noop} onClose={noop} />,
    );
    expect(html).toContain('Bot laten spelen — plek bewaren');
    expect(BOT_EXPLANATION).toContain('meteen');
    expect(BOT_EXPLANATION).toContain('Zelf verder spelen');
    // Alleen tegen bots: geen keuze (het spel pauzeert of loopt toch al door).
    const alone = renderToStaticMarkup(<LeaveDialog async isHost hostName="Hans" others={[]} onPause={noop} onBot={noop} onEnd={noop} onClose={noop} />);
    expect(alone).not.toContain('Bot laten spelen');
  });

  it('legt uit tot wanneer het spel doorloopt', () => {
    expect(pauseExplanation(true, 2)).toContain('21 dagen');
    expect(pauseExplanation(false, 2)).toContain('Na 30 seconden speelt een bot voor je');
    expect(pauseExplanation(false, 0)).toContain('3 dagen');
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
