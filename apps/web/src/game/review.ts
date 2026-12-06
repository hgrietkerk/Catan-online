import type { PlayerReview } from '@catan-online/engine';

/**
 * De terugblik van de ultra-bot na afloop, zoals het scherm hem kent. Online vraag je hem op bij
 * de server (alleen je eigen terugblik); aan één scherm rekent de app hem zelf uit (voor iedereen).
 */
export type ReviewState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'ready'; players: PlayerReview[]; luck: number[] };

export interface ReviewSource {
  state: ReviewState | null;
  /** Opvragen of uitrekenen (één keer; daarna staat hij klaar). */
  request: () => void;
}

/** "Opbouw" of "Beurt 12". */
export const turnLabel = (turn: number) => (turn === 0 ? 'Opbouw' : `Beurt ${turn}`);

/** "+3", "−4", "0" (met een echt minteken). */
export function signedCards(n: number): string {
  if (n === 0) return '0';
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}
