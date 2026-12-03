import { graphForBoard, type Action, type PlayerId, type PlayerView } from '@catan-online/engine';
import { isAsyncGame } from '@catan-online/protocol';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { GameEvent } from '@catan-online/engine';
import { describeEvent, PLAYER_COLORS } from '../game/labels';
import type { LocalTimer } from '../online/client';
import { computeAwards } from '../game/awards';
import { buildRecaps, recapsSince } from '../game/recap';
import { computeStats } from '../game/stats';
import { useMoments } from '../game/useMoments';
import { useGameFeedback } from '../game/useGameFeedback';
import type { LogEntry } from '../game/useHotseatGame';
import { ActionPanel, type BuildMode, type Responder } from './ActionPanel';
import { Board, type Highlights } from './Board';
import { DiceStats } from './DiceStats';
import { DiceTray } from './DiceTray';
import { GuideButton } from './Guide';
import { describeRules } from './HouseRules';
import { InfoTabs } from './InfoTabs';
import { MobileBar } from './MobileBar';
import { PlayerDock } from './PlayerDock';
import { TurnClock } from './TurnClock';
import { BankInfo, has, Log, PlayerDot, PlayerList } from './Panels';
import { MomentBanner, SocialLayer, type SocialProps } from './SocialLayer';
import { RecapTicker, TurnRecapPanel } from './TurnRecap';
import { Seat, seatOrder, seatPositions, type SeatMedia } from './TableSeats';
import { Awards, FinalSummary, StatsPanel } from './StatsPanel';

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
  autopilot?: boolean[];
  /** Online: aftelklok (lokale tijd) en de totale beurttijd in seconden. */
  timer?: LocalTimer | null;
  turnSeconds?: number | null;
  /** Vervangt actiepaneel en hand (bijv. "geef het apparaat door"). */
  cover?: ReactNode;
  /** Meldingen boven het actiepaneel (fouten, verbindingsstatus). */
  banner?: ReactNode;
  subtitle: ReactNode;
  headerActions: ReactNode;
  /** Extra blok in de zijbalk, bijv. chat. */
  sideExtra?: ReactNode;
  /** Online: reacties, tekstballonnen, porren en dempen. */
  social?: SocialProps;
  /**
   * Online: de anderen rondom het bord (met camera als die aan staat) en je eigen camerabeeld.
   * Met `around: false` staan ze alleen in de zijbalk en krijgt het bord alle ruimte.
   */
  table?: { around?: boolean; media: (SeatMedia | null)[]; self: SeatMedia | null; selfStream: MediaStream | null };
  gameOverActions: ReactNode;
}

const EMPTY: Highlights = { vertices: new Set(), edges: new Set(), hexes: new Set() };
const MODE_LABEL = { road: 'weg', settlement: 'dorp', city: 'stad' } as const;

export function GameTable(props: GameTableProps) {
  const { view, me, legal, names, dispatch, cover } = props;
  const [mode, setMode] = useState<BuildMode>(null);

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
  const log = useMemo<LogEntry[]>(() => {
    const entries: LogEntry[] = [{ id: 0, turn: 0, text: props.intro }];
    props.events.forEach((e, i) => {
      const text = describeEvent(e, names);
      if (text) entries.push({ id: i + 1, turn: 0, text });
    });
    return entries.slice(-300);
  }, [props.events, props.intro, names]);

  // Tegels die bij de laatste worp opbrachten (voor de zwevende "+").
  const flash = useMemo(() => {
    const last = stats.rolls.at(-1);
    if (last === undefined || last === 7) return undefined;
    const hexes = view.board.hexes.flatMap((tile, h) => {
      if (tile.number !== last || h === view.robber) return [];
      const built = graphForBoard(view.board).hexes[h]!.vertices.some((v) => view.vertices[v] !== null);
      return built ? [h] : [];
    });
    return { id: stats.rolls.length, hexes };
    // Alleen opnieuw bij een nieuwe worp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats.rolls.length]);

  const mustDiscard = me !== null && (view.pendingDiscards[me] ?? 0) > 0;
  const myMove = view.phase !== 'gameOver' && (legal.length > 0 || mustDiscard);
  const attention = props.attentionKey !== undefined ? props.attentionKey : myMove ? 'mine' : null;
  const { soundOn, toggleSound } = useGameFeedback(props.events, me, attention);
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
  // Online: de anderen rondom het bord, in beurtvolgorde (de volgende links van je).
  const seats = useMemo(() => {
    if (!props.table || props.table.around === false || me === null) return [];
    const positions = seatPositions(view.players.length);
    return seatOrder(view.players.length, me).map((player, i) => ({ player, pos: positions[i]! }));
  }, [props.table, me, view.players.length]);

  const act = (action: Action) => {
    if (me !== null && dispatch(me, action)) setMode(null);
  };
  const dispatchAndReset = (p: PlayerId, a: Action) => {
    const ok = dispatch(p, a);
    if (ok) setMode(null);
    return ok;
  };
  const actor = me ?? view.currentPlayer;
  const renderSeat = ({ player, pos }: { player: PlayerId; pos: 'left' | 'top' | 'right' }) => (
    <Seat
      key={player}
      player={player}
      pos={pos}
      name={names[player] ?? ''}
      view={view}
      media={props.table?.media[player] ?? null}
      bot={props.bots?.[player] ?? false}
      autopilot={props.autopilot?.[player] ?? false}
      connected={props.connected?.[player] ?? true}
    />
  );
  const playing = !cover && me !== null && view.phase !== 'gameOver';
  const canRoll = playing && has(legal, 'rollDice');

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

  return (
    <div className="game" style={{ ['--actor' as string]: PLAYER_COLORS[actor] }}>
      <header className="topbar">
        <h1>Eiland</h1>
        <span className="muted">{props.subtitle}</span>
        {describeRules(view.config) && <span className="badge muted-badge">{describeRules(view.config)}</span>}
        <div className="spacer" />
        <GuideButton
          className="guide-toggle"
          topic={props.online && isAsyncGame({ turnSeconds: props.turnSeconds ?? null }) ? 'async' : 'rules'}
          context={{
            turnSeconds: props.online ? (props.turnSeconds ?? null) : undefined,
            victoryPoints: view.config.victoryPointsToWin,
            discardLimit: view.config.discardLimit,
            friendlyRobber: view.config.friendlyRobber,
          }}
        >
          <span aria-hidden>📖</span> <span className="guide-label">Uitleg</span>
        </GuideButton>
        <button
          type="button"
          className="sound-toggle"
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Geluid uitzetten' : 'Geluid aanzetten'}
          title={soundOn ? 'Geluid uitzetten' : 'Geluid aanzetten'}
          onClick={toggleSound}
        >
          {soundOn ? '🔊' : '🔇'}
        </button>
        {props.headerActions}
      </header>

      <main className="layout">
        <div className="board-wrap">
          <div className={`table${seats.length > 0 ? ' with-seats' : ''}${seats.some((s) => s.pos === 'top') ? ' has-top' : ''}`}>
          {seats.filter((s) => s.pos === 'left').map(renderSeat)}
          {seats.some((s) => s.pos === 'top') && (
            <div className="seats-top">{seats.filter((s) => s.pos === 'top').map(renderSeat)}</div>
          )}
          {seats.filter((s) => s.pos === 'right').map(renderSeat)}
          <div className="board-stage">
            <Board
              state={view}
              highlights={highlights}
              recent={recent}
              flash={flash}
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
            {(view.dice || view.phase === 'roll') && (
              <DiceTray
                dice={view.dice}
                rollId={stats.rolls.length}
                canRoll={canRoll}
                onRoll={() => me !== null && dispatchAndReset(me, { type: 'rollDice' })}
                stale={view.phase === 'roll'}
              />
            )}
          </div>
          </div>
          {playing && view.me && (
            <PlayerDock
              view={view}
              me={me}
              names={names}
              legal={legal}
              mode={mode}
              setMode={setMode}
              dispatch={dispatchAndReset}
              selfStream={props.table?.selfStream ?? null}
              speaking={props.table?.self?.speaking ?? false}
            />
          )}
          <BankInfo view={view} />
        </div>

        <aside className="side">
          {props.banner}
          {props.timer && props.turnSeconds && view.phase !== 'gameOver' && (
            <TurnClock timer={props.timer} names={names} me={me} total={props.turnSeconds} />
          )}
          {cover}
          {playing && (
            <ActionPanel
              view={view}
              me={me}
              names={names}
              legal={legal}
              dispatch={dispatchAndReset}
              mode={mode}
              setMode={setMode}
              responders={props.responders}
              online={props.online}
            />
          )}
          {me === null && view.phase !== 'gameOver' && (
            <section className="actions">
              <h2>
                <PlayerDot player={view.currentPlayer} /> {names[view.currentPlayer]} is aan de beurt
              </h2>
              <p className="hint">Je kijkt mee als toeschouwer.</p>
            </section>
          )}
          {view.phase !== 'gameOver' && <TurnRecapPanel recaps={recaps} names={names} me={me} />}
          <PlayerList
            view={view}
            names={names}
            connected={props.connected}
            you={props.online ? me : undefined}
            bots={props.bots}
            autopilot={props.autopilot}
            social={social}
          />
          {props.sideExtra}
          <InfoTabs
            log={<Log entries={log} />}
            stats={<StatsPanel stats={stats} names={names} view={view} />}
            dice={<DiceStats rolls={stats.rolls} />}
          />
        </aside>
      </main>

      {playing && <MobileBar view={view} me={me} names={names} legal={legal} dispatch={dispatchAndReset} />}

      {view.phase === 'gameOver' && view.winner !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="winner-title">
          <div className="dialog">
            <h2 id="winner-title">🏆 {names[view.winner]} wint!</h2>
            <FinalSummary stats={stats} names={names} view={view} />
            <Awards awards={awards} names={names} />
            <p className="muted small">
              {stats.rolls.length} worpen · {stats.totals.reduce((a, b) => a + b, 0)} grondstoffen opgebracht. Meer
              cijfers onder "Statistieken".
            </p>
            {props.gameOverActions}
          </div>
        </div>
      )}
    </div>
  );
}
