import { adviseAction, legalActions, viewFor, type PlayerId } from '@catan-online/engine';
import { useMemo, useState } from 'react';
import { useHotseatGame, type HotseatGame } from '../game/useHotseatGame';
import type { Responder } from './ActionPanel';
import { GameTable } from './GameTable';
import { PlayerDot } from './Panels';

interface Props {
  initial: HotseatGame;
  onExit: () => void;
}

/** Alle spelers aan één scherm. De speler die nu moet handelen ziet zijn eigen hand. */
export function HotseatScreen({ initial, onExit }: Props) {
  const { game, dispatch, error, clearError } = useHotseatGame(initial);
  const { state, names } = game;
  const [privacy, setPrivacy] = useState(true);
  const [revealedFor, setRevealedFor] = useState<PlayerId | null>(null);

  /** Bij afleggen de eerste speler die nog moet; anders de actieve speler. */
  const actor: PlayerId =
    state.phase === 'discard'
      ? state.pendingDiscards.findIndex((n) => n > 0)
      : state.phase === 'specialBuild'
        ? (state.buildQueue?.[0] ?? state.currentPlayer)
        : state.currentPlayer;

  const view = useMemo(() => viewFor(state, actor), [state, actor]);
  const legal = useMemo(() => legalActions(state, actor), [state, actor]);
  // Aan één scherm mag de actieve speler de reacties van de anderen invoeren.
  const responders = useMemo<Responder[]>(() => {
    const offer = state.tradeOffer;
    if (!offer) return [];
    return offer.responses.flatMap((r, player) =>
      r === 'pending'
        ? [{ player, canAccept: legalActions(state, player).some((a) => a.type === 'respondTrade' && a.accept) }]
        : [],
    );
  }, [state]);

  // Na de opbouw: afdekken tot de volgende speler bevestigt dat hij/zij het apparaat heeft.
  const hidden = privacy && state.turn > 0 && state.phase !== 'gameOver' && revealedFor !== actor;
  // Trainingsmodus: advies voor wie het apparaat nu heeft (alleen met wat die speler zelf ziet).
  const advice = useMemo(
    () => (game.training && !hidden && state.phase !== 'gameOver' ? adviseAction(state, actor, names) : null),
    [game.training, hidden, state, actor, names],
  );

  return (
    <GameTable
      view={view}
      me={actor}
      legal={legal}
      advice={advice}
      names={names}
      events={game.events}
      intro={`Nieuw spel met ${names.join(', ')}. ${names[0]} begint.`}
      attentionKey={state.turn > 0 && state.phase !== 'gameOver' ? `${state.turn}:${actor}` : null}
      dispatch={dispatch}
      responders={responders}
      subtitle={state.turn === 0 ? 'Opbouwronde' : `Beurt ${state.turn}`}
      info="Aan één scherm: geef het apparaat door aan wie aan zet is."
      headerActions={
        <>
          <label className="bar-check">
            <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /> Handen afschermen
          </label>
          <button
            type="button"
            className="bar-button"
            onClick={() => {
              if (state.phase === 'gameOver' || confirm('Dit spel stoppen en een nieuw spel beginnen?')) onExit();
            }}
          >
            Nieuw spel
          </button>
        </>
      }
      banner={
        error && (
          <div className="error" role="alert">
            {error}
            <button type="button" aria-label="Sluiten" onClick={clearError}>
              ×
            </button>
          </div>
        )
      }
      cover={
        hidden && (
          <section className="pass-device">
            <p>
              Geef het apparaat aan <PlayerDot player={actor} /> <strong>{names[actor]}</strong>.
            </p>
            <button type="button" className="primary big" onClick={() => setRevealedFor(actor)}>
              Ik ben {names[actor]} — toon mijn kaarten
            </button>
          </section>
        )
      }
      gameOverActions={
        <div className="rematch">
          <div className="button-row">
            <button type="button" className="primary big" onClick={onExit}>
              Nieuw spel
            </button>
          </div>
        </div>
      }
    />
  );
}
