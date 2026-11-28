import type { PlayerId } from '@catan-online/engine';
import { useEffect, useState } from 'react';
import { PlayerDot } from './Panels';

interface Props {
  timer: { deadline: number; waitingFor: PlayerId[] };
  names: string[];
  me: PlayerId | null;
  /** Totale beurttijd in seconden (voor de voortgangsbalk). */
  total: number;
}

/** Aftelklok voor de spelers die nu aan zet zijn. */
export function TurnClock({ timer, names, me, total }: Props) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Begrensd op de beurttijd: `now` kan tot 250 ms achterlopen op een net ontvangen deadline.
  const remaining = Math.min(total * 1000, timer.deadline - now);
  const left = Math.max(0, Math.ceil(remaining / 1000));
  const mine = me !== null && timer.waitingFor.includes(me);
  const urgent = left <= 15;
  const fraction = Math.min(1, Math.max(0, remaining / (total * 1000)));
  const others = timer.waitingFor.filter((p) => p !== me);

  return (
    <div className={`turn-clock${urgent ? ' urgent' : ''}${mine ? ' mine' : ''}`} role="timer" aria-live={urgent ? 'polite' : 'off'}>
      <div className="turn-clock-row">
        <span aria-hidden>⏱</span>
        <strong className="turn-clock-time">
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </strong>
        <span className="small">
          {mine ? 'jij bent aan zet' : ''}
          {mine && others.length > 0 ? ' · ' : ''}
          {others.map((p, i) => (
            <span key={p}>
              {i > 0 && ', '}
              <PlayerDot player={p} /> {names[p]}
            </span>
          ))}
        </span>
      </div>
      <div className="turn-clock-bar" aria-hidden>
        <div style={{ width: `${fraction * 100}%` }} />
      </div>
      {mine && urgent && <p className="small muted">Als de tijd op is, doet de server een standaardzet voor je.</p>}
    </div>
  );
}
