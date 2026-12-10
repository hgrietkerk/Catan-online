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
