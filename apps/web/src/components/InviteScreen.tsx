import { cleanName, isAsyncGame, MAX_NAME_LENGTH, MAX_PLAYERS, type RoomPreview } from '@catan-online/protocol';
import { useEffect, useState } from 'react';
import { settingPills } from '../game/settings';
import { loadName, saveName } from '../online/session';
import { GuideButton } from './Guide';
import { Pregame } from './StartScreen';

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
    <Pregame small>
      <section className="panel start-panel invite-panel" aria-live="polite">
        {loaded.kind === 'loading' && <p className="muted">Uitnodiging laden…</p>}

        {loaded.kind === 'missing' && (
          <>
            <h2 className="invite-lead">Kamer {code} bestaat niet (meer)</h2>
            <p className="muted">Misschien is het spel al afgelopen of is de code verkeerd overgenomen.</p>
          </>
        )}

        {loaded.kind === 'error' && (
          <>
            <h2 className="invite-lead">Welkom bij Eiland!</h2>
            <p className="muted">
              Je bent uitgenodigd voor kamer <strong className="code">{code}</strong>. De details konden niet geladen worden, maar
              meedoen kan gewoon.
            </p>
          </>
        )}

        {preview && (
          <>
            <h2 className="invite-lead">
              <strong>{preview.host}</strong> nodigt je uit voor een rondje Eiland.
            </h2>
            {preview.status === 'playing' && <p className="notice">Het spel is al begonnen. Je kunt meekijken.</p>}
            {preview.status === 'finished' && <p className="notice">Dit spel is al afgelopen.</p>}
            {preview.status === 'lobby' && (
              <>
                <ul className="pills" aria-label={`Zo heeft ${preview.host} het ingesteld`}>
                  {settingPills(preview.settings).map((pill) => (
                    <li key={pill} className="pill">
                      {pill}
                    </li>
                  ))}
                </ul>
                {isAsyncGame(preview.settings) && (
                  <p className="muted small">Op je gemak: je kunt Eiland sluiten en krijgt een seintje als je aan de beurt bent.</p>
                )}
                <p className="small">
                  <strong>
                    Al aangemeld ({preview.players.length}
                    {preview.settings.playerCount ? `/${preview.settings.playerCount}` : ''}):
                  </strong>{' '}
                  {preview.players.map((p) => p.name).join(', ')}
                </p>
                {full && <p className="notice">Alle plekken zijn bezet. Vraag {preview.host} om je een plek te geven.</p>}
              </>
            )}
          </>
        )}

        {canJoin && (
          <form
            className="join-form"
            onSubmit={(e) => {
              e.preventDefault();
              join();
            }}
          >
            <label className="field">
              {preview?.status === 'playing' ? 'Jouw naam' : 'Meld je aan met je naam'}
              <input
                className="big-input"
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
      </section>

      <nav className="wood-links" aria-label="Meer">
        <GuideButton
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
          Nog nooit gespeeld? Zo werkt Eiland
        </GuideButton>
        <button type="button" onClick={onHome}>
          {loaded.kind === 'missing' || preview?.status === 'finished' || full ? 'Naar het beginscherm' : 'Liever zelf een kamer maken'}
        </button>
      </nav>
    </Pregame>
  );
}
