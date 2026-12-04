import { cleanName, cleanPin, cleanRoomCode, MAX_NAME_LENGTH, ROOM_CODE_LENGTH, type MyGame } from '@catan-online/protocol';
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import { TRAINING_NOTE } from '../game/settings';
import type { HotseatGame, HouseRules as HouseRulesOptions } from '../game/useHotseatGame';
import type { Intent } from '../online/client';
import { loadName, loadPin, loadSessions, rememberSessions, saveName, savePin, type StoredSession } from '../online/session';
import { GuideButton } from './Guide';
import { DEFAULT_RULES, HouseRules, type HouseRulesValue } from './HouseRules';
import { findMyGames, myGamesMessage, PIN_HINT, PinInput } from './Pin';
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

/** Opgehaald met naam en pincode: de spellen (met wat erover te zeggen valt) en hoeveel er op slot zitten. */
interface Found {
  games: MyGame[];
  locked: number;
}

/** Beginscherm: een kamer maken of meedoen met een code. Instellingen kies je in de wachtkamer. */
export function StartScreen(props: Props) {
  const [hotseat, setHotseat] = useState(false);
  const [sessions, setSessions] = useState(props.savedSessions);
  const [found, setFound] = useState<Found | null>(null);
  const resumeRef = useRef<HTMLElement>(null);

  // Net opgehaald: de lijst staat bovenaan; daarheen scrollen en de eerste knop klaarzetten.
  useEffect(() => {
    if (!found) return;
    const el = resumeRef.current;
    el?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    el?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [found]);

  return (
    <Pregame>
      {props.message && (
        <p className="notice panel" role="status">
          {props.message}
        </p>
      )}
      <Resume {...props} savedSessions={sessions} found={found} sectionRef={resumeRef} />
      {hotseat ? (
        <HotseatStart {...props} />
      ) : (
        <OnlineStart
          {...props}
          onFound={(result) => {
            rememberSessions(result.games);
            setSessions(loadSessions());
            setFound(result);
          }}
        />
      )}
      <nav className="wood-links" aria-label="Meer">
        <button type="button" onClick={() => setHotseat(!hotseat)}>
          {hotseat ? 'Online spelen' : 'Aan één scherm spelen'}
        </button>
        <GuideButton>Zo werkt Eiland</GuideButton>
      </nav>
    </Pregame>
  );
}

/** "Jij bent aan zet · beurt 12 · met Anna en Bram" */
export function gameSummary(game: MyGame): string {
  const stage = game.status === 'lobby' ? 'wachtkamer' : game.turn === 0 ? 'opbouwronde' : `beurt ${game.turn}`;
  const names = game.others.length > 1 ? `${game.others.slice(0, -1).join(', ')} en ${game.others.at(-1)}` : game.others[0];
  return [game.yourTurn && 'Jij bent aan zet', stage, names && `met ${names}`].filter(Boolean).join(' · ');
}

/** Spellen waar je nog in zit: terug naar je kamer, of verder aan één scherm. */
function Resume({
  savedSessions,
  savedHotseat,
  onOnline,
  onResumeHotseat,
  found,
  sectionRef,
}: Props & { found: Found | null; sectionRef: Ref<HTMLElement> }) {
  if (savedSessions.length === 0 && !savedHotseat) return null;
  return (
    <section className="panel resume" aria-label="Verder spelen" ref={sectionRef}>
      <h2>Verder spelen</h2>
      {found && (
        <p className="muted small" role="status">
          {found.games.length === 1 ? '1 spel gevonden' : `${found.games.length} spellen gevonden`} met je naam en pincode.
        </p>
      )}
      <div className="button-row">
        {savedSessions.map((s, i) => {
          const game = found?.games.find((g) => g.code === s.code);
          return (
            <button
              key={s.code}
              type="button"
              className={[i === 0 && 'primary', game && 'resume-game', game?.yourTurn && 'your-turn'].filter(Boolean).join(' ') || undefined}
              onClick={() => onOnline({ kind: 'resume', code: s.code, token: s.token })}
            >
              <span>
                {savedSessions.length === 1 ? 'Terug naar kamer ' : 'Kamer '}
                <span className="code">{s.code}</span>
              </span>
              {game && <span className="resume-info">{gameSummary(game)}</span>}
            </button>
          );
        })}
        {savedHotseat && (
          <button type="button" className={savedSessions.length === 0 ? 'primary' : undefined} onClick={onResumeHotseat}>
            Aan één scherm ({savedHotseat.state.turn > 0 ? `beurt ${savedHotseat.state.turn}` : 'opbouwronde'})
          </button>
        )}
      </div>
      {found && found.locked > 0 && (
        <p className="notice small">
          {found.locked === 1 ? 'Nog 1 spel' : `Nog ${found.locked} spellen`} met deze naam {found.locked === 1 ? 'zit' : 'zitten'} even op slot
          (te vaak een verkeerde pincode). Probeer het over 5 minuten nog eens.
        </p>
      )}
    </section>
  );
}

function OnlineStart({ initialCode, onOnline, onInvite, onFound }: Props & { onFound: (found: Found) => void }) {
  const [name, setName] = useState(loadName);
  const [pin, setPin] = useState(loadPin);
  const [code, setCode] = useState(initialCode ?? '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const validName = cleanName(name);
  const validPin = cleanPin(pin);
  const validCode = cleanRoomCode(code);

  const findGames = async () => {
    if (busy) return;
    if (!validName || !validPin) {
      setLookupError(!validName ? 'Vul eerst je naam in.' : 'Vul je pincode van 4 cijfers in.');
      return;
    }
    setBusy(true);
    setLookupError(null);
    const result = await findMyGames(validName, validPin);
    setBusy(false);
    if ('games' in result) {
      saveName(validName);
      savePin(validPin);
      onFound({ games: result.games, locked: result.locked ?? 0 });
    } else {
      setLookupError(myGamesMessage(result));
    }
  };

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
      <p className="divider-text">speel je al mee?</p>
      <button type="button" className="big" disabled={busy} onClick={() => void findGames()}>
        {busy ? 'Even zoeken…' : 'Mijn spellen ophalen'}
      </button>
      {lookupError && (
        <p className="field-error lookup-error" role="alert">
          {lookupError}
        </p>
      )}
      <p className="muted small">Met je naam en pincode vind je je spellen terug, ook op een ander apparaat of via het icoon op je beginscherm.</p>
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
