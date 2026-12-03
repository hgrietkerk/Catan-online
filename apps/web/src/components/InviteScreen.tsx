import {
  cleanName,
  DEFAULT_SETTINGS,
  formatTurnTime,
  isAsyncGame,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type RoomPreview,
} from '@catan-online/protocol';
import { useEffect, useState } from 'react';
import { loadName, saveName } from '../online/session';
import { GuideButton } from './Guide';
import { StartBackdrop } from './StartBackdrop';

type Loaded = { kind: 'loading' } | { kind: 'found'; preview: RoomPreview } | { kind: 'missing' } | { kind: 'error' };

/** Haalt de openbare samenvatting van een kamer op (`GET /api/kamer/CODE`). */
async function fetchPreview(code: string): Promise<Loaded> {
  try {
    const res = await fetch(`/api/kamer/${encodeURIComponent(code)}`, { headers: { accept: 'application/json' } });
    if (res.status === 404) return { kind: 'missing' };
    if (!res.ok) return { kind: 'error' };
    const preview = (await res.json()) as RoomPreview;
    return preview && typeof preview.host === 'string' && preview.settings ? { kind: 'found', preview } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

/** De instellingen van de host in gewone zinnen, voor het welkomstscherm. */
export function inviteRules(preview: RoomPreview): string[] {
  const { settings, host } = preview;
  const lines: string[] = [];
  lines.push(
    settings.playerCount
      ? `👥 We spelen met ${settings.playerCount} spelers (bots tellen mee).`
      : `👥 We spelen met ${MIN_PLAYERS} tot ${MAX_PLAYERS} spelers; ${host} start het spel.`,
  );
  if (settings.turnSeconds === null) lines.push('⏱ Er is geen tijdslimiet per beurt.');
  else if (isAsyncGame(settings)) {
    lines.push(
      `⏱ Iedereen heeft ${formatTurnTime(settings.turnSeconds)} per beurt. Je speelt op je gemak: je kunt Eiland sluiten en krijgt een seintje als je aan de beurt bent.`,
    );
  } else lines.push(`⏱ Iedereen heeft ${formatTurnTime(settings.turnSeconds)} per beurt; we spelen tegelijk online.`);
  lines.push(
    settings.chatFilter
      ? '💬 De chat is netjes: grove woorden worden sterretjes.'
      : '💬 De chat is niet gecensureerd (volwassenenversie, 18+).',
  );
  const rules = [`🏆 Wie het eerst ${settings.victoryPoints} punten heeft, wint`];
  if (settings.discardLimit !== DEFAULT_SETTINGS.discardLimit) rules.push(`afleggen bij een 7 vanaf ${settings.discardLimit + 1} kaarten`);
  if (settings.friendlyRobber) rules.push('de rover is vriendelijk voor wie minder dan 3 punten heeft');
  lines.push(`${rules.join('; ')}.`);
  return lines;
}

interface Props {
  code: string;
  /** Meedoen (in de lobby) of meekijken (spel al begonnen). */
  onJoin: (name: string) => void;
  onHome: () => void;
}

/**
 * Welkomstscherm voor wie een uitnodigingslink opent: wie je uitnodigt, hoe
 * het spel is ingesteld en wie er al zijn; je meldt je aan met je naam.
 */
export function InviteScreen({ code, onJoin, onHome }: Props) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [name, setName] = useState(loadName);
  const validName = cleanName(name);

  useEffect(() => {
    let cancelled = false;
    void fetchPreview(code).then((result) => !cancelled && setLoaded(result));
    return () => {
      cancelled = true;
    };
  }, [code]);

  const join = () => {
    if (!validName) return;
    saveName(validName);
    onJoin(validName);
  };

  const preview = loaded.kind === 'found' ? loaded.preview : null;
  const target = preview?.settings.playerCount ?? MAX_PLAYERS;
  const full = preview?.status === 'lobby' && preview.players.length >= target;
  const canJoin = loaded.kind === 'error' || (preview !== null && preview.status !== 'finished' && !full);

  return (
    <div className="start start-home">
      <StartBackdrop />
      <header className="hero">
        <h1 className="hero-title">Eiland</h1>
        <p className="hero-tagline">voor supermannen</p>
      </header>
      <div className="dialog invite-welcome" aria-live="polite">
        {loaded.kind === 'loading' && <p className="muted">Uitnodiging laden…</p>}

        {loaded.kind === 'missing' && (
          <>
            <h2>Kamer {code} bestaat niet (meer)</h2>
            <p className="muted">Misschien is het spel al afgelopen of is de code verkeerd overgenomen.</p>
          </>
        )}

        {loaded.kind === 'error' && (
          <>
            <h2>Welkom bij Eiland!</h2>
            <p className="muted">
              Je bent uitgenodigd voor kamer <strong className="code">{code}</strong>. De details konden niet geladen worden, maar
              meedoen kan gewoon.
            </p>
          </>
        )}

        {preview && (
          <>
            <h2>Welkom bij dit spel!</h2>
            <p className="invite-lead">
              <strong>{preview.host}</strong> nodigt je uit voor een rondje Eiland.
            </p>
            {preview.status === 'playing' && <p className="hint">Het spel is al begonnen. Je kunt meekijken.</p>}
            {preview.status === 'finished' && <p className="hint">Dit spel is al afgelopen.</p>}
            {preview.status === 'lobby' && (
              <>
                <p>{preview.host} heeft het zo ingesteld:</p>
                <ul className="invite-rules">
                  {inviteRules(preview).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className="invite-players">
                  <strong>
                    Al aangemeld ({preview.players.length}
                    {preview.settings.playerCount ? `/${preview.settings.playerCount}` : ''}):
                  </strong>{' '}
                  {preview.players.map((p) => p.name).join(', ')}
                </p>
                {full && <p className="hint">Alle plekken zijn bezet. Vraag {preview.host} om je een plek te geven.</p>}
              </>
            )}
          </>
        )}

        {canJoin && (
          <form
            className="group"
            onSubmit={(e) => {
              e.preventDefault();
              join();
            }}
          >
            <label className="field">
              {preview?.status === 'playing' ? 'Jouw naam' : 'Meld je aan met je naam'}
              <input
                value={name}
                maxLength={MAX_NAME_LENGTH}
                onChange={(e) => setName(e.target.value)}
                placeholder="bijv. Anna"
                autoComplete="nickname"
                autoFocus
              />
            </label>
            <button type="submit" className="primary big" disabled={!validName}>
              {preview?.status === 'playing' ? 'Meekijken' : 'Meedoen'}
            </button>
            {preview?.status === 'lobby' && (
              <p className="muted small">
                {preview.settings.playerCount
                  ? `Het spel begint zodra er ${preview.settings.playerCount} spelers zijn, of eerder als ${preview.host} het start.`
                  : `Het spel begint zodra ${preview.host} het start.`}
              </p>
            )}
          </form>
        )}

        <GuideButton
          className="text-button"
          context={
            preview
              ? {
                  turnSeconds: preview.settings.turnSeconds,
                  victoryPoints: preview.settings.victoryPoints,
                  discardLimit: preview.settings.discardLimit,
                  friendlyRobber: preview.settings.friendlyRobber,
                }
              : undefined
          }
        >
          📖 Nog nooit gespeeld? Zo werkt Eiland
        </GuideButton>
        <button type="button" className="text-button" onClick={onHome}>
          {loaded.kind === 'missing' || preview?.status === 'finished' || full ? 'Naar het beginscherm' : 'Liever zelf een kamer maken'}
        </button>
      </div>
    </div>
  );
}
