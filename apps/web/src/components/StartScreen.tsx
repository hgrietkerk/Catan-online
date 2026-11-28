import { useState } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import type { HotseatGame } from '../game/useHotseatGame';

interface Props {
  saved: HotseatGame | null;
  onStart: (names: string[], seed?: string) => void;
  onResume: () => void;
}

const DEFAULT_NAMES = ['Anna', 'Bram', 'Cem', 'Dewi'];

export function StartScreen({ saved, onStart, onResume }: Props) {
  const [count, setCount] = useState(4);
  const [names, setNames] = useState(DEFAULT_NAMES);
  const [seed, setSeed] = useState('');

  return (
    <div className="start">
      <div className="dialog">
        <h1>Eiland</h1>
        <p className="muted">Bouw, ruil en koloniseer — met 3 of 4 spelers aan één scherm.</p>

        {saved && (
          <div className="group">
            <p>
              Er is een opgeslagen spel ({saved.names.join(', ')}
              {saved.state.turn > 0 ? `, beurt ${saved.state.turn}` : ', opbouwronde'}).
            </p>
            <button type="button" className="primary" onClick={onResume}>
              Doorgaan
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const chosen = names.slice(0, count).map((n, i) => n.trim() || `Speler ${i + 1}`);
            onStart(chosen, seed.trim() || undefined);
          }}
        >
          <fieldset className="group">
            <legend>Aantal spelers</legend>
            {[3, 4].map((n) => (
              <label key={n} className="radio">
                <input type="radio" name="count" checked={count === n} onChange={() => setCount(n)} /> {n}
              </label>
            ))}
          </fieldset>
          <fieldset className="group">
            <legend>Namen (in beurtvolgorde)</legend>
            {names.slice(0, count).map((name, i) => (
              <label key={i} className="name-input">
                <span className="player-dot" style={{ background: PLAYER_COLORS[i] }} aria-hidden />
                <input
                  value={name}
                  maxLength={16}
                  aria-label={`Naam speler ${i + 1}`}
                  onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))}
                />
              </label>
            ))}
          </fieldset>
          <details className="group">
            <summary>Geavanceerd</summary>
            <label className="name-input">
              Seed
              <input value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="willekeurig" />
            </label>
            <p className="muted small">Met dezelfde seed krijg je hetzelfde bord en dezelfde worpen.</p>
          </details>
          <button type="submit" className="primary big">
            Nieuw spel starten
          </button>
        </form>
      </div>
    </div>
  );
}
