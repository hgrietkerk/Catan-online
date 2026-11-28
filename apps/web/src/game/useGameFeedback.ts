import type { GameEvent, PlayerId } from '@catan-online/engine';
import { useEffect, useRef, useState } from 'react';
import { setSoundEnabled, soundEnabled, sounds, soundsFor } from './sound';

/**
 * Speelt geluiden bij nieuwe events en een "jij bent aan zet"-signaal.
 * `attentionKey` is `null` als je niets hoeft te doen; een nieuwe waarde geeft het signaal.
 * Bij het laden of hervatten van een spel (geschiedenis in één keer) klinkt niets.
 */
export function useGameFeedback(events: GameEvent[], me: PlayerId | null, attentionKey: string | null) {
  const [enabled, setEnabled] = useState(soundEnabled);
  const seen = useRef(events.length);
  const lastAttention = useRef(attentionKey);

  useEffect(() => {
    const fresh = events.slice(seen.current);
    const isHistory = fresh.length > 30; // replay na (her)verbinden
    seen.current = events.length;
    if (!enabled || fresh.length === 0 || isHistory) return;
    soundsFor(fresh, me).forEach((name, i) => setTimeout(() => sounds[name](), i * 120));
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
