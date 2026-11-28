import { applyAction, createGame, type Action, type GameState, type PlayerId } from '@catan-online/engine';
import { useCallback, useEffect, useState } from 'react';
import { describeEvent } from './labels';

export interface LogEntry {
  id: number;
  turn: number;
  text: string;
}

export interface HotseatGame {
  names: string[];
  state: GameState;
  log: LogEntry[];
  /** Alle dobbelworpen (totaal), voor de statistiek. */
  rolls: number[];
}

const STORAGE_KEY = 'eiland.hotseat.v1';

export function loadSavedGame(): HotseatGame | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as HotseatGame;
    return saved?.state?.players ? saved : null;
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

/** Kies een seed met een veilige bron, zodat bord en dobbelstenen niet te voorspellen zijn. */
export function randomSeed(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36)).join('');
}

export function newHotseatGame(names: string[], seed: string = randomSeed()): HotseatGame {
  return {
    names,
    state: createGame({ playerCount: names.length, seed }),
    log: [{ id: 0, turn: 0, text: `Nieuw spel met ${names.join(', ')}. ${names[0]} begint.` }],
    rolls: [],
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
      let nextId = (game.log.at(-1)?.id ?? 0) + 1;
      const entries: LogEntry[] = [];
      for (const event of result.events) {
        const text = describeEvent(event, game.names);
        if (text) entries.push({ id: nextId++, turn: result.state.turn, text });
      }
      const rolls = result.events.flatMap((e) => (e.type === 'diceRolled' ? [e.dice[0] + e.dice[1]] : []));
      setGame({
        ...game,
        state: result.state,
        log: [...game.log, ...entries].slice(-300),
        rolls: [...game.rolls, ...rolls],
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
