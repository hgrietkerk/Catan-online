import {
  publicPoints,
  RESOURCES,
  totalResources,
  type Action,
  type DevCardType,
  type GameState,
  type PlayerId,
  type Resource,
} from '@catan-online/engine';
import { useEffect, useRef } from 'react';
import { DEV_CARD_HELP, DEV_CARD_LABEL, PLAYER_COLORS, RESOURCE_ICON } from '../game/labels';
import type { LogEntry } from '../game/useHotseatGame';
import { ResourceChip } from './ResourcePicker';

export function PlayerDot({ player }: { player: PlayerId }) {
  return <span className="player-dot" style={{ background: PLAYER_COLORS[player] }} aria-hidden />;
}

export function PlayerList({ state, names }: { state: GameState; names: string[] }) {
  return (
    <ul className="player-list">
      {state.players.map((p) => {
        const knights = p.playedDevCards.filter((c) => c === 'knight').length;
        const active = state.currentPlayer === p.id && state.phase !== 'gameOver';
        return (
          <li key={p.id} className={active ? 'active' : undefined} aria-current={active ? 'true' : undefined}>
            <div className="player-name">
              <PlayerDot player={p.id} />
              <strong>{names[p.id]}</strong>
              <span className="points" title="Zichtbare punten">
                {publicPoints(state, p.id)} ★
              </span>
            </div>
            <div className="player-stats">
              <span title="Grondstofkaarten">🂠 {totalResources(p.hand)}</span>
              <span title="Ontwikkelingskaarten (verborgen)">🃏 {p.devCards.length}</span>
              <span title="Gespeelde ridders">⚔️ {knights}</span>
              {state.longestRoadHolder === p.id && <span className="badge">Langste route</span>}
              {state.largestArmyHolder === p.id && <span className="badge">Riddermacht</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function BankInfo({ state }: { state: GameState }) {
  return (
    <div className="bank" aria-label="Bank">
      <span className="muted">Bank</span>
      {RESOURCES.map((r) => (
        <ResourceChip key={r} resource={r} count={state.bank[r]} dim={state.bank[r] === 0} />
      ))}
      <span className="chip" title="Ontwikkelingskaarten op de stapel">
        🃏 <span className="chip-count">{state.devDeck.length}</span>
      </span>
    </div>
  );
}

export function Hand({ state, player, names }: { state: GameState; player: PlayerId; names: string[] }) {
  const me = state.players[player]!;
  const grouped = new Map<DevCardType, { total: number; fresh: number }>();
  for (const c of me.devCards) {
    const g = grouped.get(c.type) ?? { total: 0, fresh: 0 };
    g.total++;
    if (c.boughtOnTurn === state.turn) g.fresh++;
    grouped.set(c.type, g);
  }
  return (
    <section className="hand" aria-label={`Hand van ${names[player]}`}>
      <h3>
        <PlayerDot player={player} /> Hand van {names[player]}
      </h3>
      <div className="hand-cards">
        {RESOURCES.map((r) => (
          <ResourceChip key={r} resource={r} count={me.hand[r]} dim={me.hand[r] === 0} />
        ))}
      </div>
      {grouped.size > 0 && (
        <ul className="dev-list">
          {[...grouped].map(([type, g]) => (
            <li key={type} title={DEV_CARD_HELP[type]}>
              {DEV_CARD_LABEL[type]} ×{g.total}
              {g.fresh > 0 && <span className="muted"> (nieuw: {g.fresh})</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        Stukken over: {me.pieces.roads} wegen · {me.pieces.settlements} dorpen · {me.pieces.cities} steden
      </p>
    </section>
  );
}

export function Log({ entries }: { entries: LogEntry[] }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.at(-1)?.id]);
  return (
    <section className="log" aria-label="Logboek">
      <h3>Logboek</h3>
      <ol ref={ref}>
        {entries.map((e) => (
          <li key={e.id}>{e.text}</li>
        ))}
      </ol>
    </section>
  );
}

/** Kleine helper: zit een actie van dit type in de legale lijst? */
export function has(legal: Action[], type: Action['type']): boolean {
  return legal.some((a) => a.type === type);
}

export function resourceIcons(list: Resource[]): string {
  return list.map((r) => RESOURCE_ICON[r]).join(' ');
}
