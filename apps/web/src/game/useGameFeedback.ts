import { graphForBoard, type GameEvent, type PlayerId } from '@catan-online/engine';
import { useEffect, useRef, useState } from 'react';
import { fxCues, shouldPlay, type FxBoard } from './fxCues';
import { sfxPlan } from './sfx';
import { playEffects, setSoundEnabled, soundEnabled, sounds, soundsFor } from './sound';

/**
 * Speelt geluiden bij nieuwe events en een "jij bent aan zet"-signaal: losse geluidjes (dobbelstenen,
 * kaarten, ruilen, winst) en het geluid bij de effecten (bouwen, wegen, oogst, vuurwerk), op het
 * moment dat het op het bord gebeurt. `attentionKey` is `null` als je niets hoeft te doen; een nieuwe
 * waarde geeft het signaal. Bij het laden of hervatten van een spel (geschiedenis in één keer) klinkt
 * niets.
 */
export function useGameFeedback(events: GameEvent[], me: PlayerId | null, attentionKey: string | null, board?: FxBoard) {
  const [enabled, setEnabled] = useState(soundEnabled);
  const seen = useRef(events.length);
  const lastAttention = useRef(attentionKey);

  useEffect(() => {
    const before = seen.current;
    const fresh = events.slice(before);
    const isHistory = fresh.length > 30; // replay na (her)verbinden
    seen.current = events.length;
    if (!enabled || fresh.length === 0 || isHistory) return;
    soundsFor(fresh, me).forEach((name, i) => setTimeout(() => sounds[name](), i * 120));
    // Het effectgeluid volgt de effectenlaag (geen inhaalslag). Is de tab weg, dan ook niet: een
    // slapende app zou het anders bij terugkomen in één klap afspelen.
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (board && !hidden && shouldPlay(before, events.length)) playEffects(sfxPlan(fxCues(fresh, board), me, graphForBoard(board.board)));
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
