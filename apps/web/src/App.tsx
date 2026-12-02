import { useState } from 'react';
import { HotseatScreen } from './components/HotseatScreen';
import { OnlineScreen } from './components/OnlineScreen';
import { StartScreen } from './components/StartScreen';
import { clearSavedGame, loadSavedGame, newHotseatGame, type HotseatGame } from './game/useHotseatGame';
import type { Intent } from './online/client';
import { loadSessions, roomFromUrl, sessionFor } from './online/session';

type Screen =
  | { kind: 'start'; message?: string }
  | { kind: 'hotseat'; game: HotseatGame }
  | { kind: 'online'; intent: Intent };

/** Bij een link met `?kamer=CODE` en een bewaarde sessie voor die kamer: direct hervatten. */
function initialScreen(): Screen {
  const code = roomFromUrl();
  const session = code ? sessionFor(code) : null;
  if (session) return { kind: 'online', intent: { kind: 'resume', code: session.code, token: session.token } };
  return { kind: 'start' };
}

export function App() {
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
      return <OnlineScreen key={key} intent={screen.intent} onExit={(message) => go({ kind: 'start', message })} />;
  }
}
