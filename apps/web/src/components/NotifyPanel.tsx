import type { PushControls } from '../online/usePush';

interface Props {
  push: PushControls;
  /** Toeschouwers krijgen geen seintjes. */
  isPlayer: boolean;
  /** WhatsApp-knop: tekst met link (bijv. "Bram, je bent aan de beurt…"). */
  whatsapp?: { label: string; text: string } | null;
}

/** Een WhatsApp-bericht klaarzetten; jij kiest zelf de persoon of groep. */
export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/**
 * Seintjes bij spellen op je gemak: een melding op je telefoon of computer
 * als je aan de beurt bent, en een knop om iemand anders via WhatsApp te porren.
 */
export function NotifyPanel({ push, isPlayer, whatsapp }: Props) {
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
