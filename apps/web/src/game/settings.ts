import { DEFAULT_SETTINGS, formatTurnTime, isAsyncGame, MAX_PLAYERS, MIN_PLAYERS, type RoomSettings } from '@catan-online/protocol';

/** De vaste knoppen voor de tijd per beurt in de wachtkamer (een precieze tijd kan onder "Meer instellingen"). */
export const TIME_PRESETS: readonly { seconds: number | null; label: string }[] = [
  { seconds: 60, label: '1 min' },
  { seconds: 120, label: '2 min' },
  { seconds: 300, label: '5 min' },
  { seconds: 3600, label: '1 uur' },
  { seconds: 12 * 3600, label: '12 uur' },
  { seconds: 24 * 3600, label: '24 uur' },
  { seconds: null, label: 'Geen limiet' },
];

/**
 * De knoppen voor de tijd per beurt. Staat er een eigen tijd ingesteld die geen vaste knop is, dan komt die
 * er als extra knop bij, op zijn plek tussen de andere (korter ervoor, langer erna, "Geen limiet" achteraan).
 */
export function turnTimeOptions(current: number | null): { value: number | null; label: string }[] {
  const options = TIME_PRESETS.map((t) => ({ value: t.seconds, label: t.label }));
  if (current !== null && !TIME_PRESETS.some((t) => t.seconds === current)) {
    const at = options.findIndex((o) => o.value === null || o.value > current);
    options.splice(at, 0, { value: current, label: formatTurnTime(current) });
  }
  return options;
}

/** Soort spel bij een beurttijd: zonder klok, samen online of op je gemak. */
export function timeMode(turnSeconds: number | null): string {
  if (turnSeconds === null) return 'Zonder klok';
  return isAsyncGame({ turnSeconds }) ? 'Op je gemak' : 'Samen online';
}

/** Eén regel uitleg bij de gekozen beurttijd. */
export function timeNote(turnSeconds: number | null): string {
  if (turnSeconds === null) {
    return 'Iedereen neemt de tijd, en er valt nooit een bot voor je in: het spel wacht. Je kunt Eiland sluiten; wie aan de beurt is, krijgt een seintje.';
  }
  if (isAsyncGame({ turnSeconds })) {
    return 'Je kunt Eiland sluiten: het spel loopt door en wie aan de beurt is, krijgt een seintje. Is je tijd om, dan maakt een bot je beurt af.';
  }
  return 'De tijd geldt voor je hele beurt. Is hij om, dan maakt een bot je beurt af (bouwen doet hij niet).';
}

/** De instellingen van een kamer als korte pillen: "4 spelers", "2 minuten per beurt", "Tot 10 punten", "Nette chat". */
export function settingPills(settings: RoomSettings): string[] {
  const pills = [
    settings.playerCount ? `${settings.playerCount} spelers` : `${MIN_PLAYERS} tot ${MAX_PLAYERS} spelers`,
    settings.turnSeconds === null ? 'Geen tijdslimiet' : `${formatTurnTime(settings.turnSeconds)} per beurt`,
    `Tot ${settings.victoryPoints} punten`,
    settings.chatFilter ? 'Nette chat' : 'Chat zonder filter (18+)',
  ];
  if (isAsyncGame(settings)) pills.splice(2, 0, 'Op je gemak');
  if (settings.discardLimit !== DEFAULT_SETTINGS.discardLimit) pills.push(`Afleggen vanaf ${settings.discardLimit + 1} kaarten`);
  if (settings.training) pills.push('Training: advies van de ultra-bot');
  return pills;
}

/** Uitleg bij de instelling Training (wachtkamer en spelen op één apparaat). */
export const TRAINING_NOTE =
  'De ultra-bot kijkt mee en zegt bij elke zet wat hij zou doen, en waarom. Handig om het spel te leren of beter te worden.';
