import { cleanName, cleanPin, cleanRoomCode, gameName, MAX_NAME_LENGTH, roomLabel, ROOM_CODE_LENGTH, type LiveGame, type MyGame } from '@catan-online/protocol';
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import { TRAINING_NOTE } from '../game/settings';
import type { HotseatGame, HouseRules as HouseRulesOptions } from '../game/useHotseatGame';
import type { Intent } from '../online/client';
import { activityTime, activityTitle, liveSummary, useLiveGames } from '../online/liveGames';
import { gameSummary, refreshSeats } from '../online/myRooms';
import { loadName, loadPin, loadSessions, rememberSessions, saveName, savePin, type StoredSession } from '../online/session';
import { AdminPanel } from './AdminPanel';
import { GuideButton } from './Guide';
import { DEFAULT_RULES, HouseRules, type HouseRulesValue } from './HouseRules';
import { findMyGames, myGamesMessage, PIN_HINT, PinInput } from './Pin';
import { GameLabel, sameNames } from './RoomName';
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
  /** Hoe het ervoor staat in je bewaarde spellen (van de server, met je plekken als sleutel). */
  const [known, setKnown] = useState<MyGame[]>([]);
  const resumeRef = useRef<HTMLElement>(null);
  const live = useLiveGames();
  /** Net door de beheerder gestopt: meteen uit Nu bezig (de lijst ververst pas elke 30 seconden). */
  const [stopped, setStopped] = useState<string[]>([]);

  // Bij het openen: kamers die niet meer bestaan (opgeheven, gestopt, opgeruimd) uit Verder spelen halen.
  useEffect(() => {
    if (props.savedSessions.length === 0) return;
    let alive = true;
    void refreshSeats(props.savedSessions).then((games) => {
      if (!alive || !games) return;
      setSessions(loadSessions());
      setKnown(games);
    });
    return () => {
      alive = false;
    };
    // Eén keer bij het openen van het startscherm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      <Resume {...props} savedSessions={sessions} found={found} known={known} sectionRef={resumeRef} />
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
      <LiveGames games={live.filter((g) => !stopped.includes(g.code))} sessions={sessions} onOnline={props.onOnline} />
      <AdminPanel
        onStopped={(code) => {
          setStopped((list) => [...list, code]);
          // Zat je er zelf in, dan verdwijnt hij ook uit Verder spelen.
          void refreshSeats(loadSessions()).then((games) => {
            if (!games) return;
            setSessions(loadSessions());
            setKnown(games);
          });
        }}
      />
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
function Resume({
  savedSessions,
  savedHotseat,
  onOnline,
  onResumeHotseat,
  found,
  known,
  sectionRef,
}: Props & { found: Found | null; known: MyGame[]; sectionRef: Ref<HTMLElement> }) {
  if (savedSessions.length === 0 && !savedHotseat) return null;
  /** Wat de server over dit spel weet: net opgehaald met je pincode, of met je bewaarde plek. */
  const gameOf = (s: StoredSession) =>
    found?.games.find((g) => g.code === s.code) ?? known.find((g) => g.code === s.code && g.token === s.token);
  // Twee spellen met dezelfde naam (bijv. twee keer "Spel van Hans"): dan de code erbij.
  const twice = sameNames(
    savedSessions.map((s) => {
      const game = gameOf(s);
      return gameName(s.code, game?.title ?? s.title, game?.host ?? s.host);
    }),
  );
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
          const game = gameOf(s);
          const title = game?.title ?? s.title;
          const host = game?.host ?? s.host;
          const name = gameName(s.code, title, host);
          return (
            <button
              key={s.code}
              type="button"
              className={[i === 0 && 'primary', game && 'resume-game', game?.yourTurn && 'your-turn'].filter(Boolean).join(' ') || undefined}
              onClick={() => onOnline({ kind: 'resume', code: s.code, token: s.token })}
            >
              <span>
                {title || host ? (
                  <>
                    {savedSessions.length === 1 ? 'Terug naar ' : ''}
                    <GameLabel name={name} code={s.code} withCode={twice.has(name)} />
                  </>
                ) : (
                  <>
                    {savedSessions.length === 1 ? 'Terug naar kamer ' : 'Kamer '}
                    <span className="code">{s.code}</span>
                  </>
                )}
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

/**
 * Nu bezig: alle spellen die lopen, voor iedereen. Meekijken kan overal (je ziet het bord, de punten en het
 * gesprek, geen kaarten); in een spel waar je zelf in zit, ga je verder op je plek.
 */
export function LiveGames({
  games,
  sessions,
  onOnline,
  now,
}: {
  games: LiveGame[];
  sessions: StoredSession[];
  onOnline: (intent: Intent) => void;
  /** Voor de tests; anders de huidige tijd. */
  now?: number;
}) {
  if (games.length === 0) return null;
  const twice = sameNames(games.map((g) => gameName(g.code, g.title, g.host)));
  return (
    <section className="panel live-games" aria-labelledby="live-title">
      <h2 id="live-title">Nu bezig</h2>
      <p className="muted small">Kijk mee met een spel dat loopt. Je ziet het bord en de punten, niemands kaarten.</p>
      <ul className="live-list">
        {games.map((game) => {
          const mine = sessions.find((s) => s.code === game.code);
          const name = gameName(game.code, game.title, game.host);
          const label = `${roomLabel(game.code, game.title, game.host)}${twice.has(name) ? ` (${game.code})` : ''}`;
          return (
            <li key={game.code} className="live-game">
              <div className="live-head">
                <span>
                  <GameLabel name={name} code={game.code} withCode={twice.has(name)} />
                </span>
                <span className="live-info">{liveSummary(game)}</span>
                <span className="live-when">
                  Laatst actief{' '}
                  <time dateTime={new Date(game.at).toISOString()} title={activityTitle(game.at)}>
                    {activityTime(game.at, now)}
                  </time>
                </span>
              </div>
              <ul className="live-players" aria-label={`Spelers in ${label}`}>
                {game.players.map((p, i) => (
                  <li key={i} className={i === game.current ? 'is-current' : undefined}>
                    <span className="player-dot" style={{ background: PLAYER_COLORS[i] }} aria-hidden />
                    {p.name}
                    {p.bot && <span className="badge muted-badge">bot</span>}
                    <span className="live-points">{p.points} ★</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="live-watch"
                aria-label={mine ? `Verder spelen in ${label}` : `Meekijken in ${label}`}
                onClick={() => {
                  if (mine) return onOnline({ kind: 'resume', code: mine.code, token: mine.token });
                  const name = cleanName(loadName());
                  onOnline({ kind: 'watch', code: game.code, ...(name ? { name } : {}) });
                }}
              >
                {mine ? 'Verder spelen' : 'Meekijken'}
              </button>
            </li>
          );
        })}
      </ul>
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
          onChange={(e) => {
            setName(e.target.value);
            // Meteen bewaren: wie daarna bij Nu bezig op Meekijken tikt, praat in de chat met deze naam.
            const typed = cleanName(e.target.value);
            if (typed) saveName(typed);
          }}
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
