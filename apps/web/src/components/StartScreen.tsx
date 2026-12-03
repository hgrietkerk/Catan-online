import { cleanName, cleanRoomCode, MAX_NAME_LENGTH, ROOM_CODE_LENGTH } from '@catan-online/protocol';
import { useState } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import type { HotseatGame, HouseRules as HouseRulesOptions } from '../game/useHotseatGame';
import { GuideButton } from './Guide';
import { DEFAULT_RULES, HouseRules, type HouseRulesValue } from './HouseRules';
import { StartBackdrop } from './StartBackdrop';
import type { Intent } from '../online/client';
import { loadName, saveName, type StoredSession } from '../online/session';

interface Props {
  savedHotseat: HotseatGame | null;
  /** Kamers waar je in zit (laatst gebruikt eerst). */
  savedSessions: StoredSession[];
  initialCode: string | null;
  message?: string;
  onHotseat: (names: string[], seed: string | undefined, rules: HouseRulesOptions) => void;
  onResumeHotseat: () => void;
  onOnline: (intent: Intent) => void;
}

const DEFAULT_NAMES = ['Anna', 'Bram', 'Cem', 'Dewi', 'Eva', 'Fenna'];

export function StartScreen(props: Props) {
  const [tab, setTab] = useState<'online' | 'hotseat'>(props.savedHotseat && !props.initialCode ? 'hotseat' : 'online');
  return (
    <div className="start start-home">
      <StartBackdrop />
      <header className="hero">
        <h1 className="hero-title">Eiland</h1>
        <p className="hero-tagline">voor supermannen</p>
      </header>
      <div className="dialog">
        <div className="start-intro">
          <p className="muted">Bouw, ruil en koloniseer — met 2 tot 6 spelers.</p>
          <GuideButton className="guide-open" />
        </div>
        {props.message && <p className="hint">{props.message}</p>}
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'online'} onClick={() => setTab('online')}>
            Online spelen
          </button>
          <button type="button" role="tab" aria-selected={tab === 'hotseat'} onClick={() => setTab('hotseat')}>
            Aan één scherm
          </button>
        </div>
        {tab === 'online' ? <OnlineStart {...props} /> : <HotseatStart {...props} />}
      </div>
    </div>
  );
}

function OnlineStart({ savedSessions, initialCode, onOnline }: Props) {
  const [name, setName] = useState(loadName);
  const [code, setCode] = useState(initialCode ?? '');
  const validName = cleanName(name);
  const validCode = cleanRoomCode(code);

  const go = (intent: Intent) => {
    if (validName) saveName(validName);
    onOnline(intent);
  };

  return (
    <div className="tab-panel">
      {savedSessions.length === 1 && (
        <div className="group">
          <p>Je zit nog in kamer <strong className="code">{savedSessions[0]!.code}</strong>.</p>
          <button type="button" className="primary" onClick={() => go({ kind: 'resume', code: savedSessions[0]!.code, token: savedSessions[0]!.token })}>
            Terug naar kamer {savedSessions[0]!.code}
          </button>
        </div>
      )}
      {savedSessions.length > 1 && (
        <div className="group">
          <p>Je spellen:</p>
          <div className="button-row my-rooms">
            {savedSessions.map((s, i) => (
              <button key={s.code} type="button" className={i === 0 ? 'primary' : undefined} onClick={() => go({ kind: 'resume', code: s.code, token: s.token })}>
                Kamer <span className="code">{s.code}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="field">
        Jouw naam
        <input
          value={name}
          maxLength={MAX_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          placeholder="bijv. Anna"
          autoComplete="nickname"
        />
      </label>

      <form
        className="group"
        onSubmit={(e) => {
          e.preventDefault();
          if (validName && validCode) go({ kind: 'join', code: validCode, name: validName });
        }}
      >
        <label className="field">
          Meedoen met een kamercode
          <input
            value={code}
            maxLength={ROOM_CODE_LENGTH}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCDE"
            className="code-input"
            autoCapitalize="characters"
            spellCheck={false}
          />
        </label>
        <button type="submit" className={initialCode ? 'primary big' : undefined} disabled={!validName || !validCode}>
          Meedoen
        </button>
      </form>

      <div className="group">
        <button
          type="button"
          className={initialCode ? undefined : 'primary big'}
          disabled={!validName}
          onClick={() => validName && go({ kind: 'create', name: validName })}
        >
          Nieuwe kamer maken
        </button>
        {!validName && <p className="muted small">Vul eerst je naam in.</p>}
      </div>
    </div>
  );
}

function HotseatStart({ savedHotseat, onHotseat, onResumeHotseat }: Props) {
  const [count, setCount] = useState(4);
  const [names, setNames] = useState(DEFAULT_NAMES);
  const [seed, setSeed] = useState('');
  const [rules, setRules] = useState<HouseRulesValue>(DEFAULT_RULES);

  return (
    <div className="tab-panel">
      {savedHotseat && (
        <div className="group">
          <p>
            Opgeslagen spel ({savedHotseat.names.join(', ')}
            {savedHotseat.state.turn > 0 ? `, beurt ${savedHotseat.state.turn}` : ', opbouwronde'}).
          </p>
          <button type="button" className="primary" onClick={onResumeHotseat}>
            Doorgaan
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const chosen = names.slice(0, count).map((n, i) => n.trim() || `Speler ${i + 1}`);
          onHotseat(chosen, seed.trim() || undefined, {
            victoryPointsToWin: rules.victoryPoints,
            discardLimit: rules.discardLimit,
            friendlyRobber: rules.friendlyRobber,
          });
        }}
      >
        <fieldset className="group">
          <legend>Aantal spelers</legend>
          {[3, 4, 5, 6].map((n) => (
            <label key={n} className="radio">
              <input type="radio" name="count" checked={count === n} onChange={() => setCount(n)} /> {n}
            </label>
          ))}
          {count >= 5 && (
            <p className="muted small">Met 5 of 6 spelers: groter eiland, meer kaarten en een bouwronde na elke beurt.</p>
          )}
        </fieldset>
        <fieldset className="group">
          <legend>Namen (in beurtvolgorde)</legend>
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
        <details className="group">
          <summary>Huisregels</summary>
          <HouseRules value={rules} onChange={(change) => setRules({ ...rules, ...change })} />
        </details>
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
  );
}
