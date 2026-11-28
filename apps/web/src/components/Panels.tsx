import { RESOURCES, type Action, type DevCardType, type PlayerId, type PlayerView, type PrivatePlayerView } from '@catan-online/engine';
import { useEffect, useRef } from 'react';
import { DEV_CARD_HELP, DEV_CARD_LABEL, PLAYER_COLORS } from '../game/labels';
import type { LogEntry } from '../game/useHotseatGame';
import { ResourceChip } from './ResourcePicker';

export function PlayerDot({ player }: { player: PlayerId }) {
  return <span className="player-dot" style={{ background: PLAYER_COLORS[player] }} aria-hidden />;
}

interface PlayerListProps {
  view: PlayerView;
  names: string[];
  /** Online: wie is er verbonden (ontbreekt bij hot seat). */
  connected?: boolean[];
  /** Online: jouw eigen speler-id. */
  you?: PlayerId | null;
  /** Online: computerspelers en spelers voor wie de bot tijdelijk speelt. */
  bots?: boolean[];
  autopilot?: boolean[];
}

export function PlayerList({ view, names, connected, you, bots, autopilot }: PlayerListProps) {
  return (
    <ul className="player-list">
      {view.players.map((p) => {
        const active = view.currentPlayer === p.id && view.phase !== 'gameOver';
        const offline = connected && !connected[p.id];
        return (
          <li key={p.id} className={active ? 'active' : undefined} aria-current={active ? 'true' : undefined}>
            <div className="player-name">
              <PlayerDot player={p.id} />
              <strong>{names[p.id]}</strong>
              {you === p.id && <span className="muted small">(jij)</span>}
              {bots?.[p.id] && <span className="badge muted-badge">bot</span>}
              {autopilot?.[p.id] && <span className="badge muted-badge" title="De bot speelt tijdelijk voor deze speler">bot speelt</span>}
              {offline && !autopilot?.[p.id] && <span className="offline small">offline</span>}
              <span className="points" title="Zichtbare punten">
                {p.publicPoints} ★
              </span>
            </div>
            <div className="player-stats">
              <span title="Grondstofkaarten">🂠 {p.resourceCount}</span>
              <span title="Ontwikkelingskaarten (verborgen)">🃏 {p.devCardCount}</span>
              <span title="Gespeelde ridders">⚔️ {p.knightsPlayed}</span>
              <span title="Langste eigen route">🛤️ {p.longestRoadLength}</span>
              {view.longestRoadHolder === p.id && <span className="badge">Langste route</span>}
              {view.largestArmyHolder === p.id && <span className="badge">Riddermacht</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function BankInfo({ view }: { view: PlayerView }) {
  return (
    <div className="bank" aria-label="Bank">
      <span className="muted">Bank</span>
      {RESOURCES.map((r) => (
        <ResourceChip key={r} resource={r} count={view.bank[r]} dim={view.bank[r] === 0} />
      ))}
      <span className="chip" title="Ontwikkelingskaarten op de stapel">
        🃏 <span className="chip-count">{view.devDeckCount}</span>
      </span>
    </div>
  );
}

export function Hand({ me, turn, name }: { me: PrivatePlayerView; turn: number; name: string }) {
  const grouped = new Map<DevCardType, { total: number; fresh: number }>();
  for (const c of me.devCards) {
    const g = grouped.get(c.type) ?? { total: 0, fresh: 0 };
    g.total++;
    if (c.boughtOnTurn === turn) g.fresh++;
    grouped.set(c.type, g);
  }
  return (
    <section className="hand" aria-label={`Hand van ${name}`}>
      <h3>
        <PlayerDot player={me.id} /> Hand van {name}
        <span className="muted small hand-points">{me.totalPoints} punten</span>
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

/** Zit een actie van dit type in de legale lijst? */
export function has(legal: Action[], type: Action['type']): boolean {
  return legal.some((a) => a.type === type);
}
