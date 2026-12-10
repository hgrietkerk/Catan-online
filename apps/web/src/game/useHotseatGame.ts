import { applyAction, createGame, type Action, type GameEvent, type GameState, type LoggedAction, type PlayerId } from '@catan-online/engine';
import { useCallback, useEffect, useState } from 'react';

export interface LogEntry {
  id: number;
  turn: number;
  text: string;
}

export interface HotseatGame {
  names: string[];
  state: GameState;
  /** Alle events van het spel: bron voor logboek, statistieken, animaties en geluid. */
  events: GameEvent[];
  /** Trainingsmodus: de ultra-bot geeft wie aan zet is advies. */
  training?: boolean;
  /** Beginstand en alle zetten: om het spel na afloop na te spelen (terugblik). Ontbreekt in oudere opgeslagen spellen. */
  initial?: GameState;
  log?: LoggedAction[];
}

const STORAGE_KEY = 'eiland.hotseat.v1';

export function loadSavedGame(): HotseatGame | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as HotseatGame;
    if (!saved?.state?.players) return null;
    return {
      names: saved.names,
      state: saved.state,
      events: Array.isArray(saved.events) ? saved.events : [],
      ...(saved.training === true ? { training: true } : {}),
      ...(saved.initial?.players && Array.isArray(saved.log) ? { initial: saved.initial, log: saved.log } : {}),
    };
  } catch {
    return null;
  }
}

function save(game: HotseatGame | null) {
  try {
    if (game) localStorage.setItem(STORAGE_KEY, JSON.stringify(game));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Opslaan is een gemak; zonder opslag werkt het spel gewoon.
  }
}

/**
 * Kies een seed met een veilige bron: 32 willekeurige bytes (64 hextekens) zijn
 * direct de geheime sleutel van de dobbelsteengenerator, zodat bord, worpen en
 * kaarten niet te voorspellen zijn.
 */
export function randomSeed(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface HouseRules {
  victoryPointsToWin?: number;
  discardLimit?: number;
  /** Geen spelregel: de ultra-bot geeft advies (trainingsmodus). */
  training?: boolean;
}

export function newHotseatGame(names: string[], seed: string = randomSeed(), rules: HouseRules = {}): HotseatGame {
  const { training, ...config } = rules;
  const state = createGame({ playerCount: names.length, seed, ...config });
  return {
    names,
    state,
    events: [],
    ...(training ? { training: true } : {}),
    initial: state,
    log: [],
  };
}

export function useHotseatGame(initial: HotseatGame) {
  const [game, setGame] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => save(game), [game]);

  const dispatch = useCallback(
    (player: PlayerId, action: Action): boolean => {
      const result = applyAction(game.state, player, action);
      if (!result.ok) {
        setError(result.error.message);
        return false;
      }
      setError(null);
      setGame({
        ...game,
        state: result.state,
        events: [...game.events, ...result.events],
        ...(game.log ? { log: [...game.log, { player, action }] } : {}),
      });
      return true;
    },
    [game],
  );

  return { game, dispatch, error, clearError: () => setError(null) };
}

export function clearSavedGame() {
  save(null);
}
