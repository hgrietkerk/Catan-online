import { gameSummary, type OtherRoom } from '../online/myRooms';

interface Props {
  rooms: OtherRoom[];
  onSwitch: (room: OtherRoom) => void;
}

/**
 * Je andere kamers als knoppen naast "Kamer ABCDE" in de kopbalk. Een stip: daar ben jij aan zet.
 * Wisselen sluit de verbinding met deze kamer, net als naar het startscherm gaan.
 */
export function RoomTabs({ rooms, onSwitch }: Props) {
  if (rooms.length === 0) return null;
  return (
    <nav className="room-tabs" aria-label="Je andere kamers">
      {rooms.map((r) => (
        <button
          key={r.code}
          type="button"
          className={`room-tab${r.game.yourTurn ? ' your-turn' : ''}`}
          title={`Naar ${r.game.title ? `${r.game.title} (kamer ${r.code})` : `kamer ${r.code}`}: ${gameSummary(r.game)}`}
          onClick={() => onSwitch(r)}
        >
          {r.game.title ? <span className="room-name">{r.game.title}</span> : <span className="code">{r.code}</span>}
          {r.game.yourTurn && <span className="turn-dot" aria-hidden />}
          <span className="visually-hidden">{r.game.yourTurn ? ' (jij bent aan zet)' : ''}</span>
        </button>
      ))}
    </nav>
  );
}

/** Op de telefoon: dezelfde kamers in het Menu, met wat erover te zeggen valt. */
export function MenuRooms({ rooms, onSwitch }: Props) {
  if (rooms.length === 0) return null;
  return (
    <div className="menu-rooms" role="group" aria-label="Je andere kamers">
      <span className="menu-tilt-label">Andere kamers</span>
      {rooms.map((r) => (
        <button key={r.code} type="button" className={`menu-room${r.game.yourTurn ? ' your-turn' : ''}`} onClick={() => onSwitch(r)}>
          <span>
            {r.game.title ? <span className="room-name">{r.game.title}</span> : <>Kamer <span className="code">{r.code}</span></>}
            {r.game.yourTurn && <span className="turn-dot" aria-hidden />}
          </span>
          <span className="menu-room-info">{gameSummary(r.game)}</span>
        </button>
      ))}
    </div>
  );
}
