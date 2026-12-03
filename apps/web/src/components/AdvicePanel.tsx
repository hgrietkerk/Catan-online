import type { Advice } from '@catan-online/engine';
import { useState } from 'react';
import { useMediaQuery } from '../game/useMediaQuery';
import type { BoardTip } from './Board';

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
}

/**
 * Trainingsmodus: onder de beurtbalk wat de ultra-bot nu zou doen, waarom, en waar je voor spaart.
 * In te klappen tot één knopje (onthouden op dit apparaat). Op een smal scherm staat de uitleg achter "Waarom?".
 */
export function AdvicePanel({ advice, hidden, onToggle, onDo }: Props) {
  const narrow = useMediaQuery('(max-width: 640px)');
  const [why, setWhy] = useState(false);
  if (hidden) {
    return (
      <button type="button" className="advice-show" onClick={onToggle}>
        <span aria-hidden>💡</span> Advies tonen
      </button>
    );
  }
  const hasWhy = advice.reasons.length > 0 || Boolean(advice.plan);
  const showWhy = hasWhy && (!narrow || why);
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
          {onDo && (
            <button type="button" className="primary" onClick={onDo}>
              Doe dit
            </button>
          )}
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
      {showWhy && (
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
      )}
    </section>
  );
}
