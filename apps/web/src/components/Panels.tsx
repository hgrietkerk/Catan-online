import { RESOURCES, type Action, type PlayerId, type PlayerView } from '@catan-online/engine';
import { useEffect, useRef } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import type { LogEntry } from '../game/useHotseatGame';
import type { SocialProps } from './SocialLayer';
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
  /** Online: porren en dempen. */
  social?: SocialProps;
}

export function PlayerList({ view, names, connected, you, bots, autopilot, social }: PlayerListProps) {
  return (
    <ul className="player-list">
      {view.players.map((p) => {
        const active = view.currentPlayer === p.id && view.phase !== 'gameOver';
        const offline = connected && !connected[p.id];
        return (
          <li key={p.id} className={active ? 'active' : undefined} aria-current={active ? 'true' : undefined}>
            <div className="player-name">
              <span className={social?.speaking?.has(p.id) ? 'talk-ring speaking' : 'talk-ring'}>
                <PlayerDot player={p.id} />
              </span>
              <strong>{names[p.id]}</strong>
              {social?.inCall?.has(p.id) && (
                <span className="small" title="Doet mee met spraak/video" aria-label="in gesprek">
                  🎙️
                </span>
              )}
              {you === p.id && <span className="muted small">(jij)</span>}
              {bots?.[p.id] && <span className="badge muted-badge">bot</span>}
              {autopilot?.[p.id] && <span className="badge muted-badge" title="De bot speelt tijdelijk voor deze speler">bot speelt</span>}
              {offline && !autopilot?.[p.id] && <span className="offline small">offline</span>}
              {social && social.muted.has(p.id) && <span className="badge muted-badge">gedempt</span>}
              {social && you !== p.id && !bots?.[p.id] && (
                <span className="player-social">
                  {social.canPoke(p.id) && (
                    <button type="button" className="mini-button" onClick={() => social.onPoke(p.id)} title={`${names[p.id]} een seintje geven`}>
                      👉 Por
                    </button>
                  )}
                  <button
                    type="button"
                    className="mini-button"
                    aria-pressed={social.muted.has(p.id)}
                    onClick={() => social.onToggleMute(p.id)}
                    aria-label={social.muted.has(p.id) ? `${names[p.id]} niet meer dempen` : `${names[p.id]} dempen`}
                    title={social.muted.has(p.id) ? 'Niet meer dempen' : 'Dempen: chat, reacties en spraak van deze speler verbergen'}
                  >
                    {social.muted.has(p.id) ? '🔇' : '🔈'}
                  </button>
                </span>
              )}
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
        <span className="card-back mini" aria-hidden>
          ?
        </span>
        <span className="chip-count">{view.devDeckCount}</span>
      </span>
    </div>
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
