import { useState } from 'react';

interface Props {
  /** Op je gemak: het spel loopt door zonder jou. */
  async: boolean;
  /** Alleen de host kan het spel voor iedereen stoppen. */
  isHost: boolean;
  hostName: string;
  /** Andere mensen in het spel (bots niet meegeteld). */
  others: string[];
  onPause: () => void;
  /** Weggaan en de bot meteen voor je laten spelen (alleen als er andere mensen meespelen). */
  onBot?: () => void;
  onEnd: () => void;
  /** Verder op je telefoon of een ander apparaat (alleen voor spelers). */
  onOtherDevice?: () => void;
  onClose: () => void;
}

/** Wat er gebeurt als je even weggaat, in gewone woorden. */
export function pauseExplanation(async: boolean, others: number): string {
  if (async) {
    return 'Het spel loopt gewoon door en je plek blijft bewaard. Laat je twee beurten achter elkaar de tijd verlopen, dan speelt een bot voor je tot je terug bent (zonder tijdslimiet nooit: dan wacht het spel). Zonder spelers wordt een kamer na 21 dagen opgeruimd.';
  }
  return others > 0
    ? 'Je plek blijft bewaard. Na 30 seconden speelt een bot voor je, tot je terugkomt via dezelfde link, "Verder spelen" op het beginscherm of (op een ander apparaat) je naam en pincode. Is niemand meer online, dan pauzeert het spel; na 3 dagen zonder spelers wordt het opgeruimd.'
    : 'Je plek blijft bewaard en het spel pauzeert tot je terugkomt via dezelfde link, "Verder spelen" op het beginscherm of (op een ander apparaat) je naam en pincode. Na 3 dagen zonder spelers wordt het opgeruimd.';
}

/** Wat er gebeurt als je de bot voor je laat spelen. */
export const BOT_EXPLANATION =
  'Een bot neemt je plek meteen over, zodat niemand op je hoeft te wachten. Kom je terug, tik dan op "Zelf verder spelen". Ook aan en uit te zetten in het Menu (Bot voor mij).';

/**
 * Kiezen bij "Verlaten": even weg (plek bewaren), de bot laten spelen, verder op je telefoon of,
 * voor de host, het spel voor iedereen stoppen (met een tweede bevestiging).
 */
export function LeaveDialog({ async, isHost, hostName, others, onPause, onBot, onEnd, onOtherDevice, onClose }: Props) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="dialog leave-dialog">
        <h2 id="leave-title">Spel verlaten</h2>

        <div className="group">
          <button type="button" className="primary" onClick={onPause} autoFocus>
            Even weg — plek bewaren
          </button>
          <p className="muted small">{pauseExplanation(async, others.length)}</p>
        </div>

        {onBot && others.length > 0 && (
          <div className="group">
            <button type="button" onClick={onBot}>
              Bot laten spelen — plek bewaren
            </button>
            <p className="muted small">{BOT_EXPLANATION}</p>
          </div>
        )}

        {onOtherDevice && (
          <div className="group">
            <button type="button" onClick={onOtherDevice}>
              Verder op je telefoon
            </button>
            <p className="muted small">Scan een code en speel op je telefoon verder op dezelfde plek.</p>
          </div>
        )}

        <div className="group">
          {!isHost ? (
            <p className="muted small">Alleen {hostName} kan het spel voor iedereen stoppen.</p>
          ) : !confirming ? (
            <>
              <button type="button" className="danger" onClick={() => setConfirming(true)}>
                Spel stoppen{others.length > 0 ? ' voor iedereen' : ''}
              </button>
              <p className="muted small">Het spel is dan voorbij en de kamer verdwijnt.</p>
            </>
          ) : (
            <div className="warning" role="alert">
              <p>
                {others.length > 0
                  ? `Zeker weten? Het spel stopt dan ook voor ${others.join(', ')}. Dit kun je niet ongedaan maken.`
                  : 'Zeker weten? Het spel is dan voorbij. Dit kun je niet ongedaan maken.'}
              </p>
              <div className="button-row">
                <button type="button" className="danger" onClick={onEnd}>
                  Ja, stop het spel
                </button>
                <button type="button" onClick={() => setConfirming(false)}>
                  Nee
                </button>
              </div>
            </div>
          )}
        </div>

        <button type="button" onClick={onClose}>
          Annuleren
        </button>
      </div>
    </div>
  );
}
