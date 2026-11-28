import type { Action, PlayerId, PlayerView } from '@catan-online/engine';
import { useMemo, useState, type ReactNode } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import type { LogEntry } from '../game/useHotseatGame';
import { ActionPanel, type BuildMode, type Responder } from './ActionPanel';
import { Board, type Highlights } from './Board';
import { DiceStats } from './DiceStats';
import { TurnClock } from './TurnClock';
import { BankInfo, Hand, Log, PlayerDot, PlayerList } from './Panels';

export interface GameTableProps {
  view: PlayerView;
  /** De speler achter dit scherm; `null` = toeschouwer. */
  me: PlayerId | null;
  legal: Action[];
  names: string[];
  log: LogEntry[];
  rolls: number[];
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

  const act = (action: Action) => {
    if (me !== null && dispatch(me, action)) setMode(null);
  };
  const actor = me ?? view.currentPlayer;

  return (
    <div className="game" style={{ ['--actor' as string]: PLAYER_COLORS[actor] }}>
      <header className="topbar">
        <h1>Eiland</h1>
        <span className="muted">{props.subtitle}</span>
        <div className="spacer" />
        {props.headerActions}
      </header>

      <main className="layout">
        <div className="board-wrap">
          <Board
            state={view}
            highlights={highlights}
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
          <DiceStats rolls={props.rolls} />
          <Log entries={props.log} />
        </aside>
      </main>

      {view.phase === 'gameOver' && view.winner !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="winner-title">
          <div className="dialog">
            <h2 id="winner-title">🏆 {names[view.winner]} wint!</h2>
            <ol className="ranking">
              {[...view.players]
                .sort((a, b) => (b.finalPoints ?? b.publicPoints) - (a.finalPoints ?? a.publicPoints))
                .map((p) => (
                  <li key={p.id}>
                    <PlayerDot player={p.id} /> {names[p.id]} — {p.finalPoints ?? p.publicPoints} punten
                  </li>
                ))}
            </ol>
            {props.gameOverActions}
          </div>
        </div>
      )}
    </div>
  );
}
