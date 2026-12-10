import { cleanRoomName, clipRoomName, MAX_ROOM_NAME_LENGTH } from '@catan-online/protocol';
import { useEffect, useId, useState } from 'react';

/**
 * Host, in de wachtkamer: het spel een eigen naam geven (hooguit 8 tekens). Opslaan bij Enter of als je
 * het veld verlaat; leeg = weer "Kamer ABCDE".
 */
export function RoomNameField({ name, onSave }: { name: string | undefined; onSave: (name: string) => void }) {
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
        Hooguit {MAX_ROOM_NAME_LENGTH} tekens. Staat bij iedereen in plaats van de kamercode; de link blijft hetzelfde.
      </p>
    </div>
  );
}

/** In de kopbalk: alleen de naam ("Familie"; de code staat in de tooltip), of anders "Kamer ABCDE". */
export function RoomTitle({ code, name }: { code: string; name: string | undefined }) {
  return name ? (
    <strong className="room-name" title={`Kamer ${code}`}>
      {name}
    </strong>
  ) : (
    <>
      Kamer <strong className="code">{code}</strong>
    </>
  );
}
