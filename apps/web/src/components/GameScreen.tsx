import { legalActions, totalPoints, type PlayerId } from '@catan-online/engine';
import { useMemo, useState } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import { useHotseatGame, type HotseatGame } from '../game/useHotseatGame';
import { ActionPanel, type BuildMode } from './ActionPanel';
import { Board, type Highlights } from './Board';
import { DiceStats } from './DiceStats';
import { BankInfo, Hand, Log, PlayerDot, PlayerList } from './Panels';

interface Props {
  initial: HotseatGame;
  onNewGame: () => void;
}

export function GameScreen({ initial, onNewGame }: Props) {
  const { game, dispatch, error, clearError } = useHotseatGame(initial);
  const { state, names } = game;
  const [mode, setMode] = useState<BuildMode>(null);
  const [privacy, setPrivacy] = useState(true);
  const [revealedFor, setRevealedFor] = useState<PlayerId | null>(null);

  /** Wie moet nu iets doen? Bij afleggen de eerste speler die nog moet; anders de actieve speler. */
  const actor: PlayerId =
    state.phase === 'discard' ? state.pendingDiscards.findIndex((n) => n > 0) : state.currentPlayer;

  const legal = useMemo(() => legalActions(state, actor), [state, actor]);

  const highlights = useMemo<Highlights>(() => {
    const h: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
    const want = {
      vertex: state.phase === 'setupSettlement' || mode === 'settlement' ? 'placeSettlement' : mode === 'city' ? 'buildCity' : null,
      edge: state.phase === 'setupRoad' || state.phase === 'roadBuilding' || mode === 'road' ? 'placeRoad' : null,
    };
    for (const a of legal) {
      if (a.type === want.vertex && (a.type === 'placeSettlement' || a.type === 'buildCity')) h.vertices.add(a.vertex);
      if (a.type === want.edge && a.type === 'placeRoad') h.edges.add(a.edge);
      if (a.type === 'moveRobber') h.hexes.add(a.hex);
    }
    return h;
  }, [legal, mode, state.phase]);

  const act = (action: Parameters<typeof dispatch>[1]) => {
    if (dispatch(actor, action)) setMode(null);
  };

  // Na de opbouw: scherm afdekken tot de volgende speler bevestigt dat hij/zij het apparaat heeft.
  const hidden = privacy && state.turn > 0 && state.phase !== 'gameOver' && revealedFor !== actor;

  return (
    <div className="game" style={{ ['--actor' as string]: PLAYER_COLORS[actor] }}>
      <header className="topbar">
        <h1>Eiland</h1>
        <span className="muted">{state.turn === 0 ? 'Opbouwronde' : `Beurt ${state.turn}`}</span>
        <div className="spacer" />
        <label className="small">
          <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /> Handen afschermen
        </label>
        <button
          type="button"
          onClick={() => {
            if (state.phase === 'gameOver' || confirm('Dit spel stoppen en een nieuw spel beginnen?')) onNewGame();
          }}
        >
          Nieuw spel
        </button>
      </header>

      <main className="layout">
        <div className="board-wrap">
          <Board
            state={state}
            highlights={hidden ? EMPTY : highlights}
            onVertex={(vertex) =>
              act(mode === 'city' ? { type: 'buildCity', vertex } : { type: 'placeSettlement', vertex })
            }
            onEdge={(edge) => act({ type: 'placeRoad', edge })}
            onHex={(hex) => act({ type: 'moveRobber', hex })}
          />
          <BankInfo state={state} />
        </div>

        <aside className="side">
          {error && (
            <div className="error" role="alert">
              {error}
              <button type="button" aria-label="Sluiten" onClick={clearError}>
                ×
              </button>
            </div>
          )}
          {!hidden && state.phase !== 'gameOver' && (
            <>
              <ActionPanel
                state={state}
                names={names}
                actor={actor}
                legal={legal}
                dispatch={(p, a) => {
                  const ok = dispatch(p, a);
                  if (ok) setMode(null);
                  return ok;
                }}
                mode={mode}
                setMode={setMode}
              />
              <Hand state={state} player={actor} names={names} />
            </>
          )}
          {hidden && (
            <section className="pass-device">
              <p>
                Geef het apparaat aan <PlayerDot player={actor} /> <strong>{names[actor]}</strong>.
              </p>
              <button type="button" className="primary big" onClick={() => setRevealedFor(actor)}>
                Ik ben {names[actor]} — toon mijn kaarten
              </button>
            </section>
          )}
          <PlayerList state={state} names={names} />
          <DiceStats rolls={game.rolls} />
          <Log entries={game.log} />
        </aside>
      </main>

      {state.phase === 'gameOver' && state.winner !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="winner-title">
          <div className="dialog">
            <h2 id="winner-title">
              🏆 {names[state.winner]} wint!
            </h2>
            <ol className="ranking">
              {[...state.players]
                .sort((a, b) => totalPoints(state, b.id) - totalPoints(state, a.id))
                .map((p) => (
                  <li key={p.id}>
                    <PlayerDot player={p.id} /> {names[p.id]} — {totalPoints(state, p.id)} punten
                  </li>
                ))}
            </ol>
            <button type="button" className="primary" onClick={onNewGame}>
              Nieuw spel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const EMPTY: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
