import type { Action, PlayerId, PlayerView } from '@catan-online/engine';
import { actingPlayer, PHASE_LABEL } from '../game/labels';
import { has, PlayerDot } from './Panels';

interface Props {
  view: PlayerView;
  me: PlayerId;
  names: string[];
  legal: Action[];
  dispatch: (player: PlayerId, action: Action) => boolean;
}

/** Vaste balk onderaan op smalle schermen: wie is aan zet, plus de belangrijkste knop. */
export function MobileBar({ view, me, names, legal, dispatch }: Props) {
  const current = actingPlayer(view);
  const myTurn = me === view.currentPlayer;
  const mustDiscard = (view.pendingDiscards[me] ?? 0) > 0;
  const scrollToActions = () => document.getElementById('acties')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  let primary: { label: string; onClick: () => void } | null = null;
  if (mustDiscard) primary = { label: 'Kaarten afleggen ↑', onClick: scrollToActions };
  else if (myTurn && has(legal, 'rollDice')) primary = { label: '🎲 Dobbelen', onClick: () => dispatch(me, { type: 'rollDice' }) };
  else if (myTurn && view.phase === 'main') primary = { label: 'Beurt beëindigen', onClick: () => dispatch(me, { type: 'endTurn' }) };
  else if (view.phase === 'specialBuild' && view.buildQueue[0] === me) {
    primary = { label: 'Klaar met bouwen', onClick: () => dispatch(me, { type: 'endTurn' }) };
  }
  else if (legal.length > 0) primary = { label: 'Jij bent aan zet ↑', onClick: scrollToActions };

  return (
    <div className="mobile-bar" role="region" aria-label="Snelle acties">
      <div className="mobile-bar-status">
        <PlayerDot player={current} />
        <span>
          <strong>{myTurn ? 'Jij' : names[current]}</strong> · {PHASE_LABEL[view.phase]}
        </span>
      </div>
      {primary ? (
        <button type="button" className="primary" onClick={primary.onClick}>
          {primary.label}
        </button>
      ) : (
        <button type="button" onClick={scrollToActions}>
          Acties ↑
        </button>
      )}
    </div>
  );
}
