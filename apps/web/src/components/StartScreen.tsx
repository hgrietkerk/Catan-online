import { cleanName, cleanPin, cleanRoomCode, MAX_NAME_LENGTH, ROOM_CODE_LENGTH } from '@catan-online/protocol';
import { useState, type ReactNode } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import { TRAINING_NOTE } from '../game/settings';
import type { HotseatGame, HouseRules as HouseRulesOptions } from '../game/useHotseatGame';
import type { Intent } from '../online/client';
import { loadName, loadPin, saveName, savePin, type StoredSession } from '../online/session';
import { GuideButton } from './Guide';
import { DEFAULT_RULES, HouseRules, type HouseRulesValue } from './HouseRules';
import { PIN_HINT, PinInput } from './Pin';
import { StartBackdrop } from './StartBackdrop';

interface Props {
  savedHotseat: HotseatGame | null;
  /** Kamers waar je in zit (laatst gebruikt eerst). */
  savedSessions: StoredSession[];
  initialCode: string | null;
  message?: string;
  onHotseat: (names: string[], seed: string | undefined, rules: HouseRulesOptions) => void;
  onResumeHotseat: () => void;
  onOnline: (intent: Intent) => void;
  /** Meedoen met een code: naar het welkomstscherm van die kamer (daar kun je ook je plek terugnemen). */
  onInvite: (code: string) => void;
}

const DEFAULT_NAMES = ['Anna', 'Bram', 'Cem', 'Dewi', 'Eva', 'Fenna'];

/** Houten tafel met het eiland als decoratie, en links een kolom met titel en paneel. */
export function Pregame({ title = 'Eiland', small, children }: { title?: string; small?: boolean; children: ReactNode }) {
  return (
    <div className="pregame">
      <StartBackdrop />
      <div className="pregame-col">
        <div className="title-block">
          <span className="stamp">Voor supermannen</span>
          <h1 className={`wordmark${small ? ' smaller' : ''}`}>{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Beginscherm: een kamer maken of meedoen met een code. Instellingen kies je in de wachtkamer. */
export function StartScreen(props: Props) {
  const [hotseat, setHotseat] = useState(false);
  return (
    <Pregame>
      {props.message && (
        <p className="notice panel" role="status">
          {props.message}
        </p>
      )}
      <Resume {...props} />
      {hotseat ? <HotseatStart {...props} /> : <OnlineStart {...props} />}
      <nav className="wood-links" aria-label="Meer">
        <button type="button" onClick={() => setHotseat(!hotseat)}>
          {hotseat ? 'Online spelen' : 'Aan één scherm spelen'}
        </button>
        <GuideButton>Zo werkt Eiland</GuideButton>
      </nav>
    </Pregame>
  );
}

/** Spellen waar je nog in zit: terug naar je kamer, of verder aan één scherm. */
function Resume({ savedSessions, savedHotseat, onOnline, onResumeHotseat }: Props) {
  if (savedSessions.length === 0 && !savedHotseat) return null;
  return (
    <section className="panel resume" aria-label="Verder spelen">
      <h2>Verder spelen</h2>
      <div className="button-row">
        {savedSessions.map((s, i) => (
          <button
            key={s.code}
            type="button"
            className={i === 0 ? 'primary' : undefined}
            onClick={() => onOnline({ kind: 'resume', code: s.code, token: s.token })}
          >
            {savedSessions.length === 1 ? 'Terug naar kamer ' : 'Kamer '}
            <span className="code">{s.code}</span>
          </button>
        ))}
        {savedHotseat && (
          <button type="button" className={savedSessions.length === 0 ? 'primary' : undefined} onClick={onResumeHotseat}>
            Aan één scherm ({savedHotseat.state.turn > 0 ? `beurt ${savedHotseat.state.turn}` : 'opbouwronde'})
          </button>
        )}
      </div>
    </section>
  );
}

function OnlineStart({ initialCode, onOnline, onInvite }: Props) {
  const [name, setName] = useState(loadName);
  const [pin, setPin] = useState(loadPin);
  const [code, setCode] = useState(initialCode ?? '');
  const [tried, setTried] = useState(false);
  const validName = cleanName(name);
  const validPin = cleanPin(pin);
  const validCode = cleanRoomCode(code);

  return (
    <section className="panel start-panel" aria-label="Online spelen">
      <label className="field">
        Jouw naam
        <input
          className="big-input"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          placeholder="bijv. Anna"
          autoComplete="nickname"
          aria-invalid={tried && !validName ? true : undefined}
        />
      </label>
      <PinInput label="Pincode" hint={PIN_HINT} value={pin} onChange={setPin} invalid={tried && !validPin} />
      {tried && (!validName || !validPin) && (
        <p className="field-error">{!validName ? 'Vul eerst je naam in.' : 'Kies een pincode van 4 cijfers.'}</p>
      )}
      <button
        type="button"
        className="primary big"
        onClick={() => {
          setTried(true);
          if (!validName || !validPin) return;
          saveName(validName);
          savePin(validPin);
          onOnline({ kind: 'create', name: validName, pin: validPin });
        }}
      >
        Nieuwe kamer maken
      </button>
      <p className="divider-text">of doe mee met een code</p>
      <form
        className="code-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (validName) saveName(validName);
          if (validPin) savePin(validPin);
          if (validCode) onInvite(validCode);
        }}
      >
        <input
          value={code}
          maxLength={ROOM_CODE_LENGTH}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABCDE"
          className="code-input"
          aria-label="Kamercode"
          autoCapitalize="characters"
          spellCheck={false}
        />
        <button type="submit" disabled={!validCode}>
          Meedoen
        </button>
      </form>
    </section>
  );
}

function HotseatStart({ onHotseat }: Props) {
  const [count, setCount] = useState(4);
  const [names, setNames] = useState(DEFAULT_NAMES);
  const [seed, setSeed] = useState('');
  const [rules, setRules] = useState<HouseRulesValue>(DEFAULT_RULES);
  const [training, setTraining] = useState(false);

  return (
    <form
      className="panel start-panel"
      aria-label="Aan één scherm spelen"
      onSubmit={(e) => {
        e.preventDefault();
        const chosen = names.slice(0, count).map((n, i) => n.trim() || `Speler ${i + 1}`);
        onHotseat(chosen, seed.trim() || undefined, {
          victoryPointsToWin: rules.victoryPoints,
          discardLimit: rules.discardLimit,
          friendlyRobber: rules.friendlyRobber,
          training,
        });
      }}
    >
      <h2>Aan één scherm</h2>
      <p className="muted small">Iedereen speelt op dit apparaat en geeft het door aan wie aan de beurt is.</p>
      <div className="setting-row">
        <span className="setting-label" id="count-label">
          Spelers
        </span>
        <div className="seg" role="group" aria-labelledby="count-label">
          {[3, 4, 5, 6].map((n) => (
            <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      {count >= 5 && <p className="muted small">Met 5 of 6 spelers: groter eiland, meer kaarten en een bouwronde na elke beurt.</p>}
      <fieldset className="names">
        <legend className="setting-label">Namen (in beurtvolgorde)</legend>
        {names.slice(0, count).map((name, i) => (
          <label key={i} className="name-input">
            <span className="player-dot" style={{ background: PLAYER_COLORS[i] }} aria-hidden />
            <input
              value={name}
              maxLength={MAX_NAME_LENGTH}
              aria-label={`Naam speler ${i + 1}`}
              onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))}
            />
          </label>
        ))}
      </fieldset>
      <label className="checkbox">
        <input type="checkbox" checked={training} onChange={(e) => setTraining(e.target.checked)} />
        Training: advies van de ultra-bot
      </label>
      {training && <p className="muted small">{TRAINING_NOTE}</p>}
      <details className="more">
        <summary>Huisregels</summary>
        <HouseRules value={rules} onChange={(change) => setRules({ ...rules, ...change })} />
      </details>
      <details className="more">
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
  );
}
