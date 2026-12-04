import { useState } from 'react';
import { HotseatScreen } from './components/HotseatScreen';
import { InviteScreen } from './components/InviteScreen';
import { OnlineScreen } from './components/OnlineScreen';
import { StartScreen } from './components/StartScreen';
import { clearSavedGame, loadSavedGame, newHotseatGame, type HotseatGame } from './game/useHotseatGame';
import type { Intent } from './online/client';
import {
  clearSeatFromUrl,
  clearTurnFromUrl,
  loadSessions,
  roomFromUrl,
  seatFromUrl,
  sessionFor,
  setRoomInUrl,
  turnFromUrl,
} from './online/session';
import { usePageMood } from './game/dayPart';

type Screen =
  | { kind: 'start'; message?: string }
  /** `player`: uit een seintje (`&beurt=…`), staat klaar bij "Speel je al mee?". */
  | { kind: 'invite'; code: string; player?: number | null }
  | { kind: 'hotseat'; game: HotseatGame }
  | { kind: 'online'; intent: Intent };

/**
 * Bij een link met `?kamer=CODE`: met een bewaarde sessie voor die kamer direct
 * hervatten, anders het welkomstscherm van de uitnodiging. Met `#plek=TOKEN`
 * (persoonlijke link van een ander apparaat) hervat je op die plek.
 */
function initialScreen(): Screen {
  const player = turnFromUrl();
  clearTurnFromUrl();
  // Persoonlijke link van een ander apparaat: daar verder spelen op dezelfde plek.
  const seat = seatFromUrl();
  if (seat) {
    clearSeatFromUrl();
    return { kind: 'online', intent: { kind: 'resume', code: seat.code, token: seat.token } };
  }
  const code = roomFromUrl();
  if (!code) return { kind: 'start' };
  const session = sessionFor(code);
  if (session) return { kind: 'online', intent: { kind: 'resume', code: session.code, token: session.token } };
  return { kind: 'invite', code, player };
}

/** Naar een kamer met deze code: met een bewaarde sessie hervatten, anders het welkomstscherm. */
function roomScreen(code: string): Screen {
  setRoomInUrl(code);
  const session = sessionFor(code);
  return session ? { kind: 'online', intent: { kind: 'resume', code, token: session.token } } : { kind: 'invite', code };
}

export function App() {
  // De zee op de achtergrond volgt het dagdeel (dag, schemer, nacht).
  usePageMood();
  const [screen, setScreen] = useState<Screen>(initialScreen);
  // Elk nieuw scherm krijgt een nieuwe key, zodat alle schermstatus opnieuw begint.
  const [key, setKey] = useState(0);
  const go = (next: Screen) => {
    setScreen(next);
    setKey((k) => k + 1);
  };

  switch (screen.kind) {
    case 'start':
      return (
        <StartScreen
          key={key}
          message={screen.message}
          savedHotseat={loadSavedGame()}
          savedSessions={loadSessions()}
          initialCode={roomFromUrl()}
          onHotseat={(names, seed, rules) => go({ kind: 'hotseat', game: newHotseatGame(names, seed, rules) })}
          onResumeHotseat={() => {
            const saved = loadSavedGame();
            if (saved) go({ kind: 'hotseat', game: saved });
          }}
          onOnline={(intent) => go({ kind: 'online', intent })}
          onInvite={(code) => go(roomScreen(code))}
        />
      );
    case 'invite':
      return (
        <InviteScreen
          key={key}
          code={screen.code}
          player={screen.player}
          onJoin={(name, pin) => go({ kind: 'online', intent: { kind: 'join', code: screen.code, name, pin } })}
          onResume={(token) => go({ kind: 'online', intent: { kind: 'resume', code: screen.code, token } })}
          onHome={() => {
            setRoomInUrl(null);
            go({ kind: 'start' });
          }}
        />
      );
    case 'hotseat':
      return (
        <HotseatScreen
          key={key}
          initial={screen.game}
          onExit={() => {
            clearSavedGame();
            go({ kind: 'start' });
          }}
        />
      );
    case 'online':
      return (
        <OnlineScreen
          key={key}
          intent={screen.intent}
          onExit={(message) => go({ kind: 'start', message })}
          onResume={(intent) => go({ kind: 'online', intent })}
        />
      );
  }
}
