import type { Advice } from '@catan-online/engine';
import { useState, type CSSProperties } from 'react';
import { floatStyle } from '../game/floatLayout';
import { useFloatingPanel } from '../game/useFloatingPanel';
import { useMediaQuery } from '../game/useMediaQuery';
import type { BoardTip } from './Board';

const LAYOUT_KEY = 'eiland.adviceLayout';

const HIDDEN_KEY = 'eiland.adviceHidden';

export function loadAdviceHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAdviceHidden(hidden: boolean) {
  try {
    localStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0');
  } catch {
    // alleen een gemak
  }
}

/** Waar op het bord de aangeraden zet ligt (hoekpunt, weg of tegel), of `null`. */
export function adviceTip(advice: Advice | null): BoardTip | null {
  const action = advice?.action;
  switch (action?.type) {
    case 'placeSettlement':
    case 'buildCity':
      return { vertex: action.vertex };
    case 'placeRoad':
      return { edge: action.edge };
    case 'moveRobber':
      return { hex: action.hex };
    default:
      return null;
  }
}

interface Props {
  advice: Advice;
  hidden: boolean;
  onToggle: () => void;
  /** "Doe dit": de aangeraden zet uitvoeren; `null` als er niets uit te voeren valt (bijv. wachten). */
  onDo: (() => void) | null;
  /**
   * Zwevend boven de tafel (groot scherm), net als de chat: eerst rechtsboven, te verslepen aan de kopregel
   * en breder of smaller te maken aan de hoek rechtsonder. Plek en breedte worden per apparaat onthouden.
   */
  floating?: boolean;
}

/**
 * Trainingsmodus: wat de ultra-bot nu zou doen, waarom, en waar je voor spaart. In te klappen tot één knopje
 * (onthouden op dit apparaat). Groot scherm: zwevend boven de tafel. Tablet en telefoon: onder de beurtbalk,
 * en op een smal scherm staat de uitleg achter "Waarom?".
 */
export function AdvicePanel({ advice, hidden, onToggle, onDo, floating = false }: Props) {
  const narrow = useMediaQuery('(max-width: 640px)');
  const [why, setWhy] = useState(false);
  const float = useFloatingPanel(LAYOUT_KEY, { floating, sizeHeight: false });
  const place = (sized: boolean): CSSProperties | undefined =>
    float.placed ? { ...floatStyle(float.layout!, sized), right: 'auto' } : undefined;

  if (hidden) {
    return (
      <button
        ref={floating ? float.ref : undefined}
        type="button"
        className={floating ? 'advice-show floating' : 'advice-show'}
        style={place(false)}
        onClick={onToggle}
      >
        <span aria-hidden>💡</span> Advies tonen
      </button>
    );
  }
  const hasWhy = advice.reasons.length > 0 || Boolean(advice.plan);
  const explanation = hasWhy && (
    <div className="advice-why">
      {advice.reasons.length > 0 && (
        <ul className="advice-reasons">
          {advice.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {advice.plan && <p className="advice-plan">{advice.plan}</p>}
    </div>
  );
  const doIt = onDo && (
    <button type="button" className="primary" onClick={onDo}>
      Doe dit
    </button>
  );

  if (floating) {
    const classes = ['advice', 'panel', 'floating', float.dragging && `dragging ${float.dragging}`];
    return (
      <section ref={float.ref} className={classes.filter(Boolean).join(' ')} style={place(true)} aria-label="Advies van de ultra-bot">
        <div className="advice-bar">
          <span className="advice-bulb" aria-hidden>
            💡
          </span>
          <span className="advice-kicker">De ultra-bot zou dit doen</span>
        </div>
        <button
          type="button"
          className="advice-move"
          aria-label="Advies verplaatsen"
          title="Versleep het advies (of gebruik de pijltjestoetsen)"
          {...float.handle('move')}
        >
          <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden>
            {[2, 8].flatMap((x) => [2, 8, 14].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />))}
          </svg>
        </button>
        <div className="advice-tools">
          {float.placed && (
            <button type="button" onClick={float.reset} aria-label="Advies terug op zijn plek" title="Terug op zijn plek">
              ↺
            </button>
          )}
          <button type="button" onClick={onToggle} aria-label="Advies verbergen" title="Advies verbergen">
            –
          </button>
        </div>
        <strong className="advice-title">{advice.title}</strong>
        {explanation}
        {doIt && <div className="advice-actions">{doIt}</div>}
        <button
          type="button"
          className="advice-resize"
          aria-label="Advies breder of smaller maken"
          title="Sleep om het advies breder of smaller te maken (of gebruik de pijltjestoetsen)"
          {...float.handle('resize')}
        >
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M11 3 3 11M11 7 7 11" />
          </svg>
        </button>
      </section>
    );
  }

  return (
    <section className="advice" aria-label="Advies van de ultra-bot">
      <div className="advice-head">
        <span className="advice-bulb" aria-hidden>
          💡
        </span>
        <div className="advice-text">
          <span className="advice-kicker">De ultra-bot zou dit doen</span>
          <strong className="advice-title">{advice.title}</strong>
        </div>
        <div className="advice-buttons">
          {doIt}
          {narrow && hasWhy && (
            <button type="button" className="advice-link" aria-expanded={why} onClick={() => setWhy(!why)}>
              Waarom?
            </button>
          )}
          <button type="button" className="advice-link" onClick={onToggle}>
            Verbergen
          </button>
        </div>
      </div>
      {(!narrow || why) && explanation}
    </section>
  );
}
