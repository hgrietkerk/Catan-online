import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BOT_EXPLANATION, LeaveDialog, pauseExplanation } from '../src/components/LeaveDialog';
import { selfBotMessage, SelfBotToggle } from '../src/components/SelfBot';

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
  it('de schakelaar in het menu staat aan of uit', () => {
    const on = renderToStaticMarkup(<SelfBotToggle on onChange={noop} />);
    expect(on).toContain('Bot voor mij');
    expect(on).toMatch(/aria-pressed="true"[^>]*>Aan</);
    const off = renderToStaticMarkup(<SelfBotToggle on={false} onChange={noop} />);
    expect(off).toMatch(/aria-pressed="true"[^>]*>Uit</);
  });

  it('de melding boven het bord zegt waarom de bot speelt', () => {
    expect(selfBotMessage(true)).toContain('De bot speelt nu voor jou');
    expect(selfBotMessage(false)).toContain('de tijd een paar keer verliep');
  });
});
