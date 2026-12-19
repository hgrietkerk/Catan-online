import {
  graphForBoard,
  RESOURCES,
  TERRAIN_RESOURCE,
  type Action,
  type Advice,
  type BotLevel,
  type GameEvent,
  type PlayerId,
  type PlayerView,
  type Resource,
} from '@catan-online/engine';
import { isAsyncGame } from '@catan-online/protocol';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { computeAwards } from '../game/awards';
import { CardArrivals, incomingFor, withIncoming } from '../game/arrivals';
import { FilmDirector } from '../game/buildFilm';
import { loadBuildFilm, saveBuildFilm } from '../game/filmSetting';
import { describeEvent, PLAYER_COLORS, PLAYER_INK, RESOURCE_LABEL } from '../game/labels';
import { buildRecaps, recapsSince } from '../game/recap';
import type { ReviewSource } from '../game/review';
import { computeStats } from '../game/stats';
import { turnStatus, type TurnStatus } from '../game/turnStatus';
import { useGameFeedback } from '../game/useGameFeedback';
import type { LogEntry } from '../game/useHotseatGame';
import { useMoments } from '../game/useMoments';
import type { LocalTimer } from '../online/client';
import { ActionSheet, type BuildMode, type DevPick, type Responder } from './ActionPanel';
import { AdvicePanel, adviceTip, loadAdviceHidden, saveAdviceHidden } from './AdvicePanel';
import { Avatar } from './Avatar';
import { Board, type Highlights, type RollFlash } from './Board';
import { BuildFilm } from './BuildFilm';
import { DiceStats } from './DiceStats';
import { DiceTray, lastRoll } from './DiceTray';
import { FxLayer } from './FxLayer';
import { GameMenu } from './GameMenu';
import { SeaLife } from './SeaLife';
import type { SkyMessage } from '../game/seaLife';
import { GuideButton } from './Guide';
import { describeRules } from './HouseRules';
import { InfoTabs } from './InfoTabs';
import { BankInfo, Log, PlayerList } from './Panels';
import { PlayerDock, type DockCall } from './PlayerDock';
import { MomentBanner, SocialLayer, type SocialProps } from './SocialLayer';
import { StatsPanel } from './StatsPanel';
import { Seat, SeatPill, seatOrder, seatPositions, type SeatMedia, type SeatPosition } from './TableSeats';
import { TableChat } from './TableChat';
import { TradeDialog } from './TradeDialog';
import { ClockNotes, TurnClock } from './TurnClock';
import { RecapTicker, TurnRecapPanel } from './TurnRecap';
import { ReviewDialog } from './ReviewDialog';
import { WinnerDialog } from './WinnerDialog';
import { useMediaQuery } from '../game/useMediaQuery';
import { canTilt, loadTilt, saveTilt } from '../game/boardTilt';
import { useMood } from '../game/dayPart';

export interface GameTableProps {
  view: PlayerView;
  /** De speler achter dit scherm; `null` = toeschouwer. */
  me: PlayerId | null;
  legal: Action[];
  names: string[];
  /** Alle (voor deze kijker gefilterde) events: bron voor logboek, statistieken en dobbelstenen. */
  events: GameEvent[];
  /** Eerste regel van het logboek. */
  intro: string;
  /** Wijzigt wanneer de speler achter dit scherm iets moet doen (voor het beurtsignaal). Standaard: legale acties. */
  attentionKey?: string | null;
  dispatch: (player: PlayerId, action: Action) => boolean;
  responders: Responder[];
  online?: boolean;
  connected?: boolean[];
  bots?: boolean[];
  /** Niveau van de bots in deze kamer (voor de uitleg als een bot niet wil ruilen). */
  botLevel?: BotLevel;
  autopilot?: boolean[];
  /** Trainingsmodus: wat de ultra-bot nu zou doen (paneel onder de beurtbalk en een ring op het bord). */
  advice?: Advice | null;
  /** Online: aftelklok (lokale tijd) en de totale beurttijd in seconden. */
  timer?: LocalTimer | null;
  turnSeconds?: number | null;
  /** Vervangt het dock (bijv. "geef het apparaat door"). */
  cover?: ReactNode;
  /** Meldingen onder de beurtbalk (fouten, verbindingsstatus). */
  banner?: ReactNode;
  /** In de pil naast de titel, bijv. hoe het spel heet ("Familie" of "Spel van Hans"). */
  subtitle: ReactNode;
  /** Extra regel bovenaan het tabblad Spelers (bijv. "op je gemak", kijkers). */
  info?: ReactNode;
  /** Onderaan het tabblad Spelers (bijv. "Verder op je telefoon"). */
  playersExtra?: ReactNode;
  /**
   * De knop onderaan het menu: "Naar startscherm" (online) of "Nieuw spel" (aan één scherm). Tikken op het
   * logo Eiland doet hetzelfde.
   */
  leave: { label: string; onClick: () => void };
  /** Online, klein onder die knop: de host stopt het spel voor iedereen, een andere speler stapt uit. */
  end?: { label: string; onClick: () => void };
  /** Extra in het menu, boven die knop (bijv. "Handen afschermen"). */
  menuExtra?: ReactNode;
  /** Naast de naam van het spel in de kopbalk, bijv. knoppen naar je andere kamers. */
  barExtra?: ReactNode;
  /** Tabblad Gesprek in de zijlade (online: spraak en video, seintjes). */
  sideExtra?: ReactNode;
  /** De chat aan tafel (online): altijd in beeld, linksboven naast het bord of op de telefoon eronder. */
  chat?: ReactNode;
  /** Aantal chatberichten, voor het bolletje met nieuwe berichten als de chat is ingeklapt. */
  chatCount?: number;
  /** Online: reacties, tekstballonnen, porren en dempen. */
  social?: SocialProps;
  /**
   * Online: de anderen rondom het bord (met camera als die aan staat) en je eigen camerabeeld.
   * Met `around: false` staan ze als pillen naast de beurtbalk en krijgt het bord alle ruimte.
   */
  table?: { around?: boolean; media: (SeatMedia | null)[]; self: SeatMedia | null; selfStream: MediaStream | null };
  /** Wisselknop in de kopbalk: toont waar je heen kunt ("Groot bord" of "Rond het bord"). */
  onAroundChange?: (around: boolean) => void;
  /** Microfoon en camera in het dock, als je in het gesprek zit. */
  call?: DockCall | null;
  gameOverActions: ReactNode;
  /** Na afloop: de terugblik van de ultra-bot (pech of eigen keuzes?). Zonder: geen knop. */
  review?: ReviewSource;
  /** Berichten van spelers op het spandoek (online): het vliegtuigje sleept ze geregeld over het eiland. */
  skyMessages?: SkyMessage[];
  /** Het venster "Spandoek" openen (alleen spelers, online): de knop ✈️ in de kopbalk. */
  onBanner?: () => void;
}

const EMPTY: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
const MODE_LABEL = { road: 'weg', settlement: 'dorp', city: 'stad' } as const;

type DrawerTab = 'players' | 'chat' | 'log';
const TAB_ICON: Record<DrawerTab, string> = { players: '👥', chat: '🎙️', log: '📜' };
const DRAWER_KEY = 'eiland.drawer';
const CHAT_HIDDEN_KEY = 'eiland.chatHidden';

function loadChatHidden(): boolean {
  try {
    return localStorage.getItem(CHAT_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function saveChatHidden(hidden: boolean) {
  try {
    localStorage.setItem(CHAT_HIDDEN_KEY, hidden ? '1' : '0');
  } catch {
    // alleen een gemak
  }
}

function loadDrawer(): { open: boolean; tab: DrawerTab } {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAWER_KEY) ?? 'null') as { open?: unknown; tab?: unknown } | null;
    const tab = raw?.tab === 'chat' || raw?.tab === 'log' ? raw.tab : 'players';
    return { open: raw?.open === true, tab };
  } catch {
    return { open: false, tab: 'players' };
  }
}

function saveDrawer(value: { open: boolean; tab: DrawerTab }) {
  try {
    localStorage.setItem(DRAWER_KEY, JSON.stringify(value));
  } catch {
    // alleen een gemak
  }
}

/** "+1 graan, +2 erts" */
function gainText(gains: Partial<Record<Resource, number>>): string | null {
  const parts = RESOURCES.filter((r) => (gains[r] ?? 0) > 0).map((r) => `+${gains[r]} ${RESOURCE_LABEL[r]}`);
  return parts.length > 0 ? parts.join(', ') : null;
}

export function GameTable(props: GameTableProps) {
  const { view, me, legal, names, dispatch, cover } = props;
  const [mode, setMode] = useState<BuildMode>(null);
  const [devPick, setDevPick] = useState<DevPick>(null);
  const [tradeOpen, setTradeOpen] = useState(false);
  const botRefusal = useMemo(
    () => (props.bots && props.botLevel ? { bots: props.bots, level: props.botLevel } : undefined),
    [props.bots, props.botLevel],
  );
  const [showWinner, setShowWinner] = useState(true);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [drawer, setDrawerState] = useState(loadDrawer);
  // Het bord gekanteld (3D) of plat, per apparaat bewaard. Standaard gekanteld (als de browser het kan).
  const [tilt, setTiltState] = useState(loadTilt);
  const setTilt = (next: boolean) => {
    setTiltState(next);
    saveTilt(next);
  };
  const tiltable = canTilt();
  // Dagdeel: het eiland volgt de klok (dag, schemer, nacht), of een vaste keuze uit het menu.
  const mood = useMood();
  // Smal scherm: de kopbalk past dan niet meer op één regel met nog een knop; daar staat de keuze in het menu.
  const phoneBar = useMediaQuery('(max-width: 680px)');
  // Bouwfilmpjes: één regisseur voor het filmpje, de effecten en de geluiden. Aan of uit per apparaat.
  const [director] = useState(() => new FilmDirector());
  const [filmOn, setFilmOnState] = useState(loadBuildFilm);
  const setFilmOn = (next: boolean) => {
    setFilmOnState(next);
    saveBuildFilm(next);
    if (!next) director.skip();
  };
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  director.enabled = filmOn;
  director.paused = !!cover;
  director.still = reducedMotion;
  const film = useSyncExternalStore(director.subscribe, director.current, director.current);
  const filmHidden = film && !film.revealed ? film.shot.vertex : null;
  // Oogstkaarten die nog onderweg zijn: in je hand en bij de stoelen telt een kaart pas mee als hij geland is.
  const [arrivals] = useState(() => new CardArrivals());
  const incoming = useSyncExternalStore(arrivals.subscribe, arrivals.current, arrivals.current);
  const shown = useMemo(() => withIncoming(view, incoming), [view, incoming]);
  const arriving = useMemo(() => (me === null ? {} : incomingFor(incoming, me)), [incoming, me]);
  const setDrawer = (next: { open: boolean; tab: DrawerTab }) => {
    setDrawerState(next);
    saveDrawer(next);
  };

  const highlights = useMemo<Highlights>(() => {
    if (cover) return EMPTY;
    const h: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
    const vertexAction =
      view.phase === 'setupSettlement' || mode === 'settlement' ? 'placeSettlement' : mode === 'city' ? 'buildCity' : null;
    const edgeAction = view.phase === 'setupRoad' || view.phase === 'roadBuilding' || mode === 'road' ? 'placeRoad' : null;
    for (const a of legal) {
      if ((a.type === 'placeSettlement' || a.type === 'buildCity') && a.type === vertexAction) h.vertices.add(a.vertex);
      if (a.type === 'placeRoad' && a.type === edgeAction) h.edges.add(a.edge);
      if (a.type === 'moveRobber') h.hexes.add(a.hex);
    }
    return h;
  }, [legal, mode, view.phase, cover]);

  const stats = useMemo(() => computeStats(props.events, view.players.length), [props.events, view.players.length]);
  // Wat de stenen tonen: deze worp, of als de volgende nog moet gooien de vorige uitkomst.
  const shownDice = useMemo(() => view.dice ?? lastRoll(props.events), [view.dice, props.events]);
  const log = useMemo<LogEntry[]>(() => {
    const entries: LogEntry[] = [{ id: 0, turn: 0, text: props.intro }];
    props.events.forEach((e, i) => {
      const text = describeEvent(e, names);
      if (text) entries.push({ id: i + 1, turn: 0, text });
    });
    return entries.slice(-300);
  }, [props.events, props.intro, names]);

  // Na een nieuwe worp: tegels lichten op en je oogst staat even in het dock (de kaarten vliegen in de effectenlaag).
  const firstRolls = useRef(stats.rolls.length);
  /** Het bordgebied: de effectenlaag zoekt daarin het bord (plekken en schudden). */
  const stageRef = useRef<HTMLDivElement>(null);
  const flash = useMemo<RollFlash | undefined>(() => {
    const last = stats.rolls.at(-1);
    if (last === undefined || last === 7 || stats.rolls.length === firstRolls.current) return undefined;
    const hexes = view.board.hexes.flatMap((tile, h) => (tile.number === last && h !== view.robber ? [h] : []));
    return { id: stats.rolls.length, hexes };
    // Alleen opnieuw bij een nieuwe worp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats.rolls.length]);

  const [gain, setGain] = useState<string | null>(null);
  useEffect(() => {
    if (!flash || me === null) return;
    const produced = [...props.events].reverse().find((e) => e.type === 'resourcesProduced' || e.type === 'diceRolled');
    const text = produced?.type === 'resourcesProduced' ? gainText(produced.gains[me] ?? {}) : null;
    setGain(text);
    if (!text) return;
    const t = setTimeout(() => setGain(null), 6000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flash?.id]);

  const mustDiscard = me !== null && (view.pendingDiscards[me] ?? 0) > 0;
  const myMove = view.phase !== 'gameOver' && (legal.length > 0 || mustDiscard);
  const attention = props.attentionKey !== undefined ? props.attentionKey : myMove ? 'mine' : null;
  const { soundOn, toggleSound } = useGameFeedback(props.events, me, attention, view, director);
  const moment = useMoments(props.events, view, names);

  // Wat de anderen deden sinds jouw vorige beurt: overzicht, live-regel en oplichtende stukken.
  const recaps = useMemo(() => recapsSince(buildRecaps(props.events, names, me, view.board), me), [props.events, names, me, view.board]);
  const ongoingOther = recaps.at(-1)?.ongoing && recaps.at(-1)!.player !== me ? recaps.at(-1)! : null;
  const recent = useMemo(
    () => ({ vertices: new Set(recaps.flatMap((r) => r.vertices)), edges: new Set(recaps.flatMap((r) => r.edges)) }),
    [recaps],
  );
  const awards = useMemo(() => (view.phase === 'gameOver' ? computeAwards(stats) : []), [view.phase, stats]);
  const { social } = props;

  // Rond het bord (online, als speler): de anderen in beurtvolgorde, de volgende links van je.
  const around = Boolean(props.table && props.table.around !== false && me !== null);
  const seats = useMemo(() => {
    if (!around || me === null) return [];
    const positions = seatPositions(view.players.length);
    return seatOrder(view.players.length, me).map((player, i) => ({ player, pos: positions[i]! }));
  }, [around, me, view.players.length]);
  // Anders: de anderen als pillen naast de beurtbalk.
  const pills = around ? [] : view.players.map((p) => p.id).filter((p) => p !== me);

  const playing = !cover && me !== null && view.phase !== 'gameOver';
  const dispatchAndReset = useCallback(
    (p: PlayerId, a: Action) => {
      const ok = dispatch(p, a);
      if (ok) setMode(null);
      return ok;
    },
    [dispatch],
  );
  const act = (action: Action) => {
    if (me !== null) dispatchAndReset(me, action);
  };

  // Trainingsmodus: advies van de ultra-bot, in te klappen (onthouden op dit apparaat).
  const advice = playing ? (props.advice ?? null) : null;
  const [adviceHidden, setAdviceHidden] = useState(loadAdviceHidden);
  const toggleAdvice = () => {
    setAdviceHidden(!adviceHidden);
    saveAdviceHidden(!adviceHidden);
  };
  const tip = useMemo(() => (adviceHidden ? null : adviceTip(advice)), [advice, adviceHidden]);

  // Aan één scherm is "jij" wie het apparaat vasthoudt; na afloop noemen we de winnaar bij naam.
  const status: TurnStatus = turnStatus(view, view.phase === 'gameOver' && !props.online ? null : me, playing ? legal : [], mode, names);
  const canRoll = playing && legal.some((a) => a.type === 'rollDice');
  const myTurnMain = playing && view.currentPlayer === me && view.phase === 'main';

  // Bouwmodus: wegklikken met Escape, en vanzelf uit als er niets meer te bouwen valt.
  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);
  useEffect(() => {
    if (mode && highlights.vertices.size === 0 && highlights.edges.size === 0) setMode(null);
  }, [mode, highlights]);
  // Ruilvenster en kaartkeuze horen bij je eigen beurt.
  useEffect(() => {
    if (!myTurnMain) {
      setTradeOpen(false);
      setDevPick(null);
    }
  }, [myTurnMain]);

  // Beurtwissel: de beurtbalk bovenaan licht even op (niet bij het openen van het scherm). Niet meer op het bord:
  // daar zat de grote melding in de weg. Elke wissel telt op, zodat de animatie opnieuw begint.
  const turnKey = `${view.turn}:${view.currentPlayer}`;
  const firstTurnKey = useRef(turnKey);
  const [turnFlash, setTurnFlash] = useState(0);
  useEffect(() => {
    if (view.phase !== 'gameOver' && turnKey !== firstTurnKey.current) setTurnFlash((n) => n + 1);
    // Alleen bij een nieuwe beurt of een andere speler aan zet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  // Chat aan tafel: altijd in beeld, tenzij ingeklapt; dan een bolletje met het aantal nieuwe berichten.
  // Groot scherm: zwevend boven de tafel, te verslepen en te schalen. Smal scherm (tablet, telefoon): onder het bord.
  const stacked = useMediaQuery('(max-width: 1023px)');
  const [chatHidden, setChatHidden] = useState(loadChatHidden);
  const toggleChat = () => {
    setChatHidden(!chatHidden);
    saveChatHidden(!chatHidden);
  };
  const chatCount = props.chatCount ?? 0;
  const [chatSeen, setChatSeen] = useState(chatCount);
  const chatVisible = Boolean(props.chat) && !chatHidden;
  useEffect(() => {
    if (chatVisible) setChatSeen(chatCount);
  }, [chatVisible, chatCount]);
  const unread = props.chat ? Math.max(0, chatCount - chatSeen) : 0;
  // Na afloop vanuit de uitslag naar de chat (feliciteren): uitklappen en meteen in het tekstvak.
  const [chatFocus, setChatFocus] = useState(0);
  useEffect(() => {
    if (chatFocus > 0) document.querySelector<HTMLInputElement>('.table-chat input[aria-label="Chatbericht"]')?.focus();
  }, [chatFocus]);
  const openChat = () => {
    if (chatHidden) {
      setChatHidden(false);
      saveChatHidden(false);
    }
    setChatFocus((n) => n + 1);
  };
  const tableChat = props.chat ? (
    <TableChat hidden={chatHidden} onToggle={toggleChat} unread={unread} floating={!stacked}>
      {props.chat}
    </TableChat>
  ) : null;
  // Advies: op een groot scherm zwevend boven de tafel (zoals de chat), anders onder de beurtbalk.
  const advicePanel = advice && (
    <AdvicePanel
      advice={advice}
      hidden={adviceHidden}
      onToggle={toggleAdvice}
      onDo={advice.action ? () => act(advice.action!) : null}
      floating={!stacked}
    />
  );
  // Keuzes (afleggen, stelen, een kaart afmaken, ruilaanbod): groot scherm zwevend rechts naast het bord, anders onder het bord.
  const actionSheet = playing && (
    <ActionSheet
      view={view}
      me={me}
      names={names}
      legal={legal}
      dispatch={dispatchAndReset}
      responders={props.responders}
      devPick={devPick}
      setDevPick={setDevPick}
      tradeOpen={tradeOpen}
      floating={!stacked}
      botRefusal={botRefusal}
    />
  );
  const tabs: [DrawerTab, string][] = [
    ['players', 'Spelers'],
    ...(props.sideExtra ? [['chat', 'Gesprek'] as [DrawerTab, string]] : []),
    ['log', 'Logboek'],
  ];
  const tab = tabs.some(([t]) => t === drawer.tab) ? drawer.tab : 'players';

  const actor = status.actor;
  const renderSeat = ({ player, pos }: { player: PlayerId; pos: SeatPosition }) => (
    <Seat
      key={player}
      player={player}
      pos={pos}
      name={names[player] ?? ''}
      view={shown}
      media={props.table?.media[player] ?? null}
      bot={props.bots?.[player] ?? false}
      autopilot={props.autopilot?.[player] ?? false}
      connected={props.connected?.[player] ?? true}
    />
  );
  // Smal scherm: 3D of plat in het menu (in de kopbalk is daar geen plek).
  const menuTilt = tiltable && phoneBar && (
    <div className="menu-tilt" role="group" aria-label="Het bord bekijken">
      <span className="menu-tilt-label">Bord</span>
      <div className="seg">
        <button type="button" aria-pressed={tilt} onClick={() => setTilt(true)}>
          3D
        </button>
        <button type="button" aria-pressed={!tilt} onClick={() => setTilt(false)}>
          Plat
        </button>
      </div>
    </div>
  );
  const topSeats = seats.filter((s) => s.pos === 'top');
  const rules = describeRules(view.config);

  return (
    <div className="game" style={{ ['--actor' as string]: PLAYER_COLORS[actor] }}>
      <header className="gamebar">
        <button type="button" className="wordmark wordmark-home" title={props.leave.label} onClick={props.leave.onClick}>
          Eiland
          <span className="visually-hidden"> — {props.leave.label}</span>
        </button>
        <span className="room-pill">{props.subtitle}</span>
        {props.barExtra}
        <div className="gamebar-actions">
          {props.onAroundChange && me !== null && (
            // Eén knop: je ziet waar je naartoe wisselt.
            <button
              type="button"
              className="bar-button view-switch"
              title={around ? 'Het bord groot in beeld, de anderen bovenaan' : 'De anderen (en hun camera) rondom het bord'}
              onClick={() => props.onAroundChange!(!around)}
            >
              {around ? 'Groot bord' : 'Rond het bord'}
            </button>
          )}
          {tiltable && !phoneBar && (
            // Net als hierboven: de knop zegt waar je naartoe wisselt.
            <button
              type="button"
              className="bar-button tilt-switch"
              title={tilt ? 'Het bord plat bekijken, recht van boven' : 'Het bord schuin bekijken, als een echt bord op tafel'}
              onClick={() => setTilt(!tilt)}
            >
              {tilt ? 'Plat bord' : '3D-bord'}
            </button>
          )}
          {props.onBanner && (
            <button
              type="button"
              className="bar-button icon"
              aria-label="Spandoek laten vliegen"
              title="Spandoek laten vliegen"
              onClick={props.onBanner}
            >
              <span aria-hidden>✈️</span>
            </button>
          )}
          <GuideButton
            className="bar-button icon"
            topic={props.online && isAsyncGame({ turnSeconds: props.turnSeconds ?? null }) ? 'async' : 'rules'}
            context={{
              turnSeconds: props.online ? (props.turnSeconds ?? null) : undefined,
              victoryPoints: view.config.victoryPointsToWin,
              discardLimit: view.config.discardLimit,
            }}
          >
            <span aria-hidden>?</span>
            <span className="visually-hidden">Uitleg</span>
          </GuideButton>
          <button
            type="button"
            className="bar-button icon"
            aria-pressed={!soundOn}
            aria-label={soundOn ? 'Geluid uitzetten' : 'Geluid aanzetten'}
            title={soundOn ? 'Geluid uitzetten' : 'Geluid aanzetten'}
            onClick={toggleSound}
          >
            <span aria-hidden>{soundOn ? '🔊' : '🔇'}</span>
          </button>
          <GameMenu
            items={tabs.map(([id, label]) => ({
              label,
              icon: TAB_ICON[id],
              open: drawer.open && tab === id,
              // Nog een keer kiezen klapt de zijlade weer dicht.
              onSelect: () => setDrawer({ open: !(drawer.open && tab === id), tab: id }),
            }))}
            extra={
              <>
                {menuTilt}
                <label className="menu-check">
                  <input type="checkbox" checked={filmOn} onChange={(e) => setFilmOn(e.target.checked)} /> Bouwfilmpjes
                </label>
                {props.menuExtra}
              </>
            }
            leave={props.leave}
            end={props.end}
          />
        </div>
      </header>

      <div className={`game-body${drawer.open ? ' drawer-open' : ''}`}>
        <main className="game-main">
          <div className="turn-row">
            <TurnBar
              status={status}
              names={names}
              timer={view.phase !== 'gameOver' ? (props.timer ?? null) : null}
              turnSeconds={props.turnSeconds ?? null}
              me={me}
              flash={turnFlash}
              onPrimary={playing && status.primary ? () => me !== null && dispatchAndReset(me, status.primary!.action) : null}
            />
            {pills.map((p) => (
              <SeatPill key={p} player={p} name={names[p] ?? ''} view={shown} />
            ))}
            {view.phase === 'gameOver' && !showWinner && (
              <button type="button" className="primary" onClick={() => setShowWinner(true)}>
                Uitslag
              </button>
            )}
          </div>

          {(props.banner || props.timer || (advice && stacked)) && (
            <div className="notices">
              {props.banner}
              {stacked && advicePanel}
              {props.timer && props.turnSeconds && view.phase !== 'gameOver' && (
                <ClockNotes timer={props.timer} me={me} total={props.turnSeconds} names={names} actor={status.actor} />
              )}
            </div>
          )}

          <div
            className={`arena${around ? ' around' : ' big'}${topSeats.length > 0 ? ' has-top' : ''}${chatVisible && !stacked ? ' with-chat' : ''}`}
            data-seats={seats.length}
          >
            {seats.filter((s) => s.pos === 'left').map(renderSeat)}
            {topSeats.length > 0 && <div className="seats-top">{topSeats.map(renderSeat)}</div>}
            {seats.filter((s) => s.pos === 'right').map(renderSeat)}
            <div className="board-stage" ref={stageRef}>
              <Board
                state={view}
                highlights={highlights}
                recent={recent}
                tip={tip}
                flash={flash}
                scene={tiltable ? (tilt ? 'tilt' : 'flat') : undefined}
                mood={mood.part}
                filmHidden={filmHidden}
                onVertex={(vertex) => act(mode === 'city' ? { type: 'buildCity', vertex } : { type: 'placeSettlement', vertex })}
                onEdge={(edge) => act({ type: 'placeRoad', edge })}
                onHex={(hex) => act({ type: 'moveRobber', hex })}
              />
              {mode && (
                <div className="board-hint" role="status">
                  Kies een plek voor je {MODE_LABEL[mode]}
                  <button type="button" onClick={() => setMode(null)}>
                    Annuleren
                  </button>
                </div>
              )}
              <MomentBanner moment={moment} />
              {!mode && <RecapTicker recap={ongoingOther} names={names} />}
              {social && <SocialLayer {...social} me={me} names={names} />}
              {(shownDice || view.phase === 'roll') && (
                <DiceTray
                  dice={shownDice}
                  rollId={stats.rolls.length}
                  canRoll={canRoll}
                  onRoll={() => me !== null && dispatchAndReset(me, { type: 'rollDice' })}
                  stale={view.phase === 'roll'}
                />
              )}
              <BuildFilm director={director} events={props.events} board={view} stage={stageRef} names={names} me={me} />
            </div>
            {!stacked && tableChat}
            {!stacked && advicePanel}
            {!stacked && actionSheet}
          </div>

          {stacked && actionSheet}
          {cover && <div className="cover panel">{cover}</div>}
          {stacked && tableChat}
          {playing && view.me && (
            <PlayerDock
              view={shown}
              arriving={arriving}
              me={me}
              names={names}
              legal={legal}
              mode={mode}
              setMode={setMode}
              dispatch={dispatchAndReset}
              status={status}
              onTrade={myTurnMain ? () => setTradeOpen(true) : null}
              onPickDev={(t) => setDevPick(t)}
              gain={gain}
              call={props.call}
              selfStream={props.table?.selfStream ?? null}
              speaking={props.table?.self?.speaking ?? false}
            />
          )}
          {me === null && view.phase !== 'gameOver' && <p className="spectator-note panel">Je kijkt mee als toeschouwer.</p>}
        </main>

        <FxLayer events={props.events} board={view} me={me} stage={stageRef} paused={!!cover} film={director} arrivals={arrivals} />
        <SeaLife names={names} messages={props.skyMessages} sound={soundOn} />

        {drawer.open && (
          <aside className="drawer" id="zijlade" aria-label="Spelers, gesprek en logboek">
            <div className="drawer-head">
              <div className="seg wide" role="tablist" aria-label="Zijlade">
                {tabs.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    aria-pressed={tab === id}
                    onClick={() => setDrawer({ open: true, tab: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button type="button" className="drawer-close" aria-label="Zijlade sluiten" onClick={() => setDrawer({ ...drawer, open: false })}>
                ×
              </button>
            </div>
            <div className="drawer-body" role="tabpanel">
              {tab === 'players' && (
                <>
                  {props.info && <p className="muted small">{props.info}</p>}
                  <PlayerList
                    view={shown}
                    names={names}
                    connected={props.connected}
                    you={props.online ? me : undefined}
                    bots={props.bots}
                    autopilot={props.autopilot}
                    social={social}
                  />
                  <p className="goal-note">
                    Wie als eerste {view.config.victoryPointsToWin} punten heeft, wint.
                    {rules && ` Huisregels: ${rules}.`}
                  </p>
                  <BankInfo view={view} />
                  {props.playersExtra}
                </>
              )}
              {tab === 'chat' && props.sideExtra}
              {tab === 'log' && (
                <>
                  {view.phase !== 'gameOver' && <TurnRecapPanel recaps={recaps} names={names} me={me} />}
                  <InfoTabs
                    log={<Log entries={log} />}
                    stats={<StatsPanel stats={stats} names={names} view={view} />}
                    dice={<DiceStats rolls={stats.rolls} />}
                  />
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {tradeOpen && me !== null && view.phase === 'main' && (
        <TradeDialog
          view={view}
          me={me}
          names={names}
          legal={legal}
          dispatch={dispatchAndReset}
          responders={props.responders}
          onClose={() => setTradeOpen(false)}
          botRefusal={botRefusal}
        />
      )}

      {view.phase === 'gameOver' && view.winner !== null && showWinner && !reviewOpen && (
        <WinnerDialog
          view={view}
          names={names}
          // Aan één scherm is er geen "jij": dan noemen we de winnaar bij naam.
          me={props.online ? me : null}
          stats={stats}
          awards={awards}
          actions={props.gameOverActions}
          onViewBoard={() => setShowWinner(false)}
          onChat={
            props.chat
              ? () => {
                  setShowWinner(false);
                  openChat();
                }
              : undefined
          }
          onReview={
            props.review
              ? () => {
                  props.review!.request();
                  setReviewOpen(true);
                }
              : undefined
          }
        />
      )}
      {view.phase === 'gameOver' && reviewOpen && props.review && (
        <ReviewDialog
          state={props.review.state ?? { status: 'loading' }}
          names={names}
          initial={props.online ? me : null}
          onClose={() => setReviewOpen(false)}
        />
      )}
    </div>
  );
}

/**
 * De pil bovenaan: wie aan zet is, wat die doet, en de klok. Bij een beurtwissel (`flash` telt op) licht hij even
 * op: hij veert, er gaat een ring in de kleur van de speler omheen en een glans eroverheen; ben jij aan zet, dan
 * twee keer. De klasse wisselt tussen `flash-a` en `flash-b`, zodat de animatie elke keer opnieuw begint.
 */
export function TurnBar({
  status,
  names,
  timer,
  turnSeconds,
  me,
  flash = 0,
  onPrimary,
}: {
  status: TurnStatus;
  names: string[];
  timer: LocalTimer | null;
  turnSeconds: number | null;
  me: PlayerId | null;
  /** Hoeveel beurtwissels er sinds het openen waren (0: nog geen, dan geen animatie). */
  flash?: number;
  /** Op een smal scherm staat de hoofdknop ook hier, zodat je hem niet hoeft te zoeken. */
  onPrimary: (() => void) | null;
}) {
  const style = {
    ['--player' as string]: PLAYER_COLORS[status.actor],
    ['--player-ink' as string]: PLAYER_INK[status.actor],
  };
  const flashClass = flash > 0 ? (flash % 2 ? ' flash-a' : ' flash-b') : '';
  return (
    <div className={`turnbar${status.mine ? ' mine' : ''}${flashClass}`} style={style}>
      <Avatar player={status.actor} name={names[status.actor] ?? ''} size={36} />
      <span className="tb-text" role="status">
        <span className="tb-title">{status.title}</span>
        {status.detail && <span className="tb-detail">{status.detail}</span>}
      </span>
      {timer && turnSeconds && <TurnClock timer={timer} me={me} total={turnSeconds} actor={status.actor} />}
      {onPrimary && status.primary && (
        <button type="button" className="primary tb-action" onClick={onPrimary} aria-label={status.primary.label}>
          {status.primary.short}
        </button>
      )}
    </div>
  );
}
