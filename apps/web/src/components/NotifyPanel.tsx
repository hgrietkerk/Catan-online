import { maskPhone, SMS_CODE_LENGTH } from '@catan-online/protocol';
import { useState } from 'react';
import type { PushControls } from '../online/usePush';
import type { SmsControls } from '../online/useSms';

interface Props {
  push: PushControls;
  /** Sms-seintjes (alleen als de server sms kan sturen). */
  sms?: SmsControls;
  /** Toeschouwers krijgen geen seintjes. */
  isPlayer: boolean;
  /** WhatsApp-knop: tekst met link (bijv. "Bram, je bent aan de beurt…"). */
  whatsapp?: { label: string; text: string } | null;
}

/** Een WhatsApp-bericht klaarzetten; jij kiest zelf de persoon of groep. */
export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/**
 * Seintjes bij spellen op je gemak: een melding op je telefoon of computer
 * als je aan de beurt bent, een sms (als de server dat kan), en een knop om
 * iemand anders via WhatsApp te porren.
 */
export function NotifyPanel({ push, sms, isPlayer, whatsapp }: Props) {
  const { status } = push;
  return (
    <section className="notify" aria-label="Seintjes">
      <h3>🔔 Seintje als je aan de beurt bent</h3>
      {isPlayer && (
        <>
          {status === 'on' && (
            <>
              <p className="small">
                <strong>Staat aan.</strong> Je krijgt een melding als je aan zet bent, ook als Eiland dicht is. Dit geldt voor al je spellen in
                deze browser.
              </p>
              <button type="button" onClick={push.disable}>
                Seintjes uitzetten
              </button>
            </>
          )}
          {(status === 'off' || status === 'busy') && (
            <>
              <p className="small">Krijg een melding op je telefoon of computer zodra jij iets moet doen. Je kunt Eiland dan gewoon sluiten.</p>
              <button type="button" className="primary" disabled={status === 'busy'} onClick={push.enable}>
                {status === 'busy' ? 'Even geduld…' : 'Seintjes aanzetten'}
              </button>
            </>
          )}
          {status === 'denied' && (
            <p className="small">
              Je browser blokkeert meldingen van Eiland. Sta ze toe via het slotje (of ⓘ) naast het webadres en laad de pagina opnieuw.
            </p>
          )}
          {status === 'needs-install' && (
            <p className="small">
              Op een iPhone of iPad: tik op <strong>Deel</strong> (vierkantje met pijl) en kies <strong>Zet op beginscherm</strong>. Open Eiland
              daarna via het icoon op je beginscherm en zet hier de seintjes aan.
            </p>
          )}
          {status === 'unsupported' && (
            <p className="small">Deze browser kan geen meldingen tonen. Gebruik Chrome, Edge, Firefox of Safari, of stuur elkaar een appje.</p>
          )}
          {status === 'no-server' && <p className="small">De server stuurt op dit moment geen meldingen; stuur elkaar een appje.</p>}
          {push.error && (
            <p className="error small" role="alert">
              {push.error}
            </p>
          )}
          {sms && sms.status !== 'unavailable' && <SmsBlock sms={sms} />}
        </>
      )}
      {whatsapp && (
        <a className="button whatsapp" href={whatsappLink(whatsapp.text)} target="_blank" rel="noopener noreferrer">
          📲 {whatsapp.label}
        </a>
      )}
    </section>
  );
}

/** Je mobiele nummer opgeven, bevestigen met een code uit de sms, en de sms aan- of uitzetten. */
function SmsBlock({ sms }: { sms: SmsControls }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const { status } = sms;
  const masked = sms.phone ? maskPhone(sms.phone) : '';
  return (
    <div className="notify-sms" aria-label="Sms-seintjes" role="group">
      <h4>📱 Seintje per sms</h4>
      {status === 'on' && (
        <>
          <p className="small">
            <strong>Staat aan</strong> voor {masked}. Je krijgt een sms als jij iets moet doen en Eiland een paar minuten niet open hebt (met
            meldingen aan pas na 20 minuten), nooit tussen 23 en 8 uur. Dit geldt voor al je spellen in deze browser.
          </p>
          <button type="button" onClick={sms.disable}>
            Sms uitzetten
          </button>
        </>
      )}
      {(status === 'off' || status === 'sending') && (
        <form
          className="sms-form"
          onSubmit={(e) => {
            e.preventDefault();
            sms.requestCode(phone);
          }}
        >
          <p className="small">
            Liever een sms? Vul je mobiele nummer in. Je krijgt eerst een sms met een code, zodat we weten dat het nummer van jou is.
          </p>
          <div className="sms-row">
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="06 12345678"
              aria-label="Je mobiele nummer"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <button type="submit" className="primary" disabled={status === 'sending' || phone.trim() === ''}>
              {status === 'sending' ? 'Versturen…' : 'Stuur code'}
            </button>
          </div>
        </form>
      )}
      {(status === 'code' || status === 'checking') && (
        <form
          className="sms-form"
          onSubmit={(e) => {
            e.preventDefault();
            sms.verify(code);
          }}
        >
          <p className="small">We hebben een code gestuurd naar {masked}. Vul hem hier in.</p>
          <div className="sms-row">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={SMS_CODE_LENGTH}
              placeholder="123456"
              aria-label="Code uit de sms"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
            <button type="submit" className="primary" disabled={status === 'checking' || code.length !== SMS_CODE_LENGTH}>
              {status === 'checking' ? 'Controleren…' : 'Bevestigen'}
            </button>
          </div>
          <button type="button" className="link-button" onClick={sms.restart}>
            Ander nummer of nieuwe code
          </button>
        </form>
      )}
      {sms.error && (
        <p className="error small" role="alert">
          {sms.error}
        </p>
      )}
      {status !== 'on' && <p className="muted small">Je nummer ziet alleen de server, niet de andere spelers. De afzender is Eiland; terugsturen kan niet.</p>}
    </div>
  );
}
