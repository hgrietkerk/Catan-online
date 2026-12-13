import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { NotifyPanel } from '../src/components/NotifyPanel';
import type { PushControls } from '../src/online/usePush';
import { readStoredSms, type SmsControls, type SmsStatus } from '../src/online/useSms';

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  },
});

const noop = () => undefined;
const push: PushControls = { status: 'off', error: null, enable: noop, disable: noop };
const sms = (status: SmsStatus, error: string | null = null): SmsControls => ({
  status,
  phone: status === 'off' ? null : '+31612345678',
  error,
  requestCode: noop,
  verify: noop,
  restart: noop,
  disable: noop,
});
const html = (s: SmsControls, isPlayer = true) => renderToStaticMarkup(<NotifyPanel push={push} sms={s} isPlayer={isPlayer} />);

describe('sms-seintjes in het paneel', () => {
  beforeEach(() => store.clear());

  it('nummer invullen, met uitleg dat alleen de server het ziet', () => {
    const out = html(sms('off'));
    expect(out).toContain('Seintje per sms');
    expect(out).toContain('aria-label="Je mobiele nummer"');
    expect(out).toContain('type="tel"');
    expect(out).toContain('Stuur code');
    expect(out).toContain('Je nummer ziet alleen de server, niet de andere spelers.');
    expect(html(sms('sending'))).toContain('Versturen…');
  });

  it('code invullen: naar welk nummer (afgeschermd), en een ander nummer kiezen', () => {
    const out = html(sms('code'));
    expect(out).toContain('We hebben een code gestuurd naar 06 •• •• •• 78.');
    expect(out).toContain('autoComplete="one-time-code"');
    expect(out).toContain('maxLength="6"');
    expect(out).toContain('Bevestigen');
    expect(out).toContain('Ander nummer of nieuwe code');
    expect(out).not.toContain('612345678');
    expect(html(sms('checking'))).toContain('Controleren…');
  });

  it('aan: wanneer de sms komt, en uitzetten', () => {
    const out = html(sms('on'));
    expect(out).toContain('<strong>Staat aan</strong> voor 06 •• •• •• 78.');
    expect(out).toContain('nooit tussen 23 en 8 uur');
    expect(out).toContain('Sms uitzetten');
  });

  it('foutmelding; niets voor toeschouwers of als de server geen sms kan sturen', () => {
    expect(html(sms('code', 'Die code klopt niet. Kijk nog eens in de sms.'))).toContain('role="alert">Die code klopt niet.');
    expect(html(sms('on'), false)).not.toContain('Seintje per sms');
    expect(html(sms('unavailable'))).not.toContain('Seintje per sms');
    expect(renderToStaticMarkup(<NotifyPanel push={push} isPlayer />)).not.toContain('Seintje per sms');
  });

  it('wat de browser onthoudt: een bevestigd nummer met bewijs, of dat je de sms uitzette', () => {
    expect(readStoredSms()).toBeNull();
    store.set('eiland.sms', JSON.stringify({ phone: '+31612345678', proof: 'p'.repeat(32) }));
    expect(readStoredSms()).toEqual({ phone: '+31612345678', proof: 'p'.repeat(32) });
    store.set('eiland.sms', JSON.stringify({ off: true }));
    expect(readStoredSms()).toEqual({ off: true });
    store.set('eiland.sms', JSON.stringify({ phone: '12345', proof: 'x' }));
    expect(readStoredSms()).toBeNull();
    store.set('eiland.sms', '{kapot');
    expect(readStoredSms()).toBeNull();
  });
});
