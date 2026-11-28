import { STANDARD_GRAPH, type Action, type PlayerId, type PlayerView } from '@catan-online/engine';
import { useMemo, useState, type ReactNode } from 'react';
import type { GameEvent } from '@catan-online/engine';
import { describeEvent, PLAYER_COLORS } from '../game/labels';
import { computeStats } from '../game/stats';
import { useGameFeedback } from '../game/useGameFeedback';
import type { LogEntry } from '../game/useHotseatGame';
import { ActionPanel, type BuildMode, type Responder } from './ActionPanel';
import { Board, type Highlights } from './Board';
import { DiceStats } from './DiceStats';
import { describeRules } from './HouseRules';
import { InfoTabs } from './InfoTabs';
import { MobileBar } from './MobileBar';
import { TurnClock } from './TurnClock';
import { BankInfo, Hand, Log, PlayerDot, PlayerList } from './Panels';
import { FinalSummary, StatsPanel } from './StatsPanel';

export interface GameTableProps {
  view: PlayerView;
  /** De speler achter dit scherm; `null` = toeschouwer. */
  me: PlayerId | null;
  legal: Action[];
  names: string[];
  /** Alle (voor deze kijker gefilterde) events: bron voor logboek, statistieken en dobbelstenen. */
  events: GameEvent[];
  /** Eerste regel van het logboek. */
  intro: string;
  /** Wijzigt wanneer de speler achter dit scherm iets moet doen (voor het beurtsignaal). Standaard: legale acties. */
  attentionKey?: string | null;
  dispatch: (player: PlayerId, action: Action) => boolean;
  responders: Responder[];
  online?: boolean;
  connected?: boolean[];
  bots?: boolean[];
  autopilot?: boolean[];
  /** Online: aftelklok (lokale tijd) en de totale beurttijd in seconden. */
  timer?: { deadline: number; waitingFor: PlayerId[] } | null;
  turnSeconds?: number | null;
  /** Vervangt actiepaneel en hand (bijv. "geef het apparaat door"). */
  cover?: ReactNode;
  /** Meldingen boven het actiepaneel (fouten, verbindingsstatus). */
  banner?: ReactNode;
  subtitle: ReactNode;
  headerActions: ReactNode;
  /** Extra blok in de zijbalk, bijv. chat. */
  sideExtra?: ReactNode;
  gameOverActions: ReactNode;
}

const EMPTY: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };

export function GameTable(props: GameTableProps) {
  const { view, me, legal, names, dispatch, cover } = props;
  const [mode, setMode] = useState<BuildMode>(null);

  const highlights = useMemo<Highlights>(() => {
    if (cover) return EMPTY;
    const h: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
    const vertexAction =
      view.phase === 'setupSettlement' || mode === 'settlement' ? 'placeSettlement' : mode === 'city' ? 'buildCity' : null;
    const edgeAction = view.phase === 'setupRoad' || view.phase === 'roadBuilding' || mode === 'road' ? 'placeRoad' : null;
    for (const a of legal) {
      if ((a.type === 'placeSettlement' || a.type === 'buildCity') && a.type === vertexAction) h.vertices.add(a.vertex);
      if (a.type === 'placeRoad' && a.type === edgeAction) h.edges.add(a.edge);
      if (a.type === 'moveRobber') h.hexes.add(a.hex);
    }
    return h;
  }, [legal, mode, view.phase, cover]);

  const stats = useMemo(() => computeStats(props.events, view.players.length), [props.events, view.players.length]);
  const log = useMemo<LogEntry[]>(() => {
    const entries: LogEntry[] = [{ id: 0, turn: 0, text: props.intro }];
    props.events.forEach((e, i) => {
      const text = describeEvent(e, names);
      if (text) entries.push({ id: i + 1, turn: 0, text });
    });
    return entries.slice(-300);
  }, [props.events, props.intro, names]);

  // Tegels die bij de laatste worp opbrachten (voor de zwevende "+").
  const flash = useMemo(() => {
    const last = stats.rolls.at(-1);
    if (last === undefined || last === 7) return undefined;
    const hexes = view.board.hexes.flatMap((tile, h) => {
      if (tile.number !== last || h === view.robber) return [];
      const built = STANDARD_GRAPH.hexes[h]!.vertices.some((v) => view.vertices[v] !== null);
      return built ? [h] : [];
    });
    return { id: stats.rolls.length, hexes };
    // Alleen opnieuw bij een nieuwe worp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats.rolls.length]);

  const mustDiscard = me !== null && (view.pendingDiscards[me] ?? 0) > 0;
  const myMove = view.phase !== 'gameOver' && (legal.length > 0 || mustDiscard);
  const attention = props.attentionKey !== undefined ? props.attentionKey : myMove ? 'mine' : null;
  const { soundOn, toggleSound } = useGameFeedback(props.events, me, attention);

  const act = (action: Action) => {
    if (me !== null && dispatch(me, action)) setMode(null);
  };
  const actor = me ?? view.currentPlayer;

  return (
    <div className="game" style={{ ['--actor' as string]: PLAYER_COLORS[actor] }}>
      <header className="topbar">
        <h1>Eiland</h1>
        <span className="muted">{props.subtitle}</span>
        {describeRules(view.config) && <span className="badge muted-badge">{describeRules(view.config)}</span>}
        <div className="spacer" />
        <button
          type="button"
          className="sound-toggle"
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Geluid uitzetten' : 'Geluid aanzetten'}
          title={soundOn ? 'Geluid uitzetten' : 'Geluid aanzetten'}
          onClick={toggleSound}
        >
          {soundOn ? '🔊' : '🔇'}
        </button>
        {props.headerActions}
      </header>

      <main className="layout">
        <div className="board-wrap">
          <Board
            state={view}
            highlights={highlights}
            flash={flash}
            onVertex={(vertex) => act(mode === 'city' ? { type: 'buildCity', vertex } : { type: 'placeSettlement', vertex })}
            onEdge={(edge) => act({ type: 'placeRoad', edge })}
            onHex={(hex) => act({ type: 'moveRobber', hex })}
          />
          <BankInfo view={view} />
        </div>

        <aside className="side">
          {props.banner}
          {props.timer && props.turnSeconds && view.phase !== 'gameOver' && (
            <TurnClock timer={props.timer} names={names} me={me} total={props.turnSeconds} />
          )}
          {cover}
          {!cover && me !== null && view.phase !== 'gameOver' && (
            <>
              <ActionPanel
                view={view}
                me={me}
                names={names}
                legal={legal}
                dispatch={(p, a) => {
                  const ok = dispatch(p, a);
                  if (ok) setMode(null);
                  return ok;
                }}
                mode={mode}
                setMode={setMode}
                responders={props.responders}
                online={props.online}
              />
              {view.me && <Hand me={view.me} turn={view.turn} name={names[me] ?? ''} />}
            </>
          )}
          {me === null && view.phase !== 'gameOver' && (
            <section className="actions">
              <h2>
                <PlayerDot player={view.currentPlayer} /> {names[view.currentPlayer]} is aan de beurt
              </h2>
              <p className="hint">Je kijkt mee als toeschouwer.</p>
            </section>
          )}
          <PlayerList
            view={view}
            names={names}
            connected={props.connected}
            you={props.online ? me : undefined}
            bots={props.bots}
            autopilot={props.autopilot}
          />
          {props.sideExtra}
          <InfoTabs
            log={<Log entries={log} />}
            stats={<StatsPanel stats={stats} names={names} view={view} />}
            dice={<DiceStats rolls={stats.rolls} />}
          />
        </aside>
      </main>

      {!cover && me !== null && view.phase !== 'gameOver' && (
        <MobileBar
          view={view}
          me={me}
          names={names}
          legal={legal}
          dispatch={(p, a) => {
            const ok = dispatch(p, a);
            if (ok) setMode(null);
            return ok;
          }}
        />
      )}

      {view.phase === 'gameOver' && view.winner !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="winner-title">
          <div className="dialog">
            <h2 id="winner-title">🏆 {names[view.winner]} wint!</h2>
            <FinalSummary stats={stats} names={names} view={view} />
            <p className="muted small">
              {stats.rolls.length} worpen · {stats.totals.reduce((a, b) => a + b, 0)} grondstoffen opgebracht. Meer
              cijfers onder "Statistieken".
            </p>
            {props.gameOverActions}
          </div>
        </div>
      )}
    </div>
  );
}
