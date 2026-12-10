import { cleanRoomName, clipRoomName, gameName, MAX_ROOM_NAME_LENGTH } from '@catan-online/protocol';
import { useEffect, useId, useState } from 'react';

/**
 * Host, in de wachtkamer: het spel een eigen naam geven (hooguit 8 tekens). Opslaan bij Enter of als je
 * het veld verlaat; leeg = weer "Spel van <host>".
 */
export function RoomNameField({ name, host, onSave }: { name: string | undefined; host: string; onSave: (name: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(name ?? '');
  const [editing, setEditing] = useState(false);
  // Komt er een andere naam binnen (bijv. na opslaan), dan die tonen; niet terwijl je typt.
  useEffect(() => {
    if (!editing) setDraft(name ?? '');
  }, [name, editing]);
  const save = () => {
    setEditing(false);
    const clean = cleanRoomName(draft) ?? '';
    setDraft(clean);
    if (clean !== (name ?? '')) onSave(clean);
  };
  return (
    <div className="setting-row room-name-row">
      <label className="setting-label" htmlFor={id}>
        Naam van het spel
      </label>
      <input
        id={id}
        className="room-name-input"
        value={draft}
        placeholder="bijv. Familie"
        autoComplete="off"
        enterKeyHint="done"
        aria-describedby={`${id}-hint`}
        onFocus={() => setEditing(true)}
        onChange={(e) => setDraft(clipRoomName(e.target.value))}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <p id={`${id}-hint`} className="muted small setting-note">
        Hooguit {MAX_ROOM_NAME_LENGTH} tekens. Zonder naam heet het spel „Spel van {host}”; de link blijft hetzelfde.
      </p>
    </div>
  );
}

/** In de kopbalk: hoe het spel heet ("Familie" of "Spel van Hans"); de code staat alleen in de tooltip. */
export function RoomTitle({ code, name, host }: { code: string; name: string | undefined; host?: string }) {
  return (
    <strong className="room-name" title={`Code ${code}`}>
      {gameName(code, name, host)}
    </strong>
  );
}

/** Namen die vaker voorkomen (bijv. twee keer "Spel van Hans"): alleen daar komt de code erbij. */
export function sameNames(names: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const n of names) (seen.has(n) ? twice : seen).add(n);
  return twice;
}

/** Hoe een spel heet, met de code klein erachter als een ander spel net zo heet. */
export function GameLabel({ name, code, withCode }: { name: string; code: string; withCode: boolean }) {
  return (
    <>
      <span className="room-name">{name}</span>
      {withCode && <span className="code room-code-hint"> {code}</span>}
    </>
  );
}
