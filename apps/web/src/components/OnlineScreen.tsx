import type { Action, PlayerId, PlayerView } from '@catan-online/engine';
import {
  BOT_LEVEL_LABEL,
  BOT_LEVEL_OPTIONS,
  BOT_SPEED_OPTIONS,
  DISCARD_LIMIT_OPTIONS,
  inviteTitle,
  isAsyncGame,
  MAX_PLAYERS,
  MIN_PLAYERS,
  gameName,
  roomLabel,
  type BotLevelSetting,
  type BotSpeedSetting,
  type RoomInfo,
  VICTORY_POINT_OPTIONS,
} from '@catan-online/protocol';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Intent, OnlineClient, OnlineSnapshot } from '../online/client';
import { inviteLink, loadSeatsAround, saveSeatsAround, setRoomInUrl, turnLink } from '../online/session';
import { useOnlineGame } from '../online/useOnlineGame';
import { useOtherRooms, type OtherRoom } from '../online/myRooms';
import { useMediaQuery } from '../game/useMediaQuery';
import { MenuRooms, RoomTabs } from './RoomSwitch';
import { useCall, type CallControls } from '../online/useCall';
import { usePush, type PushControls } from '../online/usePush';
import { useSms, type SmsControls } from '../online/useSms';
import { GuideButton } from './Guide';
import { EndGameDialog, homeMessage, LobbyCancelDialog, lobbyHomeMessage, QuitGameDialog, quitMessage } from './EndGameDialog';
import { BotModePicker, botModeOf, botTurnsNote, selfBotMessage } from './SelfBot';
import { RoomNameField, RoomTitle } from './RoomName';
import { NotifyPanel, whatsappLink } from './NotifyPanel';
import { OtherDeviceDialog } from './OtherDevice';
import { BannerDialog } from './BannerDialog';
import { skyMessages } from '../game/banners';
import { CallPanel } from './CallPanel';
import { missingCards, type Responder } from './ActionPanel';
import { Chat } from './Chat';
import { StartBackdrop } from './StartBackdrop';
import { Pregame } from './StartScreen';
import { Avatar } from './Avatar';
import { settingPills, timeMode, timeNote, TRAINING_NOTE, turnTimeOptions } from '../game/settings';
import { formatTurnTime, TurnTimePicker } from './TurnTimePicker';
import { GameTable } from './GameTable';
import { PlayerDot } from './Panels';
import type { SocialProps } from './SocialLayer';
import type { SeatMedia } from './TableSeats';

/** Naam van de host, voor "Spel van …" als het spel geen eigen naam heeft. */
const hostOf = (room: RoomInfo): string | undefined => room.players.find((p) => p.isHost)?.name;

/** Hoe dit spel heet als kop: "Familie" of "Spel van Hans". */
const nameOf = (room: RoomInfo): string => gameName(room.code, room.settings.name, hostOf(room));

/** Hoe dit spel heet midden in een zin: "Familie" of "het spel van Hans". */
const labelOf = (room: RoomInfo): string => roomLabel(room.code, room.settings.name, hostOf(room));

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
  /** Opnieuw verbinden met een nieuwe bedoeling (bijv. je plek hier terugnemen). */
  onResume: (intent: Intent) => void;
}

export function OnlineScreen({ intent, onExit, onResume }: Props) {
  const { snapshot, client } = useOnlineGame(intent);
  // Eén gesprek voor lobby én spel: het loopt door als het spel begint.
  const call = useCall(client, snapshot);
  // Seintjes als je aan de beurt bent (op je gemak spelen).
  const push = usePush(client, snapshot?.pushKey ?? null, (snapshot?.room?.you ?? null) !== null);
  // En per sms, als de server dat kan (één keer je nummer bevestigen geldt voor al je spellen).
  const sms = useSms(client, snapshot?.sms === true, (snapshot?.room?.you ?? null) !== null, snapshot?.smsReply ?? null);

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
    // Je plek ging verder op een ander apparaat: hier kun je hem met dezelfde sleutel terugnemen.
    const back = snapshot.replaced && snapshot.code && snapshot.token ? { code: snapshot.code, token: snapshot.token } : null;
    return (
      <Centered>
        <p>{snapshot.fatal}</p>
        <div className="button-row">
          {back && (
            <button type="button" className="primary" onClick={() => onResume({ kind: 'resume', ...back })}>
              Hier verder spelen
            </button>
          )}
          <button type="button" className={back ? undefined : 'primary'} onClick={() => onExit()}>
            Terug naar het begin
          </button>
        </div>
      </Centered>
    );
  }

  /** Echt vertrekken: plek opgeven (lobby) of na afloop. */
  const leave = () => {
    const room = snapshot.room;
    client.leave();
    setRoomInUrl(null);
    onExit(room?.status === 'lobby' ? `Je hebt de wachtkamer van ${labelOf(room)} verlaten.` : undefined);
  };
  /** Het spel voor iedereen stoppen (host): de kamer verdwijnt. */
  const end = () => {
    const room = snapshot.room;
    client.end();
    setRoomInUrl(null);
    onExit(
      room?.status === 'lobby'
        ? 'Je hebt de wachtkamer opgeheven.'
        : `Je hebt ${room?.settings.name ? `het spel ${room.settings.name}` : 'je spel'} gestopt.`,
    );
  };
  /** Uit het spel stappen (niet de host): een bot neemt je plek voorgoed over. */
  const quit = () => {
    const room = snapshot.room;
    client.quit();
    setRoomInUrl(null);
    onExit(quitMessage(room ? labelOf(room) : 'dit spel'));
  };
  /** Naar het startscherm (wachtkamer of spel): alleen de verbinding sluiten; de plek blijft en je kunt terugkomen. */
  const pause = () => {
    const room = snapshot.room;
    const othersOnline = room?.players.some((p) => p.id !== room.you && !p.bot && p.connected) ?? false;
    client.dispose();
    setRoomInUrl(null);
    if (!room) return onExit();
    onExit(room.status === 'lobby' ? lobbyHomeMessage(labelOf(room)) : homeMessage(labelOf(room), isAsyncGame(room.settings), othersOnline));
  };

  if (!snapshot.room) {
    return <Centered>{snapshot.status === 'open' ? 'Kamer openen…' : 'Verbinden met de server…'}</Centered>;
  }
  const onSwitch = (other: OtherRoom) => onResume({ kind: 'resume', code: other.code, token: other.token });
  if (snapshot.room.status === 'lobby' || !snapshot.view) {
    return (
      <Lobby
        snapshot={snapshot}
        room={snapshot.room}
        client={client}
        call={call}
        push={push}
        sms={sms}
        onLeave={leave}
        onPause={pause}
        onEnd={end}
        onSwitch={onSwitch}
      />
    );
  }
  return (
    <OnlineGame
      snapshot={snapshot}
      room={snapshot.room}
      client={client}
      call={call}
      push={push}
      sms={sms}
      onLeave={leave}
      onPause={pause}
      onEnd={end}
      onQuit={quit}
      onSwitch={onSwitch}
    />
  );
}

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
    'Ultra-bots spelen om te winnen: sterke openingen, steden, ridders en de langste route. Past een ruil ze niet, dan doen ze vaak een tegenbod. Wie bijna wint, helpen ze nooit.',
};

const PLAYER_COUNT_OPTIONS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

function Centered({ children }: { children: ReactNode }) {
  return (
    <Pregame small>
      <section className="panel start-panel">{children}</section>
    </Pregame>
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
  sms: SmsControls;
  onLeave: () => void;
  onPause?: () => void;
  onEnd?: () => void;
  onQuit?: () => void;
  /** Naar een andere kamer waar je in zit (de verbinding met deze sluit, je plek blijft). */
  onSwitch: (room: OtherRoom) => void;
}

/** Eén rij in de instellingen: label links, segmentknoppen eronder of ernaast. */
function SettingRow<T extends string | number | null>({
  label,
  badge,
  options,
  value,
  onChange,
}: {
  label: string;
  badge?: string;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = `setting-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className="setting-row">
      <span className="setting-label" id={id}>
        {label}
        {badge && <span className="mode-badge">{badge}</span>}
      </span>
      <div className="seg" role="group" aria-labelledby={id}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={o.value === value} disabled={o.disabled} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Lobby({ snapshot, room, client, call, push, sms, onLeave, onPause, onEnd, onSwitch }: ScreenProps) {
  const otherRooms = useOtherRooms(room.code);
  const [copied, setCopied] = useState(false);
  const [device, setDevice] = useState(false);
  const [more, setMore] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const link = inviteLink(room.code);
  const me = room.players.find((p) => p.id === room.you);
  const host = room.players.find((p) => p.isHost);
  const hostName = host?.name ?? 'de host';
  const isHost = Boolean(me?.isHost);
  // De andere mensen aan tafel (geen bots), in volgorde: de eerste wordt host als de host alleen zelf weggaat.
  const others = room.players.filter((p) => p.id !== room.you && !p.bot).map((p) => p.name);
  const canStart = isHost && room.players.length >= MIN_PLAYERS;
  const settings = room.settings;
  const target = settings.playerCount;
  const capacity = target ?? MAX_PLAYERS;
  const missing = target === null ? 0 : Math.max(0, target - room.players.length);
  const update = (change: Partial<RoomInfo['settings']>) => client.updateSettings(change);
  const othersInCall = room.players.some((p) => p.call && p.id !== room.you);

  // Vrije plekken: tot het gekozen aantal, of (zonder aantal) één extra plek zolang er ruimte is.
  const empty = Math.max(0, target !== null ? target - room.players.length : room.players.length < MAX_PLAYERS ? 1 : 0);

  const status =
    target === null
      ? isHost
        ? `Start het spel zodra iedereen er is (${MIN_PLAYERS} tot ${MAX_PLAYERS} spelers).`
        : `${hostName} start het spel zodra iedereen er is.`
      : missing > 0
        ? `Wachten op nog ${missing} ${missing === 1 ? 'speler' : 'spelers'} (bots tellen mee). ${isHost ? 'Start het spel zodra iedereen er is; eerder mag ook.' : `${hostName} start het spel zodra iedereen er is.`}`
        : isHost
          ? `Alle ${target} plekken zijn bezet: start het spel.`
          : `Alle ${target} plekken zijn bezet. ${hostName} start het spel.`;

  const timeOptions = turnTimeOptions(settings.turnSeconds);

  return (
    <div className="pregame">
      <StartBackdrop />
      <div className="lobby-col">
        <div className="lobby-head">
          {/* Net als in het spel: het logo brengt je naar het startscherm; je plek blijft bewaard. */}
          <button type="button" className="wordmark small wordmark-home" title="Naar startscherm" onClick={onPause}>
            Eiland
            <span className="visually-hidden"> — Naar startscherm</span>
          </button>
          <RoomTabs rooms={otherRooms} current={nameOf(room)} onSwitch={onSwitch} />
        </div>
        <ConnectionBanner snapshot={snapshot} client={client} />
        <section className="panel lobby-panel" aria-label={`Wachtkamer van ${labelOf(room)}`}>
          <div className="lobby-top">
            {/* De naam voorop; de code staat klein eronder (meedoen gaat via de gedeelde link). */}
            <div className="lobby-title">
              <h1>{nameOf(room)}</h1>
              <p className="lobby-code-note">
                Code <span className="code">{room.code}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(link).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                });
              }}
            >
              {copied ? 'Link gekopieerd' : 'Kopieer link'}
            </button>
            <a
              className="button whatsapp"
              href={whatsappLink(`${inviteTitle(host?.name ?? me?.name ?? 'Iemand')}! ${link}`)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Uitnodigen via WhatsApp
            </a>
          </div>

          <div className="lobby-cols">
            <div className="lobby-seats">
              <h2 className="lobby-h">
                Aan tafel ({room.players.length}/{capacity})
              </h2>
              <ul className="seat-grid">
                {room.players.map((p) => (
                  <li key={p.id} className={`lobby-seat${p.connected ? '' : ' away'}`}>
                    <Avatar name={p.name}>{p.bot ? '🤖' : undefined}</Avatar>
                    <span className="lobby-seat-text">
                      <strong>{p.name}</strong>
                      <span className="muted">
                        {[p.id === room.you && 'jij', p.isHost && 'host', p.bot && 'bot', !p.connected && 'offline'].filter(Boolean).join(' · ') ||
                          'speler'}
                      </span>
                    </span>
                    {isHost && p.id !== room.you && (
                      <button
                        type="button"
                        className="seat-remove"
                        aria-label={`${p.name} verwijderen`}
                        title="Verwijderen"
                        onClick={() => client.removePlayer(p.id)}
                      >
                        ×
                      </button>
                    )}
                  </li>
                ))}
                {Array.from({ length: empty }, (_, i) => (
                  <li key={`leeg-${i}`} className="lobby-seat empty">
                    <span>Vrije plek</span>
                    {isHost && (
                      <button type="button" onClick={() => client.addBot()}>
                        + Bot
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="muted small">Bij de start worden de beurtvolgorde en de kleuren geloot.</p>
              {room.players.length >= 5 && (
                <p className="notice small">
                  Met {room.players.length} spelers: een groter eiland, meer kaarten en na elke beurt een <strong>bouwronde</strong>.
                  {settings.discardLimit === 7 && ' Tip: zet "Afleggen bij een 7" op 10 kaarten.'}
                </p>
              )}
            </div>

            <div className="lobby-settings">
              <h2 className="lobby-h">Instellingen</h2>
              {isHost ? (
                <>
                  <RoomNameField name={settings.name} host={hostName} onSave={(name) => update({ name })} />
                  <SettingRow
                    label="Spelers"
                    options={[
                      ...PLAYER_COUNT_OPTIONS.map((n) => ({ value: n as number | null, label: String(n), disabled: n < room.players.length })),
                      { value: null, label: 'Open' },
                    ]}
                    value={target}
                    onChange={(playerCount) => update({ playerCount })}
                  />
                  <SettingRow
                    label="Tijd per beurt"
                    badge={timeMode(settings.turnSeconds)}
                    options={timeOptions}
                    value={settings.turnSeconds}
                    onChange={(turnSeconds) => update({ turnSeconds })}
                  />
                  <p className="muted small setting-note">{timeNote(settings.turnSeconds)}</p>
                  <SettingRow
                    label="Punten om te winnen"
                    options={VICTORY_POINT_OPTIONS.map((n) => ({ value: n, label: String(n) }))}
                    value={settings.victoryPoints}
                    onChange={(victoryPoints) => update({ victoryPoints })}
                  />
                  <button type="button" className="more-toggle" aria-expanded={more} onClick={() => setMore(!more)}>
                    {more ? 'Minder instellingen' : settings.training ? 'Meer instellingen · training staat aan' : 'Meer instellingen'}
                  </button>
                  {more && (
                    <div className="more-settings">
                      <div className="setting-row">
                        <span className="setting-label">Tijd per beurt, precies</span>
                        <TurnTimePicker value={settings.turnSeconds} editable onChange={(turnSeconds) => update({ turnSeconds })} />
                      </div>
                      <SettingRow
                        label="Chat"
                        options={[
                          { value: 'netjes', label: 'Netjes' },
                          { value: 'vrij', label: 'Zonder filter (18+)' },
                        ]}
                        value={settings.chatFilter ? 'netjes' : 'vrij'}
                        onChange={(v) => update({ chatFilter: v === 'netjes' })}
                      />
                      <SettingRow
                        label="Afleggen bij een 7 vanaf"
                        options={DISCARD_LIMIT_OPTIONS.map((n) => ({ value: n, label: `${n + 1} kaarten` }))}
                        value={settings.discardLimit}
                        onChange={(discardLimit) => update({ discardLimit })}
                      />
                      <SettingRow
                        label="Niveau van de bots"
                        options={BOT_LEVEL_OPTIONS.map((l) => ({ value: l, label: BOT_LEVEL_LABEL[l] }))}
                        value={settings.botLevel}
                        onChange={(botLevel) => update({ botLevel })}
                      />
                      <p className="muted small setting-note">{BOT_LEVEL_HELP[settings.botLevel]}</p>
                      <SettingRow
                        label="Tempo van de bots"
                        options={BOT_SPEED_OPTIONS.map((sp) => ({ value: sp, label: BOT_SPEED_LABEL[sp] }))}
                        value={settings.botSpeed}
                        onChange={(botSpeed) => update({ botSpeed })}
                      />
                      <SettingRow
                        label="Training"
                        options={[
                          { value: 'uit', label: 'Uit' },
                          { value: 'aan', label: 'Aan' },
                        ]}
                        value={settings.training ? 'aan' : 'uit'}
                        onChange={(v) => update({ training: v === 'aan' })}
                      />
                      <p className="muted small setting-note">{TRAINING_NOTE}</p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <ul className="pills" aria-label="Instellingen">
                    {settingPills(settings).map((pill) => (
                      <li key={pill} className="pill">
                        {pill}
                      </li>
                    ))}
                    {room.players.some((p) => p.bot) && <li className="pill">Bots: {BOT_LEVEL_LABEL[settings.botLevel].toLowerCase()}</li>}
                  </ul>
                  <p className="muted small">{hostName} heeft het spel zo ingesteld. {timeNote(settings.turnSeconds)}</p>
                </>
              )}
              {isAsyncGame(settings) && <NotifyPanel push={push} sms={sms} isPlayer={room.you !== null} />}
            </div>
          </div>

          <div className="lobby-foot">
            <p role="status">{status}</p>
            {/* De host annuleert de wachtkamer (zijn er al anderen, dan eerst vragen); wie meedoet, kan weg. */}
            <button
              type="button"
              className="lobby-cancel"
              onClick={() => (isHost ? (others.length > 0 ? setCancelling(true) : onEnd?.()) : onLeave())}
            >
              {isHost ? 'Annuleren' : 'Kamer verlaten'}
            </button>
            {isHost && (
              <button type="button" className="primary lobby-start" disabled={!canStart} onClick={() => client.start()}>
                Start het spel
              </button>
            )}
          </div>
        </section>

        <nav className="wood-links" aria-label="Meer">
          {!call.state.joined && (
            <button type="button" disabled={call.state.busy} onClick={call.join}>
              {call.state.busy ? 'Toestemming vragen…' : othersInCall ? 'Meedoen met het gesprek' : 'Start spraakgesprek'}
            </button>
          )}
          <GuideButton
            topic={isAsyncGame(settings) ? 'async' : 'online'}
            context={{
              turnSeconds: settings.turnSeconds,
              victoryPoints: settings.victoryPoints,
              discardLimit: settings.discardLimit,
            }}
          >
            Uitleg
          </GuideButton>
          {snapshot.token && me && (
            <button type="button" onClick={() => setDevice(true)}>
              Verder op je telefoon
            </button>
          )}
        </nav>
        {cancelling && (
          <LobbyCancelDialog
            others={others}
            successor={others[0] ?? ''}
            onEnd={() => onEnd?.()}
            onLeave={onLeave}
            onClose={() => setCancelling(false)}
          />
        )}
        {device && snapshot.token && me && (
          <OtherDeviceDialog code={room.code} token={snapshot.token} name={me.name} onClose={() => setDevice(false)} />
        )}

        <section className="panel lobby-extra" aria-label="Chat">
          {call.state.joined && <CallPanel call={call} room={room} colors={false} />}
          <Chat messages={snapshot.chat} onSend={(t) => client.sendChat(t)} adult={!settings.chatFilter} bots={chatBots(snapshot, room)} />
        </section>
      </div>
    </div>
  );
}

/** De bots in deze kamer die meepraten in de chat (leeg als de server niet aan Claude gekoppeld is). */
function chatBots(snapshot: OnlineSnapshot, room: { players: { name: string; bot: boolean }[] }): string[] {
  return snapshot.botChat ? room.players.filter((p) => p.bot).map((p) => p.name) : [];
}

function OnlineGame({ snapshot, room, client, call, push, sms, onLeave, onPause, onEnd, onQuit, onSwitch }: ScreenProps) {
  // Je andere kamers: altijd als knoppen in de kopbalk, om snel te wisselen. Op de telefoon staan ze ook in het
  // Menu, met hoe het ervoor staat (daarvoor is de kopbalk te smal).
  const otherRooms = useOtherRooms(room.code);
  const phoneBar = useMediaQuery('(max-width: 680px)');
  const view = snapshot.view!;
  const me: PlayerId | null = room.you;
  const [ending, setEnding] = useState(false);
  const [quitting, setQuitting] = useState(false);
  const [device, setDevice] = useState(false);
  const [bannerOpen, setBannerOpen] = useState(false);
  const myName = room.players.find((p) => p.id === me)?.name ?? '';
  const isHost = room.players.find((p) => p.id === me)?.isHost ?? false;
  /** Andere mensen in het spel (bots niet meegeteld). */
  const others = room.players.filter((p) => p.id !== me && !p.bot).map((p) => p.name);
  const canMove = snapshot.token !== null && me !== null;
  const { muted: mutedNames, toggle: toggleMutedName } = useMuted(room.code);
  // Spandoeken van wie je gedempt hebt, vliegen bij jou niet.
  const sky = useMemo(() => skyMessages(room.banners, Date.now()).filter((m) => !mutedNames.has(m.from)), [room.banners, mutedNames]);
  const openBanner = me !== null ? () => setBannerOpen(true) : undefined;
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
  // Telt dit potje voor de ranglijst? Niet bij training, en pas met minstens twee mensen aan tafel.
  const ranked = !room.settings.training && room.players.filter((p) => !p.bot).length >= 2;
  const myBotTurns = room.players.find((p) => p.id === me)?.botTurns ?? 0;
  const selfBot = room.players.find((p) => p.id === me)?.selfBot === true;
  // De anderen rondom het bord, of (uit) alles in de zijbalk zodat het bord groter wordt.
  const [around, setAround] = useState(loadSeatsAround);
  const setSeatsAround = (next: boolean) => {
    setAround(next);
    saveSeatsAround(next);
  };

  const responders = useMemo<Responder[]>(() => {
    const offer = view.tradeOffer;
    if (me === null || !offer || offer.responses[me] !== 'pending') return [];
    const canAccept = snapshot.legal.some((a) => a.type === 'respondTrade' && a.accept);
    return [{ player: me, canAccept, ...(view.me ? { missing: missingCards(view.me.hand, offer.receive) } : {}) }];
  }, [view.tradeOffer, view.me, me, snapshot.legal]);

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
          text: `${names[offline]}, je bent aan de beurt in Eiland (${labelOf(room)})! ${turnLink(room.code, offline)}`,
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
        advice={snapshot.advice}
        names={names}
        events={snapshot.events}
        intro={startIntro(names)}
        dispatch={dispatch}
        review={view.phase === 'gameOver' && room.you !== null ? { state: snapshot.review, request: () => client.requestReview() } : undefined}
        responders={responders}
        online
        connected={connected}
        bots={bots}
        botLevel={room.settings.botLevel}
        autopilot={autopilot}
        timer={snapshot.timer}
        turnSeconds={room.settings.turnSeconds}
        subtitle={<RoomTitle code={room.code} name={room.settings.name} host={hostOf(room)} />}
        barExtra={<RoomTabs rooms={otherRooms} current={nameOf(room)} onSwitch={onSwitch} />}
        menuExtra={
          <>
            {me !== null && view.phase !== 'gameOver' && (
              <BotModePicker
                mode={botModeOf(onAutopilot, room.tradeBot === true)}
                onChange={(mode) => client.botMode(mode)}
                ranked={ranked}
                botTurns={myBotTurns}
              />
            )}
            {phoneBar && otherRooms.length > 0 && <MenuRooms rooms={otherRooms} current={nameOf(room)} onSwitch={onSwitch} />}
          </>
        }
        info={
          <>
            {view.turn === 0 ? 'Opbouwronde' : `Beurt ${view.turn}`}
            {async &&
              (room.settings.turnSeconds === null
                ? ' · op je gemak (geen tijdslimiet)'
                : ` · op je gemak (${formatTurnTime(room.settings.turnSeconds)} per beurt)`)}
            {room.spectators > 0 && ` · ${room.spectators} kijker${room.spectators === 1 ? '' : 's'}`}
          </>
        }
        playersExtra={
          canMove && (
            <button type="button" className="device-open" onClick={() => setDevice(true)}>
              📱 Verder op je telefoon
            </button>
          )
        }
        onAroundChange={setSeatsAround}
        call={call.state.joined ? { mic: call.state.mic, cam: call.state.cam, toggleMic: call.toggleMic, toggleCam: call.toggleCam } : null}
        chatCount={snapshot.chat.length}
        skyMessages={sky}
        onBanner={openBanner}
        leave={{
          label: 'Naar startscherm',
          // Spelers houden hun plek (terug via Verder spelen); toeschouwers en na afloop: gewoon weg.
          onClick: () => (view.phase === 'gameOver' || me === null ? onLeave() : onPause?.()),
        }}
        end={
          me === null || view.phase === 'gameOver'
            ? undefined
            : isHost
              ? { label: others.length > 0 ? 'Spel stoppen voor iedereen' : 'Spel stoppen', onClick: () => setEnding(true) }
              : { label: 'Uit dit spel stappen', onClick: () => setQuitting(true) }
        }
        banner={
          <>
            <ConnectionBanner snapshot={snapshot} client={client} />
            {onAutopilot && (
              <div className="warning" role="status">
                <p>{selfBotMessage(selfBot)}</p>
                {ranked && <p className="small">{botTurnsNote(myBotTurns)}</p>}
                <button type="button" className="primary" onClick={() => client.back()}>
                  Zelf verder spelen
                </button>
              </div>
            )}
          </>
        }
        sideExtra={
          <>
            <CallPanel call={call} room={room} muted={mutedNames} showVideos={!around} />
            {async && <NotifyPanel push={push} sms={sms} isPlayer={me !== null} whatsapp={nudge} />}
          </>
        }
        chat={
          <Chat
            messages={snapshot.chat}
            onSend={(t) => client.sendChat(t)}
            muted={mutedNames}
            adult={!room.settings.chatFilter}
            bots={chatBots(snapshot, room)}
          />
        }
        social={social}
        table={table}
        gameOverActions={<Rematch room={room} client={client} onLeave={onLeave} />}
      />
      {ending && <EndGameDialog others={others} onEnd={() => onEnd?.()} onClose={() => setEnding(false)} />}
      {quitting && (
        <QuitGameDialog label={labelOf(room)} onQuit={() => onQuit?.()} onClose={() => setQuitting(false)} />
      )}
      {bannerOpen && me !== null && (
        <BannerDialog
          banners={room.banners ?? []}
          me={me}
          myName={myName}
          onSend={(text, hours) => client.sendBanner(text, hours)}
          onRemove={() => client.removeBanner()}
          onClose={() => setBannerOpen(false)}
        />
      )}
      {device && canMove && <OtherDeviceDialog code={room.code} token={snapshot.token!} name={myName} onClose={() => setDevice(false)} />}
    </>
  );
}


/** "Anna", "Anna en Bram", "Anna, Bram en Cem". */
const andList = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} en ${names.at(-1)}` : (names[0] ?? ''));

/**
 * Na afloop: "nog een potje". Wie wil, gaat naar de wachtkamer van het volgende potje (de eerste maakt hem,
 * de rest schuift aan). Het afgelopen spel blijft staan met de uitslag en het gesprek, dus iedereen kiest
 * zelf, ook wie er nu niet is. Toeschouwers zien alleen hoe het ervoor staat.
 */
export function Rematch({ room, client, onLeave }: { room: RoomInfo; client: OnlineClient; onLeave: () => void }) {
  const me = room.players.find((p) => p.id === room.you);
  const next = room.next;
  const joined = Boolean(me?.rematch);
  const others = next ? next.players.filter((name) => name !== me?.name) : [];
  const status = !next
    ? me
      ? 'Zin in nog een potje? Dan ga je naar een nieuwe wachtkamer met dezelfde instellingen. De anderen zien dat hier en kiezen zelf of ze meedoen.'
      : null
    : joined
      ? `Jij zit in het volgende potje${others.length > 0 ? `, met ${andList(others)}` : ''}.`
      : next.open
        ? `${next.host} wil nog een potje. In de wachtkamer: ${andList(next.players)}.`
        : `Het volgende potje (${andList(next.players)}) is al begonnen of zit vol.`;
  const label = joined ? 'Naar het volgende potje' : next?.open ? `Doe mee met ${next.host}` : next ? 'Zelf een nieuw potje beginnen' : 'Nog een potje';
  return (
    <div className="rematch">
      {status && (
        <p className="small" aria-live="polite">
          {status}
        </p>
      )}
      <div className="button-row">
        {me && (
          <button type="button" className="primary big" onClick={() => client.rematch()}>
            {label}
          </button>
        )}
        <button type="button" className="big" onClick={onLeave}>
          Naar het beginscherm
        </button>
      </div>
      {me && isAsyncGame(room.settings) && (
        <p className="muted small">De uitslag blijft hier staan, ook onder Verder spelen op het beginscherm, tot er drie weken niemand meer in dit spel is geweest.</p>
      )}
    </div>
  );
}

/**
 * Eerste regel van het logboek: de beurtvolgorde, die de server bij de start loot. Zo ziet iedereen wie
 * begint (en dat het geloot is); in de opbouwronde gaat het daarna terug, de laatste zet er twee achter elkaar.
 */
export function startIntro(names: string[]): string {
  return `Spel gestart. Volgorde (geloot): ${names.join(', ')}. ${names[0] ?? 'De eerste'} begint.`;
}
