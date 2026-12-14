import { graphForBoard, type GameEvent, type GameState, type PlayerId } from '@catan-online/engine';
import { useEffect, useRef, useState } from 'react';
import { filmedCues, NO_FILM, type FilmDirector } from './buildFilm';
import { fxCues, shouldPlay, type FxBoard } from './fxCues';
import { delayNotes, filmSfxPlan, sfxPlan } from './sfx';
import { playEffects, setSoundEnabled, soundEnabled, sounds, soundsFor } from './sound';

/**
 * Speelt geluiden bij nieuwe events en een "jij bent aan zet"-signaal: losse geluidjes (dobbelstenen,
 * kaarten, ruilen, winst) en het geluid bij de effecten (bouwen, wegen, oogst, vuurwerk), op het
 * moment dat het op het bord gebeurt. `attentionKey` is `null` als je niets hoeft te doen; een nieuwe
 * waarde geeft het signaal. Bij het laden of hervatten van een spel (geschiedenis in één keer) klinkt
 * niets.
 */
export function useGameFeedback(
  events: GameEvent[],
  me: PlayerId | null,
  attentionKey: string | null,
  board?: FxBoard & { phase: GameState['phase'] },
  film?: FilmDirector,
) {
  const [enabled, setEnabled] = useState(soundEnabled);
  const seen = useRef(events.length);
  const lastAttention = useRef(attentionKey);

  useEffect(() => {
    const before = seen.current;
    const fresh = events.slice(before);
    const isHistory = fresh.length > 30; // replay na (her)verbinden
    seen.current = events.length;
    // Ook zonder geluid: de regisseur beslist één keer per reeks of er een bouwfilmpje komt.
    const plan = board && film ? film.plan(events, before, board) : NO_FILM;
    if (!enabled || fresh.length === 0 || isHistory) return;
    soundsFor(fresh, me).forEach((name, i) => setTimeout(() => sounds[name](), i * 120));
    // Het effectgeluid volgt de effectenlaag (geen inhaalslag). Is de tab weg, dan ook niet: een
    // slapende app zou het anders bij terugkomen in één klap afspelen.
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (board && !hidden && shouldPlay(before, events.length)) {
      // Bij een bouwfilmpje: eerst het bouwen, de rest (klap, vuurwerk, oogst) als het bord weer is uitgezoomd.
      const graph = graphForBoard(board.board);
      const later = sfxPlan(filmedCues(fxCues(fresh, board), plan), me, graph);
      playEffects([...filmSfxPlan(plan, me, graph), ...delayNotes(later, plan.delay)].sort((a, b) => a.at - b.at));
    }
    // Alleen bij nieuwe gebeurtenissen (het bord hoort daarbij).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, me, enabled]);

  // Signaal zodra er iets van jou verwacht wordt (bij hot seat: bij elke nieuwe speler aan zet).
  useEffect(() => {
    if (attentionKey !== null && attentionKey !== lastAttention.current && enabled) setTimeout(sounds.turn, 250);
    lastAttention.current = attentionKey;
  }, [attentionKey, enabled]);

  return {
    soundOn: enabled,
    toggleSound: () => {
      setSoundEnabled(!enabled);
      setEnabled(!enabled);
    },
  };
}
