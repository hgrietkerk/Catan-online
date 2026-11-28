/**
 * Eenvoudig scheldwoordfilter voor de chat (Nederlands en Engels). Een woord
 * dat een scheldwoord bevat, wordt vervangen door de eerste letter plus
 * sterretjes: "kankerzooi" → "k*********". Bewust kort gehouden: het gaat om
 * de grofste woorden, zonder gewone woorden als "verbetering" of "hoera" te raken.
 */

/** Mogen overal in een woord staan. */
const CONTAINS = ['fuck', 'kanker', 'klootzak', 'motherf', 'bitch', 'asshole', 'nigger', 'nigga', 'cocksuck', 'hoerenzo'];
/** Alleen aan het begin van een woord (anders te veel gewone woorden: "catering", "Scunthorpe"). */
const PREFIX = ['tering', 'tyfus', 'kut', 'cunt', 'bastard', 'whore', 'slut', 'faggot', 'retard', 'shit', 'godverdom', 'kolere'];
/** Alleen als heel woord ("hoer" wel, "hoera" niet). */
const EXACT = new Set([
  'lul',
  'lullo',
  'hoer',
  'hoeren',
  'slet',
  'sletten',
  'mongool',
  'mongolen',
  'neger',
  'negers',
  'dick',
  'dicks',
  'dickhead',
  'fag',
  'fags',
  'cock',
  'cocks',
  'sucker',
  'suckers',
  'twat',
  'wanker',
]);

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's' };

function normalize(word: string): string {
  const plain = [...word.toLowerCase()].map((c) => LEET[c] ?? c).join('');
  // "fuuuuck" → "fuck"; dubbele letters blijven ("asshole").
  return plain.replace(/(.)\1{2,}/g, '$1');
}

function isProfane(word: string): boolean {
  const w = normalize(word);
  return EXACT.has(w) || CONTAINS.some((s) => w.includes(s)) || PREFIX.some((s) => w.startsWith(s));
}

export function filterProfanity(text: string): string {
  return text.replace(/[\p{L}\p{N}@$]+/gu, (word) => (isProfane(word) ? word[0] + '*'.repeat(word.length - 1) : word));
}
