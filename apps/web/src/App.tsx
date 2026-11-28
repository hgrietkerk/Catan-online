import { useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { StartScreen } from './components/StartScreen';
import { clearSavedGame, loadSavedGame, newHotseatGame, type HotseatGame } from './game/useHotseatGame';

export function App() {
  const [saved] = useState(loadSavedGame);
  const [game, setGame] = useState<HotseatGame | null>(null);
  // Elk nieuw spel krijgt een nieuwe key, zodat alle schermstatus opnieuw begint.
  const [gameKey, setGameKey] = useState(0);

  if (!game) {
    return (
      <StartScreen
        saved={saved}
        onResume={() => saved && setGame(saved)}
        onStart={(names, seed) => {
          setGame(newHotseatGame(names, seed));
          setGameKey((k) => k + 1);
        }}
      />
    );
  }

  return (
    <GameScreen
      key={gameKey}
      initial={game}
      onNewGame={() => {
        clearSavedGame();
        setGame(null);
      }}
    />
  );
}
