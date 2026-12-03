import type { Action, PlayerId, PlayerView } from '@catan-online/engine';
import {
  BOT_LEVEL_OPTIONS,
  BOT_SPEED_OPTIONS,
  inviteTitle,
  isAsyncGame,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type BotLevelSetting,
  type BotSpeedSetting,
  type RoomInfo,
} from '@catan-online/protocol';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Intent, OnlineClient, OnlineSnapshot } from '../online/client';
import { inviteLink, loadSeatsAround, saveSeatsAround, setRoomInUrl } from '../online/session';
import { useOnlineGame } from '../online/useOnlineGame';
import { useCall, type CallControls } from '../online/useCall';
import { usePush, type PushControls } from '../online/usePush';
import { GuideButton } from './Guide';
import { LeaveDialog } from './LeaveDialog';
import { NotifyPanel, whatsappLink } from './NotifyPanel';
import { CallPanel } from './CallPanel';
import type { Responder } from './ActionPanel';
import { Chat } from './Chat';
import { HouseRules } from './HouseRules';
import { StartBackdrop } from './StartBackdrop';
import { formatTurnTime, TurnTimePicker } from './TurnTimePicker';
import { GameTable } from './GameTable';
import { PlayerDot } from './Panels';
import type { SocialProps } from './SocialLayer';
import type { SeatMedia } from './TableSeats';

/** Na zoveel ms zonder zet mag je iemand porren (de server controleert dit ook). */
const POKE_AFTER_MS = 15_000;

/** Wie moet er nu iets doen (zelfde regel als de server)? */
function waitingFor(view: PlayerView): PlayerId[] {
  if (view.phase === 'gameOver') return [];
  if (view.phase === 'specialBuild') return view.buildQueue.slice(0, 1);
  if (view.phase === 'discard') return view.pendingDiscards.flatMap((n, p) => (n > 0 ? [p] : []));
  const pending = view.tradeOffer?.responses.flatMap((r, p) => (r === 'pending' ? [p] : [])) ?? [];
  return [view.currentPlayer, ...pending];
}

/** Gedempte spelers (op naam: namen zijn uniek in een kamer en blijven gelijk bij een nieuw spel). */
function useMuted(code: string) {
  const key = `eiland.muted.${code}`;
  const [muted, setMuted] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(sessionStorage.getItem(key) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = useCallback(
    (name: string) => {
      setMuted((old) => {
        const next = new Set(old);
        if (next.has(name)) next.delete(name);
        else next.add(name);
        try {
          sessionStorage.setItem(key, JSON.stringify([...next]));
        } catch {
          // alleen een gemak
        }
        return next;
      });
    },
    [key],
  );
  return { muted, toggle };
}

interface Props {
  intent: Intent;
  onExit: (message?: string) => void;
}

export function OnlineScreen({ intent, onExit }: Props) {
  const { snapshot, client } = useOnlineGame(intent);
  // Eén gesprek voor lobby én spel: het loopt door als het spel begint.
  const call = useCall(client, snapshot);
  // Seintjes als je aan de beurt bent (op je gemak spelen).
  const push = usePush(client, snapshot?.pushKey ?? null, (snapshot?.room?.you ?? null) !== null);

  useEffect(() => {
    if (snapshot?.code) setRoomInUrl(snapshot.code);
  }, [snapshot?.code]);

  // Titel van het tabblad laat zien dat jij iets moet doen (handig als je in een ander tabblad zit).
  // Afleggen bij een 7 zit niet in `legal` (vrije keuze), dus die apart meetellen.
  const view = snapshot?.view;
  const you = snapshot?.room?.you ?? null;
  const mustDiscard = Boolean(view && you !== null && (view.pendingDiscards[you] ?? 0) > 0);
  const needsMe = Boolean(view && view.phase !== 'gameOver' && (snapshot!.legal.length > 0 || mustDiscard));
  useEffect(() => {
    document.title = needsMe ? '● Jij bent aan zet — Eiland' : 'Eiland';
    return () => {
      document.title = 'Eiland';
    };
  }, [needsMe]);

  if (!snapshot || !client) return <Centered>Verbinden met de server…</Centered>;

  if (snapshot.fatal) {
    return (
      <Centered>
        <p>{snapshot.fatal}</p>
        <button type="button" className="primary" onClick={() => onExit()}>
          Terug naar het begin
        </button>
      </Centered>
    );
  }

  /** Echt vertrekken: plek opgeven (lobby) of na afloop. */
  const leave = () => {
    client.leave();
    setRoomInUrl(null);
    onExit();
  };
  /** Het spel voor iedereen stoppen (host): de kamer verdwijnt. */
  const end = () => {
    const code = snapshot.room?.code ?? '';
    client.end();
    setRoomInUrl(null);
    onExit(`Je hebt het spel in kamer ${code} gestopt.`);
  };
  /** Tijdens een spel: alleen de verbinding sluiten; de plek blijft en je kunt terugkomen. */
  const pause = () => {
    client.dispose();
    setRoomInUrl(null);
    onExit(`Je plek in kamer ${snapshot.room?.code ?? ''} blijft bewaard.`);
  };

  if (!snapshot.room) {
    return <Centered>{snapshot.status === 'open' ? 'Kamer openen…' : 'Verbinden met de server…'}</Centered>;
  }
  if (snapshot.room.status === 'lobby' || !snapshot.view) {
    return <Lobby snapshot={snapshot} room={snapshot.room} client={client} call={call} push={push} onLeave={leave} />;
  }
  return <OnlineGame snapshot={snapshot} room={snapshot.room} client={client} call={call} push={push} onLeave={leave} onPause={pause} onEnd={end} />;
}

const BOT_LEVEL_LABEL: Record<BotLevelSetting, string> = {
  easy: 'Makkelijk',
  normal: 'Normaal',
  hard: 'Moeilijk',
  ultra: 'Ultra',
};

const BOT_SPEED_LABEL: Record<BotSpeedSetting, string> = {
  fast: 'Snel',
  normal: 'Normaal',
  slow: 'Rustig',
};

const BOT_LEVEL_HELP: Record<BotLevelSetting, string> = {
  easy: 'Makkelijke bots maken bewust foutjes en zijn mild bij ruilen — fijn voor beginners.',
  normal: 'Normale bots bouwen op goede plekken, sparen voor steden en handelen met de bank.',
  hard: 'Moeilijke bots kiezen hun doel scherper, doen zelf ruilvoorstellen en jagen op de koploper.',
  ultra:
    'Ultra-bots spelen om te winnen: sterke openingen, steden, ridders en de langste route. Ze ruilen alleen als het hen helpt en helpen nooit wie bijna wint.',
};

const PLAYER_COUNT_OPTIONS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="start">
      <StartBackdrop />
      <div className="dialog">{children}</div>
    </div>
  );
}

function ConnectionBanner({ snapshot, client }: { snapshot: OnlineSnapshot; client: OnlineClient }) {
  return (
    <>
      {snapshot.status === 'reconnecting' && (
        <div className="warning" role="status">
          Verbinding verbroken — opnieuw verbinden…
        </div>
      )}
      {snapshot.notice && (
        <div className="error" role="alert">
          {snapshot.notice}
          <button type="button" aria-label="Sluiten" onClick={() => client.dismissNotice()}>
            ×
          </button>
        </div>
      )}
    </>
  );
}

interface ScreenProps {
  snapshot: OnlineSnapshot;
  room: RoomInfo;
  client: OnlineClient;
  call: CallControls;
  push: PushControls;
  onLeave: () => void;
  onPause?: () => void;
  onEnd?: () => void;
}

function Lobby({ snapshot, room, client, call, push, onLeave }: ScreenProps) {
  const [copied, setCopied] = useState(false);
  const link = inviteLink(room.code);
  const me = room.players.find((p) => p.id === room.you);
  const host = room.players.find((p) => p.isHost);
  const canStart = me?.isHost && room.players.length >= MIN_PLAYERS;
  const target = room.settings.playerCount;
  const capacity = target ?? MAX_PLAYERS;
  const missing = target === null ? 0 : Math.max(0, target - room.players.length);

  return (
    <div className="start">
      <StartBackdrop />
      <div className="dialog lobby">
        <div className="lobby-head">
          <h1>Kamer {room.code}</h1>
          <GuideButton
            className="guide-open"
            topic={isAsyncGame(room.settings) ? 'async' : 'online'}
            context={{
              turnSeconds: room.settings.turnSeconds,
              victoryPoints: room.settings.victoryPoints,
              discardLimit: room.settings.discardLimit,
              friendlyRobber: room.settings.friendlyRobber,
            }}
          />
        </div>
        <ConnectionBanner snapshot={snapshot} client={client} />
        <div className="group">
          <p>Stuur deze link naar je medespelers:</p>
          <div className="invite">
            <input readOnly value={link} aria-label="Uitnodigingslink" onFocus={(e) => e.target.select()} />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(link).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                });
              }}
            >
              {copied ? 'Gekopieerd ✓' : 'Kopieer'}
            </button>
          </div>
          <p className="muted small">
            Of laat ze de code <strong className="code">{room.code}</strong> invullen.
          </p>
          <a
            className="button whatsapp"
            href={whatsappLink(`${inviteTitle(host?.name ?? me?.name ?? 'Iemand')}! ${link}`)}
            target="_blank"
            rel="noopener noreferrer"
          >
            📲 Uitnodigen via WhatsApp
          </a>
        </div>

        <div className="group">
          <h3>
            Spelers ({room.players.length}/{capacity})
          </h3>
          <label className="field-inline">
            Aantal spelers
            {me?.isHost ? (
              <select
                aria-label="Aantal spelers"
                value={target ?? ''}
                onChange={(e) => client.updateSettings({ playerCount: e.target.value === '' ? null : Number(e.target.value) })}
              >
                <option value="">Ik start zelf</option>
                {PLAYER_COUNT_OPTIONS.map((n) => (
                  <option key={n} value={n} disabled={n < room.players.length}>
                    {n} spelers
                  </option>
                ))}
              </select>
            ) : (
              <strong>{target === null ? `${MIN_PLAYERS} tot ${MAX_PLAYERS}` : target}</strong>
            )}
          </label>
          <p className="muted small">
            {target === null
              ? `${host?.name ?? 'De host'} start het spel zodra iedereen er is (${MIN_PLAYERS} tot ${MAX_PLAYERS} spelers).`
              : missing > 0
                ? `Het spel begint vanzelf zodra er ${target} spelers zijn (bots tellen mee): nog ${missing} ${missing === 1 ? 'speler' : 'spelers'}. ${host?.name ?? 'De host'} kan ook eerder starten.`
                : `Alle ${target} plekken zijn bezet.`}
          </p>
          {room.players.length >= 5 && (
            <p className="hint small">
              Met {room.players.length} spelers: een groter eiland (30 tegels, 2 woestijnen, 11 havens), meer kaarten en
              na elke beurt een <strong>bouwronde</strong> waarin de anderen mogen bouwen.
              {room.settings.discardLimit === 7 && ' Tip: zet "Afleggen bij een 7" op 10 kaarten; je krijgt tussen je beurten meer kaarten.'}
            </p>
          )}
          <ul className="lobby-players">
            {room.players.map((p) => (
              <li key={p.id}>
                <span className="player-dot neutral" aria-hidden />
                {p.name}
                {p.id === room.you && <span className="muted small"> (jij)</span>}
                {p.isHost && <span className="badge">host</span>}
                {p.bot && <span className="badge muted-badge">bot</span>}
                {!p.connected && <span className="offline small">offline</span>}
                {me?.isHost && p.id !== room.you && (
                  <button
                    type="button"
                    className="link-button"
                    aria-label={`${p.name} verwijderen`}
                    title="Verwijderen"
                    onClick={() => client.removePlayer(p.id)}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
          {me?.isHost && room.players.length < capacity && (
            <button type="button" onClick={() => client.addBot()}>
              + Bot toevoegen
            </button>
          )}
          {(me?.isHost || room.players.some((p) => p.bot)) && (
            <label className="field-inline">
              Niveau van de bots
              {me?.isHost ? (
                <select
                  aria-label="Niveau van de bots"
                  value={room.settings.botLevel}
                  onChange={(e) => client.updateSettings({ botLevel: e.target.value as BotLevelSetting })}
                >
                  {BOT_LEVEL_OPTIONS.map((l) => (
                    <option key={l} value={l}>
                      {BOT_LEVEL_LABEL[l]}
                    </option>
                  ))}
                </select>
              ) : (
                <strong>{BOT_LEVEL_LABEL[room.settings.botLevel]}</strong>
              )}
            </label>
          )}
          {(me?.isHost || room.players.some((p) => p.bot)) && (
            <label className="field-inline">
              Tempo van de bots
              {me?.isHost ? (
                <select
                  aria-label="Tempo van de bots"
                  value={room.settings.botSpeed}
                  onChange={(e) => client.updateSettings({ botSpeed: e.target.value as BotSpeedSetting })}
                >
                  {BOT_SPEED_OPTIONS.map((sp) => (
                    <option key={sp} value={sp}>
                      {BOT_SPEED_LABEL[sp]}
                    </option>
                  ))}
                </select>
              ) : (
                <strong>{BOT_SPEED_LABEL[room.settings.botSpeed]}</strong>
              )}
            </label>
          )}
          {room.players.some((p) => p.bot) && (
            <p className="muted small">
              {BOT_LEVEL_HELP[room.settings.botLevel]} Wat bots en andere spelers doen, zie je bovenaan het bord en onder
              "Sinds jouw vorige beurt".
            </p>
          )}
          <p className="muted small">Bij de start worden de beurtvolgorde en de kleuren geloot.</p>
        </div>

        <div className="group">
          <h3>Tijd per beurt</h3>
          <TurnTimePicker
            value={room.settings.turnSeconds}
            editable={!!me?.isHost}
            onChange={(turnSeconds) => client.updateSettings({ turnSeconds })}
          />
          {room.settings.turnSeconds === null ? (
            <p className="muted small">
              Iedereen neemt de tijd die hij of zij nodig heeft. Wie 30 seconden de verbinding kwijt is, wordt door een bot
              vervangen tot hij of zij terug is.
            </p>
          ) : isAsyncGame(room.settings) ? (
            <p className="muted small">
              <strong>Op je gemak:</strong> iedereen heeft {formatTurnTime(room.settings.turnSeconds)} voor zijn of haar hele
              beurt en doet die wanneer het uitkomt. Je kunt Eiland gewoon sluiten; het spel loopt door en wie aan de beurt is
              krijgt een seintje. Wacht je op anderen (afleggen bij een 7, antwoord op je ruilvoorstel), dan staat jouw klok stil.
              Is je tijd om, dan maakt een bot je beurt af; na twee gemiste beurten achter elkaar speelt de bot voor je tot je terug bent. Er is
              geen bouwronde.
            </p>
          ) : (
            <p className="muted small">
              <strong>Samen online:</strong> de tijd geldt voor je hele beurt en staat stil zolang je op anderen wacht. Is je tijd
              om, dan maakt een bot je beurt af (dobbelen, zo nodig de rover, beëindigen). Wie twee beurten achter elkaar de tijd
              laat verlopen of 30 seconden de verbinding kwijt is, wordt door een bot vervangen tot hij of zij terug is. Vanaf 10
              minuten per beurt speel je op je gemak.
            </p>
          )}
        </div>

        {isAsyncGame(room.settings) && <NotifyPanel push={push} isPlayer={room.you !== null} />}

        <div className="group" role="radiogroup" aria-labelledby="chat-mode-title">
          <h3 id="chat-mode-title">Chat</h3>
          <label className="check">
            <input
              type="radio"
              name="chat-mode"
              checked={room.settings.chatFilter}
              disabled={!me?.isHost}
              onChange={() => client.updateSettings({ chatFilter: true })}
            />
            <span>
              <strong>Netjes</strong>: grove woorden worden vervangen door sterretjes
            </span>
          </label>
          <label className="check">
            <input
              type="radio"
              name="chat-mode"
              checked={!room.settings.chatFilter}
              disabled={!me?.isHost}
              onChange={() => client.updateSettings({ chatFilter: false })}
            />
            <span>
              <strong>Volwassenenversie (18+)</strong>: niets wordt weggesterd
            </span>
          </label>
          <p className="muted small">
            {me?.isHost ? 'Jij als host kiest dit voor de hele kamer. ' : 'De host kiest dit voor de hele kamer. '}
            Iedereen kan in het spel ook een speler dempen (🔈 bij de spelers).
          </p>
        </div>

        <div className="group">
          <h3>Huisregels</h3>
          <HouseRules value={room.settings} onChange={me?.isHost ? (change) => client.updateSettings(change) : undefined} />
        </div>

        {me?.isHost ? (
          <button type="button" className="primary big" disabled={!canStart} onClick={() => client.start()}>
            {canStart ? 'Start het spel' : `Wachten op spelers (minimaal ${MIN_PLAYERS})`}
          </button>
        ) : (
          <p className="hint">
            {missing > 0
              ? `Wachten op nog ${missing} ${missing === 1 ? 'speler' : 'spelers'} (of tot ${host?.name ?? 'de host'} het spel start)…`
              : `Wachten tot ${host?.name ?? 'de host'} het spel start…`}
          </p>
        )}

        <CallPanel call={call} room={room} colors={false} />
        <Chat messages={snapshot.chat} onSend={(t) => client.sendChat(t)} adult={!room.settings.chatFilter} />
        <button type="button" onClick={onLeave}>
          Kamer verlaten
        </button>
      </div>
    </div>
  );
}

function OnlineGame({ snapshot, room, client, call, push, onLeave, onPause, onEnd }: ScreenProps) {
  const view = snapshot.view!;
  const me: PlayerId | null = room.you;
  const [leaving, setLeaving] = useState(false);
  const { muted: mutedNames, toggle: toggleMutedName } = useMuted(room.code);
  const names = useMemo(() => {
    const list: string[] = [];
    for (const p of room.players) list[p.id] = p.name;
    return list;
  }, [room.players]);
  const connected = useMemo(() => {
    const list: boolean[] = [];
    for (const p of room.players) list[p.id] = p.connected;
    return list;
  }, [room.players]);
  const bots = useMemo(() => room.players.map((p) => p.bot), [room.players]);
  const autopilot = useMemo(() => {
    const list: boolean[] = [];
    for (const p of room.players) list[p.id] = p.autopilot;
    return list;
  }, [room.players]);
  const onAutopilot = me !== null && autopilot[me] === true && view.phase !== 'gameOver';
  // De anderen rondom het bord, of (uit) alles in de zijbalk zodat het bord groter wordt.
  const [around, setAround] = useState(loadSeatsAround);
  const toggleAround = () => {
    setAround(!around);
    saveSeatsAround(!around);
  };

  const responders = useMemo<Responder[]>(() => {
    const offer = view.tradeOffer;
    if (me === null || !offer || offer.responses[me] !== 'pending') return [];
    return [{ player: me, canAccept: snapshot.legal.some((a) => a.type === 'respondTrade' && a.accept) }];
  }, [view.tradeOffer, me, snapshot.legal]);

  const dispatch = (_player: PlayerId, action: Action) => {
    client.sendAction(action);
    return true;
  };

  // Porren: pas als er een tijdje niets gebeurd is.
  const [quietSince, setQuietSince] = useState(() => Date.now());
  const [, setTick] = useState(0);
  useEffect(() => setQuietSince(Date.now()), [snapshot.events.length]);
  useEffect(() => {
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(0, quietSince + POKE_AFTER_MS - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [quietSince]);
  const waiting = waitingFor(view);
  const async = isAsyncGame(room.settings);
  // Op je gemak: wie moet er nu iets doen en is niet online? Die kun je via WhatsApp porren.
  const offline = waiting.find((p) => p !== me && !bots[p] && !connected[p]);
  const nudge =
    async && offline !== undefined && view.phase !== 'gameOver'
      ? {
          label: `Seintje aan ${names[offline]} via WhatsApp`,
          text: `${names[offline]}, je bent aan de beurt in Eiland (kamer ${room.code})! ${inviteLink(room.code)}`,
        }
      : null;

  const social: SocialProps = {
    live: snapshot.live,
    muted: new Set(room.players.filter((p) => mutedNames.has(p.name)).map((p) => p.id)),
    onToggleMute: (p) => toggleMutedName(names[p] ?? ''),
    onReact: (emoji) => client.react(emoji),
    onSay: (text) => client.sendChat(text),
    canPoke: (p) =>
      me !== null && p !== me && waiting.includes(p) && !bots[p] && !autopilot[p] && Date.now() - quietSince >= POKE_AFTER_MS,
    onPoke: (p) => client.poke(p),
    inCall: new Set(room.players.filter((p) => p.call).map((p) => p.id)),
    speaking: new Set(room.players.filter((p) => call.state.speaking.has(p.key) && !mutedNames.has(p.name)).map((p) => p.id)),
  };

  // Rondom het bord: camera en spraak per speler.
  const media: (SeatMedia | null)[] = [];
  for (const p of room.players) {
    media[p.id] = {
      inCall: Boolean(p.call),
      cam: Boolean(p.call?.cam),
      mic: p.call?.mic ?? false,
      speaking: call.state.speaking.has(p.key) && !mutedNames.has(p.name),
      stream: p.id === me ? null : (call.state.peers.find((peer) => peer.key === p.key)?.stream ?? null),
    };
  }
  const table = {
    around,
    media,
    self: me !== null ? (media[me] ?? null) : null,
    // Zonder plekken rond het bord staat je eigen beeld bij de andere in de zijbalk.
    selfStream: around && call.state.cam ? call.state.local : null,
  };

  return (
    <>
      <GameTable
        view={view}
        me={me}
        legal={snapshot.legal}
        names={names}
        events={snapshot.events}
        intro={`Spel gestart met ${names.join(', ')}.`}
        dispatch={dispatch}
        responders={responders}
        online
        connected={connected}
        bots={bots}
        autopilot={autopilot}
        timer={snapshot.timer}
        turnSeconds={room.settings.turnSeconds}
        subtitle={
          <>
            Kamer <strong className="code">{room.code}</strong> · {view.turn === 0 ? 'opbouwronde' : `beurt ${view.turn}`}
            {async && ` · op je gemak (${formatTurnTime(room.settings.turnSeconds)} per beurt)`}
            {room.spectators > 0 && ` · ${room.spectators} kijker${room.spectators === 1 ? '' : 's'}`}
          </>
        }
        headerActions={
          <>
          <button
            type="button"
            className="around-toggle"
            aria-pressed={around}
            aria-label="Spelers rond het bord"
            title={
              around
                ? 'Spelers en camera\'s staan rondom het bord. Klik om ze naar de zijbalk te verplaatsen (groter bord).'
                : 'Spelers en camera\'s staan in de zijbalk. Klik om ze rondom het bord te zetten, zoals aan een echte tafel.'
            }
            onClick={toggleAround}
          >
            <span aria-hidden>🪑</span> <span className="around-label">Rond het bord</span>
          </button>
          <button
            type="button"
            onClick={() => {
              // Toeschouwers en na afloop: gewoon weg. Spelers kiezen: even weg of (host) stoppen.
              if (view.phase === 'gameOver' || me === null) onLeave();
              else setLeaving(true);
            }}
          >
            Verlaten
          </button>
          </>
        }
        banner={
          <>
            <ConnectionBanner snapshot={snapshot} client={client} />
            {onAutopilot && (
              <div className="warning" role="status">
                <p>De bot speelt voor jou omdat de tijd een paar keer verliep.</p>
                <button type="button" className="primary" onClick={() => client.back()}>
                  Zelf verder spelen
                </button>
              </div>
            )}
          </>
        }
        sideExtra={
          <>
            {async && <NotifyPanel push={push} isPlayer={me !== null} whatsapp={nudge} />}
            {/* Chat eerst: die gebruik je het meest; spraak en video staan eronder. */}
            <Chat messages={snapshot.chat} onSend={(t) => client.sendChat(t)} muted={mutedNames} adult={!room.settings.chatFilter} />
            <CallPanel call={call} room={room} muted={mutedNames} showVideos={!around} />
          </>
        }
        social={social}
        table={table}
        gameOverActions={<Rematch room={room} client={client} onLeave={onLeave} />}
      />
      {leaving && (
        <LeaveDialog
          async={async}
          isHost={room.players.find((p) => p.id === me)?.isHost ?? false}
          hostName={room.players.find((p) => p.isHost)?.name ?? 'de host'}
          others={room.players.filter((p) => p.id !== me && !p.bot).map((p) => p.name)}
          onPause={() => onPause?.()}
          onEnd={() => onEnd?.()}
          onClose={() => setLeaving(false)}
        />
      )}
    </>
  );
}


/** Na afloop: "nog een potje". Als alle verbonden spelers willen, gaat iedereen terug naar de lobby. */
export function Rematch({ room, client, onLeave }: { room: RoomInfo; client: OnlineClient; onLeave: () => void }) {
  const me = room.players.find((p) => p.id === room.you);
  const humans = room.players.filter((p) => !p.bot && p.connected);
  return (
    <div className="rematch">
      {me && (
        <>
          <button type="button" className="primary" aria-pressed={me.rematch} onClick={() => client.rematch(!me.rematch)}>
            {me.rematch ? '✓ Jij doet mee — toch niet' : 'Nog een potje!'}
          </button>
          <p className="small" aria-live="polite">
            {humans.map((p, i) => (
              <span key={p.id}>
                {i > 0 && ' · '}
                <PlayerDot player={p.id} /> {p.name} {p.rematch ? '✓' : '…'}
              </span>
            ))}
          </p>
          <p className="muted small">Doet iedereen mee, dan ga je samen terug naar de lobby (zelfde spelers en instellingen).</p>
        </>
      )}
      <button type="button" onClick={onLeave}>
        Terug naar het begin
      </button>
    </div>
  );
}
