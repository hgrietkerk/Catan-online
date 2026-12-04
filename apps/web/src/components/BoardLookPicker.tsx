import { BOARD_LOOKS, type BoardLook } from '../game/boardLook';

interface Props {
  look: BoardLook;
  onChange: (look: BoardLook) => void;
}

/**
 * Proef in het menu: A, B en C los aan of uit zetten (ook samen) en meteen op het bord zien wat het best leest.
 * Geldt alleen op dit apparaat.
 */
export function BoardLookPicker({ look, onChange }: Props) {
  return (
    <div className="look-picker" role="group" aria-labelledby="look-title">
      <p className="look-title" id="look-title">
        Bord <span>proef: wat leest het best?</span>
      </p>
      <div className="look-options">
        {BOARD_LOOKS.map(({ key, letter, label, hint }) => (
          <button
            key={key}
            type="button"
            aria-pressed={look[key] === true}
            title={hint}
            aria-label={`${letter}: ${hint}`}
            onClick={() => onChange({ ...look, [key]: !look[key] })}
          >
            <strong>{letter}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
