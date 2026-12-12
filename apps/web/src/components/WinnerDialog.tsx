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
  /** Naar de chat (online): de winnaar feliciteren, of napraten. */
  onChat?: () => void;
}

/** Na afloop: wie er won, de eindstand als balkjes en de prijzen. */
export function WinnerDialog({ view, names, me, stats, awards, actions, onViewBoard, onReview, onChat }: Props) {
  const winner = view.winner ?? view.currentPlayer;
  const points = (p: (typeof view.players)[number]) => p.finalPoints ?? p.publicPoints;
  const ranked = [...view.players].sort((a, b) => points(b) - points(a));
  const max = Math.max(1, ...ranked.map(points));
  const ref = useRef<HTMLDivElement>(null);
  // Focus zonder te scrollen: anders schuift een venster dat hoger is dan het scherm meteen een stukje op.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  // Escape sluit het venster (net als "Sluiten" bovenin en "Eerst het bord bekijken" onderaan).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onViewBoard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onViewBoard]);

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="winner-title"
      onClick={(e) => e.target === e.currentTarget && onViewBoard()}
    >
      <div className="dialog winner-dialog" ref={ref} tabIndex={-1}>
        <div className="winner-head">
          {/* Sluiten staat bovenin, want op een telefoon valt de rest van het venster onder de rand. */}
          <div className="winner-top">
            <span className="stamp">SPEL VOORBIJ</span>
            <button type="button" className="winner-close" onClick={onViewBoard} title="Sluiten en het eindbord bekijken">
              Sluiten
            </button>
          </div>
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
        {onChat && (
          <button type="button" className="review-open" onClick={onChat}>
            <span aria-hidden>💬</span> {winner === me ? 'Naar de chat' : `Feliciteer ${names[winner]} in de chat`}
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
