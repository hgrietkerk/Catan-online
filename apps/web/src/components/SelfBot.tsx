import { RANKING_MAX_BOT_TURNS, type BotMode } from '@catan-online/protocol';

/** Wat er in de balk boven het bord staat als de bot voor jou speelt. */
export function selfBotMessage(chosen: boolean): string {
  return chosen
    ? 'De bot speelt nu voor jou. Kijk gerust mee: doe je zelf een zet of tik je op de knop, dan speel je weer zelf.'
    : 'De bot speelt voor jou omdat de tijd een paar keer verliep.';
}

export const BOT_MODE_CHOICES: { value: BotMode; label: string }[] = [
  { value: 'off', label: 'Uit' },
  { value: 'trade', label: 'Ruilen' },
  { value: 'all', label: 'Alles' },
];

/** Uitleg onder de keuze. */
export const BOT_MODE_NOTE: Record<BotMode, string> = {
  off: 'Je speelt alles zelf.',
  trade:
    'De bot beantwoordt ruilvoorstellen: ja als je er een dorp of stad mee kunt bouwen, anders na een minuut nee. De rest doe je zelf. De anderen zien dit niet.',
  all: 'De bot speelt alles voor je, tot je zelf weer speelt.',
};

/**
 * Wat de bot voor de ranglijst betekent: hooguit `RANKING_MAX_BOT_TURNS` eigen beurten, anders eindig je als laatste.
 * `turns` is hoeveel van je beurten de bot al speelde.
 */
export function botTurnsNote(turns: number): string {
  const max = RANKING_MAX_BOT_TURNS;
  if (turns > max) return `De bot speelde ${turns} van je beurten: op de ranglijst eindig je in dit potje als laatste.`;
  const rule = `Speelt de bot meer dan ${max} van je beurten, dan eindig je op de ranglijst als laatste. De ruilbot mag altijd.`;
  if (turns === 0) return rule;
  return `De bot speelde al ${turns} van je beurten. ${rule}`;
}

/** De stand van "Bot voor mij": speelt de bot alles (ook als de tijd verliep), alleen bij ruilen, of niet. */
export function botModeOf(autopilot: boolean, tradeBot: boolean): BotMode {
  return autopilot ? 'all' : tradeBot ? 'trade' : 'off';
}

/**
 * In het menu: zelf spelen, de bot alleen ruilvoorstellen laten beantwoorden, of de bot alles laten spelen. Telt het
 * potje voor de ranglijst (`ranked`), dan staat eronder hoeveel beurten de bot mag spelen.
 */
export function BotModePicker({
  mode,
  onChange,
  ranked = false,
  botTurns = 0,
}: {
  mode: BotMode;
  onChange: (mode: BotMode) => void;
  ranked?: boolean;
  botTurns?: number;
}) {
  return (
    <div className="menu-block" role="group" aria-label="De bot voor mij laten spelen">
      <span className="menu-tilt-label">Bot voor mij</span>
      <div className="seg wide">
        {BOT_MODE_CHOICES.map((c) => (
          <button key={c.value} type="button" aria-pressed={mode === c.value} onClick={() => mode !== c.value && onChange(c.value)}>
            {c.label}
          </button>
        ))}
      </div>
      <p className="menu-block-note">{BOT_MODE_NOTE[mode]}</p>
      {ranked && <p className="menu-block-note">{botTurnsNote(botTurns)}</p>}
    </div>
  );
}
