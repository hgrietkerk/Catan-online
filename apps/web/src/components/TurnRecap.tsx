import type { PlayerId } from '@catan-online/engine';
import { useEffect, useState } from 'react';
import type { TurnRecap } from '../game/recap';
import { PlayerDot } from './Panels';

/** Zijbalk: wat de anderen deden sinds jouw vorige beurt (en de beurt die nu bezig is). */
export function TurnRecapPanel({ recaps, names, me }: { recaps: TurnRecap[]; names: string[]; me: PlayerId | null }) {
  if (recaps.length === 0) return null;
  return (
    <section className="recap" aria-label="Wat er gebeurde">
      <h3>{me === null ? 'Laatste beurten' : 'Sinds jouw vorige beurt'}</h3>
      <ol>
        {recaps.map((r) => (
          <li key={r.index} className={r.ongoing ? 'ongoing' : undefined}>
            <div className="recap-who">
              <PlayerDot player={r.player} /> <strong>{names[r.player]}</strong>
              {r.ongoing && <span className="muted small">is aan de beurt…</span>}
            </div>
            {r.items.length > 0 ? (
              <ul>
                {r.items.map((item, i) => (
                  <li key={i}>
                    <span aria-hidden>{item.icon}</span> {item.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">denkt na…</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

const TICKER_MS = 4500;

/** Bord: de laatste zet van wie nu aan de beurt is (als dat niet jij bent), even in beeld. */
export function RecapTicker({ recap, names }: { recap: TurnRecap | null; names: string[] }) {
  const last = recap?.items.at(-1);
  const key = recap && last ? `${recap.index}-${recap.items.length}-${last.text}` : null;
  const [visible, setVisible] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    setVisible(key);
    const t = setTimeout(() => setVisible((v) => (v === key ? null : v)), TICKER_MS);
    return () => clearTimeout(t);
  }, [key]);
  if (!recap || !last || visible !== key) return null;
  return (
    <div key={key} className="ticker" role="status">
      <PlayerDot player={recap.player} /> <strong>{names[recap.player]}</strong>
      <span aria-hidden>{last.icon}</span> {last.text}
    </div>
  );
}
