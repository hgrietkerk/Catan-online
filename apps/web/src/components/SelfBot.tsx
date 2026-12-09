/** Wat er in de balk boven het bord staat als de bot voor jou speelt. */
export function selfBotMessage(chosen: boolean): string {
  return chosen
    ? 'De bot speelt nu voor jou. Kijk gerust mee: doe je zelf een zet of tik je op de knop, dan speel je weer zelf.'
    : 'De bot speelt voor jou omdat de tijd een paar keer verliep.';
}

/** In het menu: de bot even voor je laten spelen (aan) of zelf weer spelen (uit). */
export function SelfBotToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="menu-tilt" role="group" aria-label="De bot voor mij laten spelen">
      <span className="menu-tilt-label" title="Even niet meedoen: de bot speelt meteen voor je, tot je zelf weer speelt">
        Bot voor mij
      </span>
      <div className="seg">
        <button type="button" aria-pressed={on} onClick={() => !on && onChange(true)}>
          Aan
        </button>
        <button type="button" aria-pressed={!on} onClick={() => on && onChange(false)}>
          Uit
        </button>
      </div>
    </div>
  );
}
