import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Dagdelen: het eiland volgt de klok van wie kijkt. Overdag (6 tot 18 uur) zoals altijd, van 18 tot
 * 23 uur schemer (warm, een lage zon), van 23 tot 6 uur nacht (blauw, met lichtjes in de huizen en
 * vuurvliegjes in het bos). In het menu kun je ook een vaste sfeer kiezen.
 */
export type DayPart = 'dag' | 'schemer' | 'nacht';

/** De keuze in het menu: de klok volgen of een vast dagdeel. */
export type MoodChoice = 'klok' | DayPart;

export const MOOD_CHOICES: { value: MoodChoice; label: string }[] = [
  { value: 'klok', label: 'Klok' },
  { value: 'dag', label: 'Dag' },
  { value: 'schemer', label: 'Schemer' },
  { value: 'nacht', label: 'Nacht' },
];

/** Waar een dagdeel begint (uur op de klok), op volgorde door het etmaal. */
const STARTS: { hour: number; part: DayPart }[] = [
  { hour: 6, part: 'dag' },
  { hour: 18, part: 'schemer' },
  { hour: 23, part: 'nacht' },
];

/** Uitleg bij "Klok". */
export const CLOCK_NOTE = 'Dag 6–18 uur, schemer 18–23 uur, nacht 23–6 uur.';

/** Het dagdeel op dit moment (plaatselijke tijd). */
export function dayPartAt(date: Date): DayPart {
  const hour = date.getHours();
  let part: DayPart = 'nacht';
  for (const s of STARTS) if (hour >= s.hour) part = s.part;
  return part;
}

/** Het eerstvolgende moment waarop het dagdeel wisselt (6, 18 of 23 uur), na `date`. */
export function nextDayPartChange(date: Date): Date {
  for (const s of STARTS) {
    const at = new Date(date);
    at.setHours(s.hour, 0, 0, 0);
    if (at > date) return at;
  }
  const at = new Date(date);
  at.setDate(at.getDate() + 1);
  at.setHours(STARTS[0]!.hour, 0, 0, 0);
  return at;
}

const KEY = 'eiland.mood';

/** De keuze in het menu, per apparaat bewaard. Standaard volgt het eiland de klok. */
export function loadMood(): MoodChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return MOOD_CHOICES.some((c) => c.value === saved) ? (saved as MoodChoice) : 'klok';
  } catch {
    return 'klok';
  }
}

export function saveMood(choice: MoodChoice) {
  try {
    if (choice === 'klok') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // alleen een gemak
  }
}

/** Het dagdeel volgens de klok; wisselt vanzelf om 6, 18 en 23 uur (en na terugkomen in de app). */
export function useClockDayPart(): DayPart {
  const [part, setPart] = useState(() => dayPartAt(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      const now = new Date();
      setPart(dayPartAt(now));
      // Een tel na de wissel, zodat de klok er zeker voorbij is.
      timer = setTimeout(update, nextDayPartChange(now).getTime() - now.getTime() + 1000);
    };
    update();
    // Een slapend apparaat mist zijn timer: bij terugkomen opnieuw kijken.
    const onVisible = () => {
      if (document.visibilityState === 'visible') update();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return part;
}

/** De keuze geldt voor de hele app (menu, bord, de zee op de achtergrond): één gedeelde waarde. */
let current: MoodChoice | null = null;
const listeners = new Set<() => void>();
const getChoice = () => (current ??= loadMood());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Kies de sfeer (bewaard op dit apparaat); alles wat de sfeer toont, volgt meteen. */
export function setMoodChoice(next: MoodChoice) {
  current = next;
  saveMood(next);
  listeners.forEach((l) => l());
}

/** De sfeer van het eiland: de keuze uit het menu en het dagdeel dat daaruit volgt. */
export function useMood(): { choice: MoodChoice; setChoice: (next: MoodChoice) => void; part: DayPart } {
  const choice = useSyncExternalStore(subscribe, getChoice, () => 'klok' as const);
  const clock = useClockDayPart();
  return { choice, setChoice: setMoodChoice, part: choice === 'klok' ? clock : choice };
}

/** Bovenaan de app: `<html data-mood>` volgt het dagdeel, zodat de zee op de achtergrond meekleurt. */
export function usePageMood() {
  const { part } = useMood();
  useEffect(() => {
    document.documentElement.dataset.mood = part;
  }, [part]);
}
