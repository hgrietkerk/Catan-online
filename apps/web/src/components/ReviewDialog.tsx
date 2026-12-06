import type { PlayerId, PlayerReview, ReviewItem } from '@catan-online/engine';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { signedCards, turnLabel, type ReviewState } from '../game/review';
import { PlayerDot } from './Panels';

interface Props {
  state: ReviewState;
  names: string[];
  /** Wie eerst getoond wordt (aan één scherm kies je daarna zelf een speler). */
  initial?: PlayerId | null;
  onClose: () => void;
}

const cardsText = (n: number) => (n === 1 ? '1 kaart' : `${n} kaarten`);

/**
 * Na afloop: de ultra-bot kijkt terug. Wat was pech (dobbelstenen, de rover, stelen) en wat lag aan
 * je eigen keuzes? Alles in kaarten, zodat je het naast elkaar kunt leggen.
 */
export function ReviewDialog({ state, names, initial = null, onClose }: Props) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<PlayerId | null>(initial);

  // Het spel eronder blijft (her)tekenen; daarom onClose via een ref, zodat de focus niet verspringt.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const players = state.status === 'ready' ? state.players : [];
  const review = players.find((p) => p.player === chosen) ?? players[0] ?? null;
  const choose = (p: PlayerId) => {
    setChosen(p);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!review || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    const index = players.indexOf(review);
    const next = players[(index + (e.key === 'ArrowRight' ? 1 : players.length - 1)) % players.length]!;
    choose(next.player);
    document.getElementById(`${id}-tab-${next.player}`)?.focus();
  };

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className="dialog guide review-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}>
        <div className="guide-head">
          <h2 id={`${id}-title`}>Terugblik</h2>
          <button type="button" className="guide-close" aria-label="Terugblik sluiten" onClick={onClose}>
            ×
          </button>
        </div>
        {players.length > 1 && (
          <div className="tabs guide-tabs" role="tablist" aria-label="Speler" onKeyDown={onTabKey}>
            {players.map((p) => (
              <button
                key={p.player}
                id={`${id}-tab-${p.player}`}
                type="button"
                role="tab"
                aria-selected={review === p}
                aria-controls={`${id}-panel`}
                tabIndex={review === p ? 0 : -1}
                onClick={() => choose(p.player)}
              >
                {names[p.player]}
              </button>
            ))}
          </div>
        )}
        <div ref={bodyRef} id={`${id}-panel`} className="guide-body review-body" role={players.length > 1 ? 'tabpanel' : undefined} tabIndex={0}>
          {state.status === 'loading' && (
            <p className="review-wait" aria-live="polite">
              De ultra-bot speelt het spel na…
            </p>
          )}
          {state.status === 'unavailable' && (
            <p aria-live="polite">Voor dit spel is geen terugblik beschikbaar. Hij werkt voor spellen die vanaf nu gespeeld worden.</p>
          )}
          {review && state.status === 'ready' && <ReviewBody review={review} names={names} luck={state.luck} />}
        </div>
      </div>
    </div>
  );
}

function ReviewBody({ review, names, luck }: { review: PlayerReview; names: string[]; luck: number[] }) {
  const bad = Math.max(0, -review.luck);
  const good = Math.max(0, review.luck);
  const scale = Math.max(1, bad, good, review.choices);
  const width = (n: number) => `${Math.round((n / scale) * 100)}%`;
  return (
    <>
      <div className={`review-verdict verdict-${review.verdict}`}>
        <p className="review-headline">{review.headline}</p>
        <p>{review.summary}</p>
      </div>

      <dl className="review-balance">
        <div>
          <dt>{good > 0 ? 'Geluk' : 'Pech'}</dt>
          <dd>
            <span className="review-track" aria-hidden>
              <span className={good > 0 ? 'fill-good' : 'fill-luck'} style={{ width: width(good > 0 ? good : bad) }} />
            </span>
            <span className="review-amount">{cardsText(good > 0 ? good : bad)}</span>
          </dd>
        </div>
        <div>
          <dt>Eigen keuzes</dt>
          <dd>
            <span className="review-track" aria-hidden>
              <span className="fill-choice" style={{ width: width(review.choices) }} />
            </span>
            <span className="review-amount">{cardsText(review.choices)}</span>
          </dd>
        </div>
      </dl>

      <h3>Pech en geluk</h3>
      <ul className="review-list">
        {review.luckItems.map((item) => (
          <Item key={item.kind} item={item} />
        ))}
      </ul>

      <h3>Eigen keuzes</h3>
      {review.choiceItems.length > 0 ? (
        <ul className="review-list">
          {review.choiceItems.map((item, i) => (
            <Item key={`${item.kind}-${item.turn}-${i}`} item={item} turn />
          ))}
        </ul>
      ) : (
        <p className="muted">Geen duidelijke fouten gevonden: de ultra-bot had het grotendeels net zo gedaan.</p>
      )}

      {luck.length > 1 && (
        <>
          <h3>Geluk aan tafel</h3>
          <ol className="review-table" aria-label="Geluk per speler, in kaarten">
            {luck.map((n, p) => (
              <li key={p}>
                <span className="review-table-name">
                  <PlayerDot player={p} /> {names[p]}
                </span>
                <span className="review-diverge" aria-hidden>
                  <span
                    className={n >= 0 ? 'fill-good' : 'fill-luck'}
                    style={{
                      width: `${Math.min(50, (Math.abs(n) / Math.max(1, ...luck.map(Math.abs))) * 50)}%`,
                      [n >= 0 ? 'left' : 'right']: '50%',
                    }}
                  />
                </span>
                <span className="review-cards">{signedCards(n)}</span>
              </li>
            ))}
          </ol>
        </>
      )}

      <p className="muted small review-how">
        Zo werkt het: de ultra-bot speelt het hele spel na. <strong>Pech</strong> is wat de dobbelstenen je minder gaven dan je
        gebouwen gemiddeld opleveren, en wat de rover, dieven en monopolies je méér kostten dan normaal bij jouw opbrengst.{' '}
        <strong>Eigen keuzes</strong> zijn momenten waarop hij het anders had gedaan, met wat het je naar schatting kostte. Alles in
        kaarten.
      </p>
    </>
  );
}

function Item({ item, turn = false }: { item: ReviewItem; turn?: boolean }) {
  const tone = item.cards < 0 ? 'minus' : item.cards > 0 ? 'plus' : 'even';
  return (
    <li className={`review-item ${tone}`}>
      <div className="review-item-head">
        {turn && <span className="review-turn">{turnLabel(item.turn)}</span>}
        <strong>{item.title}</strong>
        <span className="review-cards">
          {signedCards(item.cards)}
          <span className="visually-hidden">{Math.abs(item.cards) === 1 ? ' kaart' : ' kaarten'}</span>
        </span>
      </div>
      <p>{item.detail}</p>
    </li>
  );
}
