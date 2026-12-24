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

/** Per speler: hoeveel ontwikkelingskaarten gekocht (gespeeld of nog in de hand) en hoeveel daarvan punten waren. */
export interface DevCardTally {
  player: PlayerId;
  bought: number;
  points: number;
}

/**
 * Ontwikkelingskaarten na afloop, in de volgorde van `order`. Bij het einde zijn de punten op tafel bekend
 * (`finalPoints`): wat daarvan niet open lag, waren puntkaarten. Spelers zonder kaarten vallen weg.
 */
export function devCardTally(view: PlayerView, order: PlayerId[] = view.players.map((p) => p.id)): DevCardTally[] {
  return order.flatMap((id) => {
    const p = view.players[id];
    if (!p) return [];
    const bought = p.devCardCount + p.playedDevCards.length;
    const points = p.finalPoints === null ? 0 : Math.max(0, p.finalPoints - p.publicPoints);
    return bought > 0 ? [{ player: id, bought, points }] : [];
  });
}

/** "9 gekocht, 3 punten" / "1 gekocht, geen punt". */
export function tallyText(t: DevCardTally): string {
  const points = t.points === 0 ? 'geen punt' : `${t.points} ${t.points === 1 ? 'punt' : 'punten'}`;
  return `${t.bought} gekocht, ${points}`;
}

/** Na afloop: wie er won, de eindstand als balkjes, de ontwikkelingskaarten en de prijzen. */
export function WinnerDialog({ view, names, me, stats, awards, actions, onViewBoard, onReview, onChat }: Props) {
  const winner = view.winner ?? view.currentPlayer;
  const points = (p: (typeof view.players)[number]) => p.finalPoints ?? p.publicPoints;
  const ranked = [...view.players].sort((a, b) => points(b) - points(a));
  const max = Math.max(1, ...ranked.map(points));
  const tally = devCardTally(
    view,
    ranked.map((p) => p.id),
  );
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

        {tally.length > 0 && (
          <div className="winner-devcards">
            <h3>Ontwikkelingskaarten</h3>
            <ul>
              {tally.map((t) => (
                <li key={t.player}>
                  <span className="player-dot" style={{ background: PLAYER_COLORS[t.player] }} aria-hidden />
                  <span className="winner-devcards-name">{names[t.player]}</span>
                  <span className="winner-devcards-count">{tallyText(t)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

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
