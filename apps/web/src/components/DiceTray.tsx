import type { GameEvent } from '@catan-online/engine';
import { useEffect, useRef, useState } from 'react';
import { DieFace } from './BoardIcons';

/**
 * De laatste worp in het spel. Aan het eind van een beurt wist de spelregel de worp (de volgende moet
 * nog gooien); de stenen blijven dan op de vorige uitkomst liggen in plaats van op een vaste stand.
 */
export function lastRoll(events: GameEvent[]): [number, number] | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.type === 'diceRolled') return e.dice;
  }
  return null;
}

interface Props {
  dice: [number, number] | null;
  /** Verandert bij elke nieuwe worp (aantal worpen tot nu toe). */
  rollId: number;
  /** Mag de speler achter dit scherm nu gooien? Dan zijn de stenen klikbaar. */
  canRoll: boolean;
  onRoll: () => void;
  /** Er moet nog gegooid worden (de getoonde worp is van de vorige beurt). */
  stale: boolean;
}

const ROLL_MS = 650;
const FLICKER_MS = 80;
const randomFace = () => 1 + Math.floor(Math.random() * 6);

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Twee grote dobbelstenen rechtsonder op het bord die echt even rollen. */
export function DiceTray({ dice, rollId, canRoll, onRoll, stale }: Props) {
  const [rolling, setRolling] = useState<[number, number] | null>(null);
  const seen = useRef(rollId);
  // Alleen worpen die na het openen van het scherm vallen, worden "gegooid".
  const firstRoll = useRef(rollId);
  const thrown = rollId !== firstRoll.current ? ' thrown' : '';

  useEffect(() => {
    if (rollId === seen.current) return;
    seen.current = rollId;
    if (reducedMotion()) return;
    setRolling([randomFace(), randomFace()]);
    const started = Date.now();
    const id = window.setInterval(() => {
      if (Date.now() - started >= ROLL_MS) {
        window.clearInterval(id);
        setRolling(null);
      } else setRolling([randomFace(), randomFace()]);
    }, FLICKER_MS);
    return () => {
      window.clearInterval(id);
      setRolling(null);
    };
  }, [rollId]);

  // Nog helemaal niet gegooid in dit spel: twee stenen ter versiering.
  const faces = rolling ?? dice ?? [3, 5];
  const total = dice ? dice[0] + dice[1] : null;
  const classes = ['dice-tray', canRoll && 'can-roll', stale && !canRoll && !rolling && 'stale', rolling && 'rolling']
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      {canRoll && <span className="dice-cta">Gooi!</span>}
      <span className="dice-pair">
        <span key={`a${rollId}`} className={`die-wrap a${thrown}`}>
          <DieFace value={faces[0]} />
        </span>
        <span key={`b${rollId}`} className={`die-wrap b${thrown}`}>
          <DieFace value={faces[1]} />
        </span>
      </span>
      {total !== null && !rolling && !canRoll && (
        <span className={`dice-total${total === 7 ? ' seven' : ''}`} aria-hidden>
          {total}
        </span>
      )}
    </>
  );

  const label = dice ? `Laatste worp: ${dice[0]} en ${dice[1]} (${total})` : 'Nog niet gegooid';
  // Altijd hetzelfde element, zodat de stenen niet opnieuw "binnenrollen" als je aan de beurt komt.
  return (
    <>
      <button
        type="button"
        className={classes}
        disabled={!canRoll}
        onClick={onRoll}
        aria-label={canRoll ? `Dobbelen. ${label}` : label}
      >
        {content}
      </button>
      <span className="visually-hidden" aria-live="polite">
        {!rolling && dice && !stale ? `Gegooid: ${dice[0]} en ${dice[1]}, samen ${total}.` : ''}
      </span>
    </>
  );
}
