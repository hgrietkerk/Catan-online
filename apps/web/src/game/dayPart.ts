import { useEffect, useState } from 'react';

/**
 * Dagdelen: het eiland volgt de klok van wie kijkt. Overdag (6 tot 18 uur) zoals altijd, van 18 tot
 * 23 uur schemer (warm, een lage zon), van 23 tot 6 uur nacht (blauw, met lichtjes in de huizen en
 * vuurvliegjes in het bos).
 */
export type DayPart = 'dag' | 'schemer' | 'nacht';

/** Waar een dagdeel begint (uur op de klok), op volgorde door het etmaal. */
const STARTS: { hour: number; part: DayPart }[] = [
  { hour: 6, part: 'dag' },
  { hour: 18, part: 'schemer' },
  { hour: 23, part: 'nacht' },
];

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

/** De sfeer van het eiland: altijd het dagdeel volgens de klok van wie kijkt. */
export function useMood(): { part: DayPart } {
  return { part: useClockDayPart() };
}

/** Bovenaan de app: `<html data-mood>` volgt het dagdeel, zodat de zee op de achtergrond meekleurt. */
export function usePageMood() {
  const { part } = useMood();
  useEffect(() => {
    document.documentElement.dataset.mood = part;
  }, [part]);
}
