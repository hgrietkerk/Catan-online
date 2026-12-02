import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { NotifyPanel, whatsappLink } from '../src/components/NotifyPanel';
import { formatLeft } from '../src/components/TurnClock';
import { forgetSession, loadSession, loadSessions, saveSession, sessionFor } from '../src/online/session';
import type { PushControls, PushStatus } from '../src/online/usePush';

// Eenvoudige localStorage voor de tests (vitest draait hier zonder browser).
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  },
});

describe('meerdere spellen tegelijk onthouden', () => {
  beforeEach(() => store.clear());

  it('per kamer een plek; de laatst gebruikte eerst; vergeten per kamer', async () => {
    saveSession({ code: 'AAAAA', token: 't'.repeat(20) });
    await new Promise((r) => setTimeout(r, 2));
    saveSession({ code: 'BBBBB', token: 'u'.repeat(20) });
    expect(loadSessions().map((s) => s.code)).toEqual(['BBBBB', 'AAAAA']);
    expect(loadSession()!.code).toBe('BBBBB');
    expect(sessionFor('AAAAA')!.token).toBe('t'.repeat(20));
    forgetSession('BBBBB');
    expect(loadSessions().map((s) => s.code)).toEqual(['AAAAA']);
    expect(sessionFor('BBBBB')).toBeNull();
  });

  it('neemt de oude opslag (één kamer) mee', () => {
    store.set('eiland.online.session', JSON.stringify({ code: 'OUDJE', token: 'v'.repeat(20) }));
    expect(sessionFor('OUDJE')!.token).toBe('v'.repeat(20));
    saveSession({ code: 'NIEUW', token: 'w'.repeat(20) });
    expect(loadSessions().map((s) => s.code)).toEqual(['NIEUW', 'OUDJE']);
    expect(store.has('eiland.online.session')).toBe(false);
  });
});

describe('klok bij lange beurttijd', () => {
  it('uren en minuten, of minuten en seconden', () => {
    expect(formatLeft(24 * 3600)).toBe('24 u 00 m');
    expect(formatLeft(3 * 3600 + 5 * 60 + 9)).toBe('3 u 05 m');
    expect(formatLeft(125)).toBe('2:05');
  });
});

describe('seintjes', () => {
  const push = (status: PushStatus): PushControls => ({ status, error: null, enable: () => {}, disable: () => {} });
  const html = (status: PushStatus, whatsapp = false) =>
    renderToStaticMarkup(
      <NotifyPanel push={push(status)} isPlayer whatsapp={whatsapp ? { label: 'Seintje aan Bram via WhatsApp', text: 'Bram, je bent aan de beurt! https://x/?kamer=ABCDE' } : null} />,
    );

  it('toont per situatie wat je kunt doen', () => {
    expect(html('off')).toContain('Seintjes aanzetten');
    expect(html('on')).toContain('Seintjes uitzetten');
    expect(html('needs-install')).toContain('Zet op beginscherm');
    expect(html('denied')).toContain('blokkeert meldingen');
  });

  it('WhatsApp: bericht met link klaarzetten', () => {
    expect(whatsappLink('Hoi & doei https://x/?kamer=AB')).toBe('https://wa.me/?text=Hoi%20%26%20doei%20https%3A%2F%2Fx%2F%3Fkamer%3DAB');
    expect(html('on', true)).toContain('href="https://wa.me/?text=Bram%2C%20je%20bent%20aan%20de%20beurt!');
  });
});
