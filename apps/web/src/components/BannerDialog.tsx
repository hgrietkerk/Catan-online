import type { PlayerId } from '@catan-online/engine';
import { BANNER_HOURS, cleanBannerText, DEFAULT_BANNER_HOURS, MAX_BANNER_LENGTH, type Banner, type BannerHours } from '@catan-online/protocol';
import { useEffect, useId, useRef, useState } from 'react';
import { timeLeft } from '../game/banners';
import { useSeaLife } from '../game/seaLife';
import { useMediaQuery } from '../game/useMediaQuery';
import { PlayerDot } from './Panels';
import { TowPreview } from './SeaLife';

interface Props {
  /** Wat er nu rondvliegt (van iedereen). */
  banners: Banner[];
  me: PlayerId;
  myName: string;
  onSend: (text: string, hours: BannerHours) => void;
  onRemove: () => void;
  onClose: () => void;
  /** Vaste tijd (tests). */
  now?: number;
}

/**
 * Een bericht op het spandoek achter het vliegtuigje: kort (40 tekens), met een keuze hoe lang het
 * rondvliegt. Daaronder wat er nu in de lucht is, met "Weghalen" bij je eigen spandoek.
 */
export function BannerDialog({ banners, me, myName, onSend, onRemove, onClose, now: fixedNow }: Props) {
  const id = useId();
  const [text, setText] = useState('');
  const [hours, setHours] = useState<BannerHours>(DEFAULT_BANNER_HOURS);
  const [clock, setClock] = useState(() => Date.now());
  const now = fixedNow ?? clock;
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { on: seaLife } = useSeaLife();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    // De resterende tijd bijwerken zolang het venster open is.
    const timer = setInterval(() => setClock(Date.now()), 30_000);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearInterval(timer);
    };
  }, []);

  const flying = banners.filter((b) => b.until > now);
  const mine = flying.find((b) => b.player === me) ?? null;
  const clean = cleanBannerText(text);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog banner-dialog" ref={ref} tabIndex={-1}>
        <div className="dialog-head">
          <h2 id={`${id}-title`}>Spandoek</h2>
          <button type="button" onClick={onClose}>
            Sluiten
          </button>
        </div>
        <p>
          Het vliegtuigje sleept je bericht over het eiland, bij iedereen aan tafel. Het komt meteen langs en daarna om de paar
          minuten, zolang de tijd loopt en Eiland open is. Je bericht komt ook in de chat.
        </p>

        <TowPreview text={clean ?? 'Jouw bericht'} from={myName} />

        <form
          className="banner-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!clean) return;
            onSend(clean, hours);
            onClose();
          }}
        >
          <label className="banner-text">
            <span>Bericht op het spandoek</span>
            <input
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_BANNER_LENGTH}
              placeholder="Bijv. Wie ruilt er erts?"
              aria-describedby={`${id}-count`}
            />
            <span id={`${id}-count`} className="muted small banner-count">
              {text.length}/{MAX_BANNER_LENGTH}
            </span>
          </label>
          <div className="banner-hours" role="group" aria-label="Hoe lang het rondvliegt">
            <span>Hoe lang</span>
            <div className="seg">
              {BANNER_HOURS.map((h) => (
                <button key={h} type="button" aria-pressed={hours === h} onClick={() => setHours(h)}>
                  {h} uur
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="primary" disabled={!clean}>
            <span aria-hidden>✈️</span> Laat vliegen
          </button>
          {mine && <p className="muted small">Een nieuw spandoek vervangt het jouwe dat nu rondvliegt.</p>}
        </form>

        {(reduced || !seaLife) && (
          <p className="banner-note small">
            {reduced
              ? 'Dit apparaat staat op minder beweging, dus hier vliegt niets. De anderen zien je spandoek wel, en het staat in de chat.'
              : 'Zeeleven staat uit op dit apparaat (Menu → Zeeleven), dus jij ziet het vliegtuigje niet. De anderen wel, en het staat in de chat.'}
          </p>
        )}

        <section aria-labelledby={`${id}-now`}>
          <h3 id={`${id}-now`}>Nu in de lucht</h3>
          {flying.length === 0 ? (
            <p className="muted small">Nog niets. Wees de eerste!</p>
          ) : (
            <ul className="banner-list">
              {flying.map((b) => (
                <li key={b.id}>
                  <PlayerDot player={b.player} />
                  <span className="banner-line">
                    <strong>{b.player === me ? 'Jij' : b.from}</strong>: “{b.text}”
                    <span className="muted small"> · {timeLeft(b.until - now)}</span>
                  </span>
                  {b.player === me && (
                    <button type="button" className="banner-remove" onClick={onRemove}>
                      Weghalen
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
