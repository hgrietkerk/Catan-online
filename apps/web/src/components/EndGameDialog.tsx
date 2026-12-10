import { useEffect } from 'react';

/**
 * Wat er op het startscherm staat als je tijdens een spel teruggaat (Eiland of Menu → Naar startscherm):
 * je plek blijft bewaard, en wat er intussen met het spel gebeurt.
 */
export function homeMessage(label: string, async: boolean, othersOnline: boolean): string {
  const kept = `Je plek in ${label} blijft bewaard.`;
  if (async) return `${kept} Het spel loopt door; je gaat terug via Verder spelen.`;
  return othersOnline
    ? `${kept} Na 30 seconden speelt een bot voor je, tot je terug bent via Verder spelen.`
    : `${kept} Het spel pauzeert tot je terug bent via Verder spelen.`;
}

/** De host stopt het spel voor iedereen: nog één keer bevestigen, want het kan niet ongedaan. */
export function EndGameDialog({ others, onEnd, onClose }: { others: string[]; onEnd: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="end-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog leave-dialog">
        <h2 id="end-title">Spel stoppen{others.length > 0 ? ' voor iedereen' : ''}?</h2>
        <p>
          {others.length > 0
            ? `Het spel is dan voorbij, ook voor ${others.join(', ')}, en de kamer verdwijnt. Dit kun je niet ongedaan maken.`
            : 'Het spel is dan voorbij en de kamer verdwijnt. Dit kun je niet ongedaan maken.'}
        </p>
        <p className="muted small">Wil je alleen even weg? Ga dan naar het startscherm: je plek blijft bewaard.</p>
        <div className="button-row">
          <button type="button" className="danger" onClick={onEnd}>
            Ja, stop het spel
          </button>
          <button type="button" onClick={onClose} autoFocus>
            Nee
          </button>
        </div>
      </div>
    </div>
  );
}

/** Op het startscherm, als je uit de wachtkamer naar het startscherm gaat: je plek blijft. */
export function lobbyHomeMessage(label: string): string {
  return `Je plek in ${label} blijft bewaard. Je gaat terug via Verder spelen.`;
}

/**
 * De host annuleert de wachtkamer terwijl er al anderen aan tafel zitten: nog één keer vragen. Opheffen
 * (iedereen weg, de uitnodiging werkt niet meer) of alleen zelf weggaan (`successor` wordt host).
 */
export function LobbyCancelDialog({
  others,
  successor,
  onEnd,
  onLeave,
  onClose,
}: {
  others: string[];
  successor: string;
  onEnd: () => void;
  onLeave: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const names = others.length > 1 ? `${others.slice(0, -1).join(', ')} en ${others.at(-1)}` : others[0];
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="cancel-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog leave-dialog">
        <h2 id="cancel-title">Wachtkamer opheffen?</h2>
        <p>
          {names} {others.length === 1 ? 'zit' : 'zitten'} al aan tafel. Hef je de wachtkamer op, dan {others.length === 1 ? 'moet' : 'moeten'}{' '}
          {others.length === 1 ? 'die' : 'zij'} ook weg en werkt de uitnodiging niet meer.
        </p>
        <p className="muted small">
          Wil je zelf niet meedoen, maar mogen de anderen wel verder? Kies <strong>Alleen ik ga weg</strong>: dan wordt {successor} host.
        </p>
        <div className="button-row">
          <button type="button" className="danger" onClick={onEnd}>
            Ja, opheffen
          </button>
          <button type="button" onClick={onLeave}>
            Alleen ik ga weg
          </button>
          <button type="button" onClick={onClose} autoFocus>
            Nee
          </button>
        </div>
      </div>
    </div>
  );
}

/** Op het startscherm na het uitstappen. */
export function quitMessage(label: string): string {
  return `Je bent uit ${label} gestapt. Een bot speelt je plek verder.`;
}

/**
 * Uit dit spel stappen (wie geen host is): een bot neemt je plek voorgoed over en het spel verdwijnt uit je
 * lijst. Nog één keer bevestigen, want terugkomen kan daarna niet meer.
 */
export function QuitGameDialog({ label, onQuit, onClose }: { label: string; onQuit: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="quit-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog leave-dialog">
        <h2 id="quit-title">Uit dit spel stappen?</h2>
        <p>
          Een bot neemt je plek in {label} voorgoed over en speelt het spel voor je uit. Het spel verdwijnt uit je lijst en je
          kunt niet meer terug. Meekijken kan wel, via Nu bezig op het startscherm.
        </p>
        <p className="muted small">Wil je alleen even weg? Ga dan naar het startscherm: je plek blijft bewaard.</p>
        <div className="button-row">
          <button type="button" className="danger" onClick={onQuit}>
            Ja, stap uit
          </button>
          <button type="button" onClick={onClose} autoFocus>
            Nee
          </button>
        </div>
      </div>
    </div>
  );
}
