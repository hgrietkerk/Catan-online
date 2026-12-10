import { gameName, roomLabel } from '@catan-online/protocol';
import { gameSummary, type OtherRoom } from '../online/myRooms';
import { GameLabel, sameNames } from './RoomName';

/** "Familie" of "Spel van Hans" (de code alleen als de server de host niet meegaf). */
const nameOf = (r: OtherRoom) => gameName(r.code, r.game.title, r.game.host);

interface Props {
  rooms: OtherRoom[];
  /** Hoe het spel heet waar je nu bent: heet een andere kamer net zo, dan staat de code erbij. */
  current?: string;
  onSwitch: (room: OtherRoom) => void;
}

/** De namen van de kamers, en welke er dubbel zijn (ook met de kamer waar je nu bent). */
function labels(rooms: OtherRoom[], current: string | undefined) {
  const names = rooms.map(nameOf);
  return { names, twice: sameNames(current === undefined ? names : [current, ...names]) };
}

/**
 * Je andere kamers als knoppen naast de naam van dit spel in de kopbalk. Een stip: daar ben jij aan zet.
 * Wisselen sluit de verbinding met deze kamer, net als naar het startscherm gaan.
 */
export function RoomTabs({ rooms, current, onSwitch }: Props) {
  if (rooms.length === 0) return null;
  const { names, twice } = labels(rooms, current);
  return (
    <nav className="room-tabs" aria-label="Je andere kamers">
      {rooms.map((r, i) => (
        <button
          key={r.code}
          type="button"
          className={`room-tab${r.game.yourTurn ? ' your-turn' : ''}`}
          title={`Naar ${roomLabel(r.code, r.game.title, r.game.host)}: ${gameSummary(r.game)}`}
          onClick={() => onSwitch(r)}
        >
          <GameLabel name={names[i]!} code={r.code} withCode={twice.has(names[i]!)} />
          {r.game.yourTurn && <span className="turn-dot" aria-hidden />}
          <span className="visually-hidden">{r.game.yourTurn ? ' (jij bent aan zet)' : ''}</span>
        </button>
      ))}
    </nav>
  );
}

/** Op de telefoon: dezelfde kamers in het Menu, met wat erover te zeggen valt. */
export function MenuRooms({ rooms, current, onSwitch }: Props) {
  if (rooms.length === 0) return null;
  const { names, twice } = labels(rooms, current);
  return (
    <div className="menu-rooms" role="group" aria-label="Je andere kamers">
      <span className="menu-tilt-label">Andere kamers</span>
      {rooms.map((r, i) => (
        <button key={r.code} type="button" className={`menu-room${r.game.yourTurn ? ' your-turn' : ''}`} onClick={() => onSwitch(r)}>
          <span>
            <GameLabel name={names[i]!} code={r.code} withCode={twice.has(names[i]!)} />
            {r.game.yourTurn && <span className="turn-dot" aria-hidden />}
          </span>
          <span className="menu-room-info">{gameSummary(r.game)}</span>
        </button>
      ))}
    </div>
  );
}
