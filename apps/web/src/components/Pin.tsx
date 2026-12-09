import type { PlayerId } from '@catan-online/engine';
import {
  claimPath,
  cleanPin,
  MY_GAMES_PATH,
  PIN_LENGTH,
  type ClaimResult,
  type MyGamesResult,
  type RoomInfo,
  type RoomPreview,
} from '@catan-online/protocol';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { inviteLink, loadPin, saveName, savePin } from '../online/session';
import { whatsappLink } from './NotifyPanel';

/** Vier cijfers; andere tekens (spaties, streepjes bij plakken) worden weggelaten. Geen `maxLength`: die zou plakken te vroeg afkappen. */
export function PinInput({
  value,
  onChange,
  label,
  hint,
  autoFocus,
  invalid,
}: {
  value: string;
  onChange: (pin: string) => void;
  label: string;
  hint?: string;
  autoFocus?: boolean;
  invalid?: boolean;
}) {
  return (
    <label className="field pin-field">
      {label}
      <input
        className="big-input pin-input"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
        inputMode="numeric"
        pattern="[0-9]*"
        placeholder="••••"
        autoComplete="off"
        aria-invalid={invalid ? true : undefined}
        autoFocus={autoFocus}
      />
      {hint && <span className="muted small">{hint}</span>}
    </label>
  );
}

/** Uitleg onder het pincodeveld bij aanmelden. */
export const PIN_HINT = '4 cijfers. Hiermee kom je terug in een andere browser of op een ander apparaat. Niet je bankpincode!';

/** "23:41" (vandaag) of "vr 23:41". */
function clockTime(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('nl-NL', { weekday: 'short' })} ${time}`;
}

/** Wat er misging bij het terugnemen van je plek, in gewone taal. */
export function claimMessage(result: Exclude<ClaimResult, { token: string }>, now = Date.now()): string {
  const later = result.retryIn ? ` Je kunt het om ${clockTime(now + result.retryIn)} weer proberen.` : '';
  switch (result.reason) {
    case 'wrong':
      if (result.left && result.left > 0) return `Die pincode klopt niet. Nog ${result.left} ${result.left === 1 ? 'poging' : 'pogingen'}.`;
      return `Die pincode klopt niet, en dat was de tiende keer.${later}`;
    case 'locked':
      return `Te vaak een verkeerde pincode.${later}`;
    default:
      return result.error;
  }
}

/** Plek terugnemen bij de server; bij een netwerkfout een nette melding. */
async function claimSeat(code: string, name: string, pin: string): Promise<ClaimResult> {
  try {
    const res = await fetch(claimPath(code), {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ name, pin }),
    });
    const data = (await res.json()) as ClaimResult;
    if (data && typeof data === 'object' && ('token' in data || 'error' in data)) return data;
  } catch {
    // hieronder
  }
  return { error: 'Geen verbinding met de server. Probeer het zo nog eens.', reason: 'invalid' };
}

/** Wat er misging bij het ophalen van je spellen, in gewone taal. */
export function myGamesMessage(result: Extract<MyGamesResult, { error: string }>, now = Date.now()): string {
  switch (result.reason) {
    case 'wrong':
      return 'Geen lopende spellen gevonden met deze naam en pincode. Gebruik precies de naam waarmee je meespeelt.';
    case 'locked':
      return `Te vaak een verkeerde pincode.${result.retryIn ? ` Je kunt het om ${clockTime(now + result.retryIn)} weer proberen.` : ''}`;
    default:
      return result.error;
  }
}

/** Al je lopende spellen ophalen met naam en pincode; bij een netwerkfout een nette melding. */
export async function findMyGames(name: string, pin: string): Promise<MyGamesResult> {
  try {
    const res = await fetch(MY_GAMES_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ name, pin }),
    });
    const data = (await res.json()) as MyGamesResult;
    if (data && typeof data === 'object' && (Array.isArray((data as { games?: unknown }).games) || 'error' in data)) return data;
  } catch {
    // hieronder
  }
  return { error: 'Geen verbinding met de server. Probeer het zo nog eens.', reason: 'invalid' };
}

interface ClaimProps {
  code: string;
  players: RoomPreview['players'];
  host: string;
  /** Wie er al klaarstaat (uit een seintje: `&beurt=…`). */
  initial?: number | null;
  onResume: (token: string) => void;
}

/**
 * "Speel je al mee?": kies je naam en vul je pincode in, dan speel je hier verder op jouw plek
 * (handig als een link in een andere browser of op een ander apparaat opent).
 */
export function ClaimSeat({ code, players, host, initial = null, onResume }: ClaimProps) {
  const humans = players.map((p, id) => ({ ...p, id })).filter((p) => !p.bot);
  const [chosen, setChosen] = useState<number | null>(initial !== null && humans.some((p) => p.id === initial) ? initial : null);
  const [pin, setPin] = useState(loadPin);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const player = humans.find((p) => p.id === chosen) ?? null;
  const validPin = cleanPin(pin);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!player || !validPin || busy) return;
    setBusy(true);
    setError(null);
    const result = await claimSeat(code, player.name, validPin);
    setBusy(false);
    if ('token' in result) {
      saveName(player.name);
      savePin(validPin);
      onResume(result.token);
    } else {
      setError(claimMessage(result));
    }
  };

  if (humans.length === 0) return null;
  return (
    <form className="claim" onSubmit={(e) => void submit(e)} aria-label="Speel je al mee?">
      <p className="claim-q" id="claim-names">
        Kies je naam:
      </p>
      <div className="claim-names" role="group" aria-labelledby="claim-names">
        {humans.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === chosen}
            onClick={() => {
              setChosen(p.id);
              setError(null);
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
      {player && !player.pin && (
        <p className="notice small">
          {player.name} heeft nog geen pincode. Ga verder op het apparaat waarop je meedeed
          {player.name === host ? ' en kies daar een pincode.' : `, of vraag ${host} om een nieuwe pincode voor je te maken.`}
        </p>
      )}
      {player?.pin && (
        <>
          <PinInput label={`Pincode van ${player.name}`} value={pin} onChange={setPin} invalid={Boolean(error)} autoFocus />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary big" disabled={!validPin || busy}>
            {busy ? 'Even kijken…' : `Verder spelen als ${player.name}`}
          </button>
          <p className="muted small">
            {player.name === host
              ? 'Pincode vergeten? Ga verder op het apparaat waarop je meedeed en kies daar een nieuwe.'
              : `Pincode vergeten? Vraag ${host} om een nieuwe voor je te maken.`}
          </p>
        </>
      )}
    </form>
  );
}

interface DialogProps {
  room: RoomInfo;
  /** Hoe vaak de server je pincode heeft opgeslagen. */
  saved: number;
  /** Host: de pincode die je net voor een ander maakte. */
  issued: { player: PlayerId; pin: string } | null;
  onSave: (pin: string) => void;
  onIssue: (player: PlayerId) => void;
  onClose: () => void;
}

/** Je pincode instellen of wijzigen; de host kan ook een nieuwe maken voor wie de zijne kwijt is. */
export function PinDialog({ room, saved, issued, onSave, onIssue, onClose }: DialogProps) {
  const me = room.players.find((p) => p.id === room.you);
  const isHost = Boolean(me?.isHost);
  const others = room.players.filter((p) => !p.bot && p.id !== room.you);
  const [pin, setPin] = useState('');
  const [savedAt] = useState(saved);
  const ref = useRef<HTMLDivElement>(null);
  const validPin = cleanPin(pin);
  const issuedFor = issued ? room.players.find((p) => p.id === issued.player) : undefined;
  const hostName = room.players.find((p) => p.isHost)?.name ?? 'de host';

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="pin-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog pin-dialog" ref={ref} tabIndex={-1}>
        <div className="dialog-head">
          <h2 id="pin-title">Pincode</h2>
          <button type="button" onClick={onClose}>
            Sluiten
          </button>
        </div>
        <p>
          Opent een link in een andere browser of op een ander apparaat? Kies daar <em>Speel je al mee?</em>, tik je naam aan en
          vul je pincode in. Dan speel je verder op jouw plek.
        </p>
        {me && (
          <form
            className="pin-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!validPin) return;
              onSave(validPin);
              savePin(validPin);
              setPin('');
            }}
          >
            <p className="small">
              {saved > savedAt ? (
                <strong role="status">✓ Je nieuwe pincode is opgeslagen.</strong>
              ) : me.pin ? (
                'Je hebt een pincode. Kies hieronder een nieuwe als je hem wilt wijzigen.'
              ) : (
                <strong>Je hebt nog geen pincode.</strong>
              )}
            </p>
            <div className="pin-row">
              <PinInput label={me.pin ? 'Nieuwe pincode' : 'Kies een pincode'} value={pin} onChange={setPin} />
              <button type="submit" className="primary" disabled={!validPin}>
                Opslaan
              </button>
            </div>
            <p className="muted small">
              4 cijfers, niet je bankpincode.{' '}
              {isHost ? 'Vergeten? Kies hier een nieuwe zolang je nog aan tafel zit.' : `Vergeten? Dan maakt ${hostName} een nieuwe voor je.`}
            </p>
          </form>
        )}
        {isHost && others.length > 0 && (
          <section className="pin-host" aria-label="Nieuwe pincode voor een medespeler">
            <h3>Is iemand zijn pincode kwijt?</h3>
            <p className="small muted">Maak een nieuwe en geef die door. De oude werkt dan niet meer.</p>
            {issued && issuedFor && (
              <div className="pin-issued" role="status">
                <p>
                  Nieuwe pincode voor <strong>{issuedFor.name}</strong>: <strong className="pin-code">{issued.pin}</strong>
                </p>
                <a
                  className="button whatsapp"
                  href={whatsappLink(
                    `${issuedFor.name}, je nieuwe pincode voor Eiland is ${issued.pin}. Open ${inviteLink(room.code)} en kies "Speel je al mee?" en je naam.`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Stuur via WhatsApp
                </a>
              </div>
            )}
            <div className="button-row">
              {others.map((p) => (
                <button key={p.id} type="button" onClick={() => onIssue(p.id)}>
                  Nieuwe pincode voor {p.name}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
