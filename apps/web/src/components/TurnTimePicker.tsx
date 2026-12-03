import {
  ASYNC_TURN_SECONDS,
  isValidTurnSeconds,
  MAX_TURN_SECONDS,
  MIN_TURN_SECONDS,
  TURN_SECONDS_STEPS,
} from '@catan-online/protocol';
import { useEffect, useRef, useState } from 'react';

/** "1 minuut", "1½ minuut", "15 minuten", "1 uur", "7 uur 15 min", "24 uur"; `null` = "Geen limiet". */
export function formatTurnTime(seconds: number | null): string {
  if (seconds === null) return 'Geen limiet';
  if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    if (seconds % 60 >= 30) return `${minutes}½ minuut`;
    return minutes === 1 ? '1 minuut' : `${minutes} minuten`;
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return minutes ? `${hours} uur ${minutes} min` : `${hours} uur`;
}

/** De stap op de schuif die het dichtst bij een (vrij gekozen) beurttijd ligt. */
export function nearestStep(seconds: number): number {
  let best = 0;
  TURN_SECONDS_STEPS.forEach((step, i) => {
    if (Math.abs(Math.log(step / seconds)) < Math.abs(Math.log(TURN_SECONDS_STEPS[best]! / seconds))) best = i;
  });
  return best;
}

/** Uren en minuten uit de invulvelden, begrensd op 1 minuut tot 24 uur. */
export function exactSeconds(hours: string, minutes: string): number | null {
  const h = hours.trim() === '' ? 0 : Number(hours);
  const m = minutes.trim() === '' ? 0 : Number(minutes);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0) return null;
  const total = Math.round(h * 60 + m) * 60;
  return Math.min(MAX_TURN_SECONDS, Math.max(MIN_TURN_SECONDS, total));
}

const DEFAULT_LIMIT = 120;
/** Zo lang wachten na het schuiven voordat de keuze naar de server gaat. */
const COMMIT_DELAY_MS = 250;

interface Props {
  value: number | null;
  /** Alleen de host kan de beurttijd kiezen; anderen zien hem alleen. */
  editable: boolean;
  onChange: (seconds: number | null) => void;
}

/**
 * Beurttijd kiezen van 1 minuut tot 24 uur: met de schuif (vaste stappen) of
 * precies in uren en minuten. Vanaf 10 minuten is het een spel "op je gemak".
 */
export function TurnTimePicker({ value, editable, onChange }: Props) {
  // Tijdens het schuiven toont de schuif meteen de nieuwe waarde; de server volgt kort daarna.
  const [draft, setDraft] = useState(value);
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const lastLimit = useRef(value ?? DEFAULT_LIMIT);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exactForm = useRef<HTMLFormElement>(null);

  const showExact = (seconds: number) => {
    setHours(String(Math.floor(seconds / 3600)));
    setMinutes(String(Math.floor((seconds % 3600) / 60)));
  };
  useEffect(() => {
    setDraft(value);
    if (value === null) return;
    lastLimit.current = value;
    // Niet overschrijven terwijl de host nog aan het typen is.
    if (!exactForm.current?.contains(document.activeElement)) showExact(value);
  }, [value]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const commit = (seconds: number | null, delay = 0) => {
    setDraft(seconds);
    if (timer.current) clearTimeout(timer.current);
    if (seconds === value || !isValidTurnSeconds(seconds)) return;
    if (delay === 0) onChange(seconds);
    else timer.current = setTimeout(() => onChange(seconds), delay);
  };
  const commitExact = () => {
    const seconds = exactSeconds(hours, minutes);
    // Ongeldig: velden terugzetten op de huidige keuze; anders netjes tonen (bijv. 0:00 → 0:01).
    if (seconds === null) {
      if (value !== null) showExact(value);
      return;
    }
    showExact(seconds);
    commit(seconds);
  };

  const async = draft !== null && draft >= ASYNC_TURN_SECONDS;
  return (
    <div className="turn-time">
      <p className="turn-time-head">
        <strong className="turn-time-value">{formatTurnTime(draft)}</strong>
        {draft !== null && ' per beurt'}
        <span className={`badge mode-badge${async ? ' async' : ''}`}>{async ? 'Op je gemak' : 'Samen online'}</span>
      </p>
      {editable && (
        <>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft === null}
              onChange={(e) => commit(e.target.checked ? null : lastLimit.current)}
            />{' '}
            Geen tijdslimiet
          </label>
          {draft !== null && (
            <>
              <input
                type="range"
                className="turn-time-range"
                min={0}
                max={TURN_SECONDS_STEPS.length - 1}
                step={1}
                value={nearestStep(draft)}
                aria-label="Tijd per beurt"
                aria-valuetext={formatTurnTime(draft)}
                onChange={(e) => commit(TURN_SECONDS_STEPS[Number(e.target.value)]!, COMMIT_DELAY_MS)}
              />
              <div className="turn-time-scale muted small" aria-hidden>
                <span>1 minuut</span>
                <span>24 uur</span>
              </div>
              <form
                ref={exactForm}
                className="turn-time-exact small"
                onSubmit={(e) => {
                  e.preventDefault();
                  commitExact();
                }}
                // Enter kiest meteen (een formulier met twee velden en zonder knop verstuurt zichzelf niet).
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  commitExact();
                }}
                // Pas kiezen als je de velden verlaat (niet bij het wisselen van uren naar minuten).
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commitExact();
                }}
              >
                <span className="muted">Precies:</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={24}
                  value={hours}
                  aria-label="Uren per beurt"
                  onChange={(e) => setHours(e.target.value)}
                />
                uur
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={59}
                  value={minutes}
                  aria-label="Minuten per beurt"
                  onChange={(e) => setMinutes(e.target.value)}
                />
                min
              </form>
            </>
          )}
        </>
      )}
    </div>
  );
}
