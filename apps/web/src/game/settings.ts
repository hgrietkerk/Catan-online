import { DEFAULT_SETTINGS, formatTurnTime, isAsyncGame, MAX_PLAYERS, MIN_PLAYERS, type RoomSettings } from '@catan-online/protocol';

/** Soort spel bij een beurttijd: zonder klok, samen online of op je gemak. */
export function timeMode(turnSeconds: number | null): string {
  if (turnSeconds === null) return 'Zonder klok';
  return isAsyncGame({ turnSeconds }) ? 'Op je gemak' : 'Samen online';
}

/** Eén regel uitleg bij de gekozen beurttijd. */
export function timeNote(turnSeconds: number | null): string {
  if (turnSeconds === null) return 'Iedereen neemt de tijd. Wie 30 seconden weg is, wordt even door een bot vervangen.';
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
  if (settings.friendlyRobber) pills.push('Vriendelijke rover');
  if (settings.training) pills.push('Training: advies van de ultra-bot');
  return pills;
}

/** Uitleg bij de instelling Training (wachtkamer en spelen op één apparaat). */
export const TRAINING_NOTE =
  'De ultra-bot kijkt mee en zegt bij elke zet wat hij zou doen, en waarom. Handig om het spel te leren of beter te worden.';
