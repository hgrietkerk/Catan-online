import { CLOCK_NOTE, MOOD_CHOICES, type DayPart, type MoodChoice } from '../game/dayPart';

const PART_LABEL: Record<DayPart, string> = { dag: 'dag', schemer: 'schemer', nacht: 'nacht' };

/** Keuze in het menu: het eiland volgt de klok, of altijd dag, schemer of nacht. */
export function MoodPicker({ choice, part, onChange }: { choice: MoodChoice; part: DayPart; onChange: (next: MoodChoice) => void }) {
  return (
    <div className="menu-mood" role="group" aria-label="Sfeer op het eiland">
      <div className="menu-mood-head">
        <span className="menu-tilt-label">Sfeer</span>
        {choice === 'klok' && <span className="menu-state">nu {PART_LABEL[part]}</span>}
      </div>
      <div className="seg wide">
        {MOOD_CHOICES.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-pressed={choice === c.value}
            title={c.value === 'klok' ? `Volgt de klok: ${CLOCK_NOTE.toLowerCase()}` : undefined}
            onClick={() => onChange(c.value)}
          >
            {c.label}
          </button>
        ))}
      </div>
      {choice === 'klok' && <p className="menu-mood-note">{CLOCK_NOTE}</p>}
    </div>
  );
}
