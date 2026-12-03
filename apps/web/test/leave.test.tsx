import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LeaveDialog, pauseExplanation } from '../src/components/LeaveDialog';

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

  it('legt uit tot wanneer het spel doorloopt', () => {
    expect(pauseExplanation(true, 2)).toContain('21 dagen');
    expect(pauseExplanation(false, 2)).toContain('Na 30 seconden speelt een bot voor je');
    expect(pauseExplanation(false, 0)).toContain('3 dagen');
  });
});
