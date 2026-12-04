/** Proef met de leesbaarheid van het bord. Alles uit: het bord zoals het was. Te combineren. */
export interface BoardLook {
  /** A: elke tegel een zandrand, het patroon ligt naar binnen; wegen en huizen staan zo op zand. */
  sand?: boolean;
  /** B: grotere huizen en dikkere wegen, met een lichte rand eromheen. */
  pieces?: boolean;
  /** C: rustigere tegelkleuren, zodat de spelerskleuren het felst zijn. */
  calm?: boolean;
}

export const BOARD_LOOKS = [
  { key: 'sand', letter: 'A', label: 'Zandrand', hint: 'Zandrand om elke tegel: wegen en huizen staan op zand' },
  { key: 'pieces', letter: 'B', label: 'Stukken', hint: 'Grotere huizen en dikkere wegen, met een lichte rand' },
  { key: 'calm', letter: 'C', label: 'Rustig', hint: 'Rustigere tegelkleuren, zodat de spelers opvallen' },
] as const satisfies readonly { key: keyof BoardLook; letter: string; label: string; hint: string }[];

const KEY = 'eiland.boardLook';

/** Alleen bekende sleutels met `true`; al het andere telt als uit. */
export function parseBoardLook(raw: unknown): BoardLook {
  const look: BoardLook = {};
  if (typeof raw !== 'object' || raw === null) return look;
  for (const { key } of BOARD_LOOKS) if ((raw as Record<string, unknown>)[key] === true) look[key] = true;
  return look;
}

export function loadBoardLook(): BoardLook {
  try {
    return parseBoardLook(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}

export function saveBoardLook(look: BoardLook) {
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // alleen een gemak
  }
}
