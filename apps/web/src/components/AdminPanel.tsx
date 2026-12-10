import { gameName, type AdminRoom } from '@catan-online/protocol';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PLAYER_COLORS } from '../game/labels';
import {
  ADMIN_PROBLEMS,
  adminSummary,
  dropAdminParam,
  fetchAdminRooms,
  loadAdminKey,
  saveAdminKey,
  stopAdminRoom,
  wantsAdmin,
  type AdminProblem,
} from '../online/admin';
import { GameLabel } from './RoomName';

/**
 * Beheer op het startscherm: alleen zichtbaar met `/?beheer` (inloggen met de beheersleutel) of als de
 * sleutel al op dit apparaat staat. Toont alle kamers, ook wachtkamers en vergeten spellen, en stopt ze hard.
 */
export function AdminPanel({ onStopped, now }: { onStopped?: (code: string) => void; now?: number }) {
  const [key, setKey] = useState(loadAdminKey);
  const [asked] = useState(() => wantsAdmin());
  const [rooms, setRooms] = useState<AdminRoom[] | null>(null);
  const [problem, setProblem] = useState<AdminProblem | null>(null);
  const [confirm, setConfirm] = useState<AdminRoom | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (k: string) => {
    const result = await fetchAdminRooms(k);
    if ('rooms' in result) {
      setRooms(result.rooms);
      setProblem(null);
      return true;
    }
    setProblem(result.problem);
    if (result.problem === 'wrong' || result.problem === 'off') {
      // Sleutel is veranderd of beheer staat uit: vergeten, dan zie je weer het inlogvak.
      saveAdminKey(null);
      setKey('');
      setRooms(null);
    }
    return false;
  }, []);

  useEffect(() => {
    if (key) void load(key);
  }, [key, load]);

  if (!key && !asked) return null;
  if (!key)
    return <AdminLogin problem={problem} onLogin={async (k) => (await load(k)) && (saveAdminKey(k), dropAdminParam(), setKey(k))} />;

  const stop = async (room: AdminRoom) => {
    setConfirm(null);
    const result = await stopAdminRoom(key, room.code);
    const name = gameName(room.code, room.title, room.host);
    if (result === 'stopped' || result === 'gone') {
      setNotice(result === 'stopped' ? `${name} (${room.code}) is gestopt.` : `${name} (${room.code}) bestond al niet meer.`);
      setRooms((list) => list?.filter((r) => r.code !== room.code) ?? null);
      onStopped?.(room.code);
    } else {
      setProblem(result);
    }
    void load(key);
  };

  return (
    <section className="panel admin-panel" aria-labelledby="admin-title">
      <div className="admin-top">
        <h2 id="admin-title">Beheer</h2>
        <div className="admin-actions">
          <button type="button" onClick={() => void load(key)}>
            Vernieuwen
          </button>
          <button
            type="button"
            onClick={() => {
              saveAdminKey(null);
              setKey('');
              setRooms(null);
            }}
          >
            Uitloggen
          </button>
        </div>
      </div>
      <p className="muted small">
        Alle kamers op de server{rooms ? ` (${rooms.length})` : ''}, de laatst actieve eerst. Alleen jij ziet dit, op dit apparaat.
      </p>
      {notice && (
        <p className="admin-notice" role="status">
          {notice}
        </p>
      )}
      {problem && (
        <p className="error" role="alert">
          {ADMIN_PROBLEMS[problem]}
        </p>
      )}
      {rooms?.length === 0 && <p className="muted">Er zijn geen kamers.</p>}
      {rooms && rooms.length > 0 && <AdminRooms rooms={rooms} now={now} onStop={setConfirm} />}
      {confirm && <AdminStopDialog room={confirm} onStop={() => void stop(confirm)} onClose={() => setConfirm(null)} />}
    </section>
  );
}

/** De kamers, elk met wie erin zitten en een knop om te stoppen. */
export function AdminRooms({ rooms, now, onStop }: { rooms: AdminRoom[]; now?: number; onStop: (room: AdminRoom) => void }) {
  return (
    <ul className="live-list admin-list">
      {rooms.map((room) => {
        const name = gameName(room.code, room.title, room.host);
        return (
          <li key={room.code} className="live-game admin-room">
            <div className="live-head">
              <span>
                <GameLabel name={name} code={room.code} withCode />
              </span>
              <span className="live-info">{adminSummary(room, now)}</span>
            </div>
            <ul className="live-players" aria-label={`Spelers in ${name} (${room.code})`}>
              {room.players.map((p, i) => (
                <li key={i}>
                  <span className="player-dot" style={{ background: PLAYER_COLORS[i] }} aria-hidden />
                  {p.name}
                  {p.bot && <span className="badge muted-badge">bot</span>}
                  {p.online && <span className="badge online-badge">online</span>}
                </li>
              ))}
            </ul>
            <button type="button" className="live-watch danger" onClick={() => onStop(room)} aria-label={`${name} (${room.code}) stoppen`}>
              Stoppen
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function AdminLogin({ problem, onLogin }: { problem: AdminProblem | null; onLogin: (key: string) => Promise<unknown> }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const k = draft.trim();
    if (!k || busy) return;
    setBusy(true);
    await onLogin(k);
    setBusy(false);
  };
  return (
    <section className="panel admin-panel" aria-labelledby="admin-title">
      <h2 id="admin-title">Beheer</h2>
      <form className="admin-login" onSubmit={(e) => void submit(e)}>
        <label className="field">
          Beheersleutel
          <input
            className="big-input"
            type="password"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </label>
        <button type="submit" className="primary" disabled={busy || !draft.trim()}>
          Inloggen
        </button>
      </form>
      <p className="muted small">De sleutel staat als ADMIN_KEY bij de server. Hij blijft op dit apparaat bewaard tot je uitlogt.</p>
      {problem && (
        <p className="error" role="alert">
          {ADMIN_PROBLEMS[problem]}
        </p>
      )}
    </section>
  );
}

function AdminStopDialog({ room, onStop, onClose }: { room: AdminRoom; onStop: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const name = gameName(room.code, room.title, room.host);
  const humans = room.players.filter((p) => !p.bot).map((p) => p.name);
  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-stop-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog leave-dialog">
        <h2 id="admin-stop-title">
          {name} ({room.code}) stoppen?
        </h2>
        <p>
          De kamer verdwijnt voor iedereen, ook uit de database. Dit kan niet ongedaan worden.
          {humans.length > 0 &&
            ` ${humans.join(', ')} ${humans.length === 1 ? 'krijgt' : 'krijgen'} te zien dat de beheerder het spel heeft gestopt.`}
        </p>
        <div className="button-row">
          <button type="button" className="danger" onClick={onStop}>
            Ja, stoppen
          </button>
          <button type="button" onClick={onClose} autoFocus>
            Nee
          </button>
        </div>
      </div>
    </div>
  );
}
