import type { PlayerId, PlayerView } from '@catan-online/engine';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Award } from '../game/awards';
import { PLAYER_COLORS } from '../game/labels';
import type { GameStats } from '../game/stats';
import { Avatar } from './Avatar';

interface Props {
  view: PlayerView;
  names: string[];
  me: PlayerId | null;
  stats: GameStats;
  awards: Award[];
  /** "Nog een potje" en terug naar het begin. */
  actions: ReactNode;
  /** Venster dicht om het eindbord te bekijken. */
  onViewBoard: () => void;
  /** De terugblik van de ultra-bot openen (pech of eigen keuzes?), als die er kan zijn. */
  onReview?: () => void;
}

/** Na afloop: wie er won, de eindstand als balkjes en de prijzen. */
export function WinnerDialog({ view, names, me, stats, awards, actions, onViewBoard, onReview }: Props) {
  const winner = view.winner ?? view.currentPlayer;
  const points = (p: (typeof view.players)[number]) => p.finalPoints ?? p.publicPoints;
  const ranked = [...view.players].sort((a, b) => points(b) - points(a));
  const max = Math.max(1, ...ranked.map(points));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="winner-title">
      <div className="dialog winner-dialog" ref={ref} tabIndex={-1}>
        <div className="winner-head">
          <span className="stamp">SPEL VOORBIJ</span>
          <h2 id="winner-title">{winner === me ? 'Jij wint!' : `${names[winner]} wint!`}</h2>
        </div>

        <ol className="ranking" aria-label="Eindstand">
          {ranked.map((p) => (
            <li key={p.id}>
              <Avatar player={p.id} name={names[p.id] ?? ''} size={34} />
              <span className="ranking-name">
                {names[p.id]}
                {p.id === me && <span className="muted"> (jij)</span>}
              </span>
              <span className="ranking-bar" aria-hidden>
                <span style={{ width: `${Math.round((points(p) / max) * 100)}%`, background: PLAYER_COLORS[p.id] }} />
              </span>
              <span className="ranking-points">
                {points(p)}
                <span className="visually-hidden"> punten</span>
              </span>
            </li>
          ))}
        </ol>

        {awards.length > 0 && (
          <ul className="award-grid" aria-label="Prijzen">
            {awards.map((a) => (
              <li key={a.title}>
                <span className="award-title">
                  <span aria-hidden>{a.emoji}</span> {a.title}
                </span>
                <span className="award-who">{a.players.map((p) => names[p]).join(' en ')}</span>
                <span className="award-detail">{a.detail}</span>
              </li>
            ))}
          </ul>
        )}

        <p className="muted small">
          {stats.rolls.length} worpen · {stats.totals.reduce((a, b) => a + b, 0)} grondstoffen opgebracht. Meer cijfers in het logboek,
          onder Statistieken.
        </p>

        {onReview && (
          <button type="button" className="review-open" onClick={onReview}>
            <span aria-hidden>🔍</span> Terugblik: pech of eigen keuzes?
          </button>
        )}
        {actions}
        <button type="button" className="text-link" onClick={onViewBoard}>
          Eerst het bord bekijken
        </button>
      </div>
    </div>
  );
}
