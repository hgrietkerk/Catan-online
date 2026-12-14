import { COSTS, RESOURCES, type Action, type DevCardType, type PlayerId, type PlayerView, type Resource, type ResourceCount } from '@catan-online/engine';
import { useRef, type ReactNode, type RefObject } from 'react';
import { DEV_CARD_HELP, DEV_CARD_LABEL, formatResources, PLAYER_COLORS, PLAYER_INK, RESOURCE_LABEL } from '../game/labels';
import type { BuildMode, TurnStatus } from '../game/turnStatus';
import { useBump } from '../game/useBump';
import { DevCardIcon, PieceIcon, ResourceBadge } from './BoardIcons';
import { has } from './Panels';
import { StreamVideo } from './StreamVideo';

/** Microfoon en camera in het dock, als je in het gesprek zit. */
export interface DockCall {
  mic: boolean;
  cam: boolean;
  toggleMic: () => void;
  toggleCam: () => void;
}

interface Props {
  view: PlayerView;
  me: PlayerId;
  names: string[];
  legal: Action[];
  mode: BuildMode;
  setMode: (mode: BuildMode) => void;
  dispatch: (player: PlayerId, action: Action) => boolean;
  /** Tekst in de beurtbalk en de hoofdknop komen uit dezelfde bron. */
  status: TurnStatus;
  /** Ruilvenster openen (alleen in je eigen beurt). */
  onTrade: (() => void) | null;
  /** Monopolie of Uitvinding: eerst een grondstof kiezen. */
  onPickDev: (type: 'monopoly' | 'yearOfPlenty') => void;
  /** Wat je bij de laatste worp kreeg, bijv. "+1 graan". */
  gain?: string | null;
  /**
   * Oogstkaarten die nog naar je hand vliegen (de hand in `view` telt ze nog niet mee). Een grondstof die
   * je nog niet had, krijgt alvast een lege plek: daar landt de kaart, en dan verschijnt hij.
   */
  arriving?: Partial<Record<Resource, number>>;
  call?: DockCall | null;
  /** Je eigen camerabeeld (online, als je camera aan staat). */
  selfStream?: MediaStream | null;
  /** Je praat nu (spraak). */
  speaking?: boolean;
}

const DEV_ORDER: DevCardType[] = ['knight', 'roadBuilding', 'yearOfPlenty', 'monopoly', 'victoryPoint'];

/** Korte naam die op een kaartje past. */
const DEV_SHORT: Record<DevCardType, string> = {
  knight: 'Ridder',
  roadBuilding: 'Wegen',
  yearOfPlenty: 'Uitvinding',
  monopoly: 'Monopolie',
  victoryPoint: 'Punt',
};

const PLAY_ACTION: Partial<Record<DevCardType, Action['type']>> = {
  knight: 'playKnight',
  roadBuilding: 'playRoadBuilding',
  yearOfPlenty: 'playYearOfPlenty',
  monopoly: 'playMonopoly',
};

/**
 * Het dock onderaan: jij en je punten, je kaarten, de bouwknoppen (met hoeveel
 * stukken je nog hebt), Ruilen en één hoofdknop die met de beurt meeverandert.
 */
export function PlayerDock(props: Props) {
  const { view, me, names, legal, mode, setMode, dispatch, status } = props;
  const own = view.me;
  const pub = view.players[me];
  if (!own || !pub) return null;
  const color = PLAYER_COLORS[me]!;
  const myTurn = view.currentPlayer === me;
  // In de bouwronde (5–6 spelers) mag je ook buiten je eigen beurt bouwen.
  const builderTurn = view.phase === 'specialBuild' && view.buildQueue[0] === me;
  const canBuild = (view.phase === 'main' && myTurn) || builderTurn;

  const dev = new Map<DevCardType, { total: number; fresh: number }>();
  for (const c of own.devCards) {
    const g = dev.get(c.type) ?? { total: 0, fresh: 0 };
    g.total++;
    if (c.boughtOnTurn === view.turn) g.fresh++;
    dev.set(c.type, g);
  }
  const arriving = props.arriving ?? {};
  const resources = RESOURCES.filter((r) => own.hand[r] > 0 || (arriving[r] ?? 0) > 0);
  const cardCount = resources.reduce((n, r) => n + own.hand[r], 0);

  const build: { key: Exclude<BuildMode, null>; label: string; left: number; type: Action['type'] }[] = [
    { key: 'road', label: 'Weg', left: pub.pieces.roads, type: 'placeRoad' },
    { key: 'settlement', label: 'Dorp', left: pub.pieces.settlements, type: 'placeSettlement' },
    { key: 'city', label: 'Stad', left: pub.pieces.cities, type: 'buildCity' },
  ];

  const playDev = (t: DevCardType) => {
    if (t === 'knight') dispatch(me, { type: 'playKnight' });
    else if (t === 'roadBuilding') dispatch(me, { type: 'playRoadBuilding' });
    else if (t === 'monopoly' || t === 'yearOfPlenty') props.onPickDev(t);
  };

  const points = own.totalPoints;
  const goal = view.config.victoryPointsToWin;
  const avatarStyle = { ['--player' as string]: color, ['--player-ink' as string]: PLAYER_INK[me] };

  return (
    <section
      className={`dock${status.mine ? ' mine' : ''}`}
      aria-label={`Kaarten en bouwen van ${names[me]}`}
      style={{ ['--player' as string]: color }}
    >
      <div className={`dock-me${props.speaking ? ' speaking' : ''}`}>
        <span className="dock-avatar" style={avatarStyle} title="Jouw punten, inclusief verborgen overwinningspunten">
          {props.selfStream && <StreamVideo stream={props.selfStream} mirror />}
          <span className="dock-points">
            {points}
            <span className="visually-hidden"> punten</span>
          </span>
        </span>
        <span className="dock-who">
          <strong className="dock-name">{names[me]}</strong>
          <span className="dock-goal">
            {points} van {goal} punten
          </span>
          {props.call && (
            <span className="dock-call">
              <button type="button" className="mini-pill" aria-pressed={!props.call.mic} onClick={props.call.toggleMic}>
                {props.call.mic ? 'Microfoon aan' : 'Microfoon uit'}
              </button>
              <button type="button" className="mini-pill" aria-pressed={props.call.cam} onClick={props.call.toggleCam}>
                {props.call.cam ? 'Camera aan' : 'Camera uit'}
              </button>
            </span>
          )}
        </span>
      </div>

      <div className="dock-hand" aria-label={`Hand: ${cardCount} grondstofkaarten`}>
        {resources.map((r) => (
          <HandCard
            key={r}
            count={own.hand[r]}
            className={own.hand[r] === 0 ? `card-${r} arriving` : `card-${r}`}
            label={RESOURCE_LABEL[r]}
            title={`${own.hand[r]}× ${RESOURCE_LABEL[r]}`}
            icon={<ResourceBadge resource={r} size={32} />}
          />
        ))}
        {resources.length > 0 && dev.size > 0 && <span className="dock-divider" aria-hidden />}
        {DEV_ORDER.filter((t) => dev.has(t)).map((t) => {
          const g = dev.get(t)!;
          const action = PLAY_ACTION[t];
          const playable = action !== undefined && has(legal, action);
          const freshNote = g.fresh > 0 ? ` (${g.fresh} nieuw: pas vanaf je volgende beurt te spelen)` : '';
          return (
            <HandCard
              key={t}
              count={g.total}
              className={`card-dev${g.fresh === g.total && t !== 'victoryPoint' ? ' fresh' : ''}${playable ? ' playable' : ''}`}
              label={DEV_SHORT[t]}
              title={`${g.total}× ${DEV_CARD_LABEL[t]}${freshNote}. ${DEV_CARD_HELP[t]}${playable ? ' Klik om te spelen.' : ''}`}
              icon={<DevCardIcon type={t} size={30} />}
              onClick={playable ? () => playDev(t) : undefined}
            />
          );
        })}
        {resources.length === 0 && dev.size === 0 && <span className="dock-empty">Nog geen kaarten</span>}
        {props.gain && (
          <span key={props.gain} className="dock-gain" role="status">
            {props.gain}
          </span>
        )}
      </div>

      <div className="dock-actions">
        <div className="dock-build" role="group" aria-label="Bouwen">
          {build.map((b) => {
            const cost = COSTS[b.key];
            return (
              <button
                key={b.key}
                type="button"
                className="build-btn"
                aria-pressed={mode === b.key}
                disabled={!canBuild || !has(legal, b.type)}
                onClick={() => setMode(mode === b.key ? null : b.key)}
                aria-label={`${b.label} bouwen — kost ${formatResources(cost)}, nog ${b.left} over`}
                title={`${b.label}: ${formatResources(cost)}. Je hebt er nog ${b.left}.`}
              >
                <PieceIcon kind={b.key} color={color} size={28} />
                <span className="build-label">{b.label}</span>
                <Cost cost={cost} />
                <span className="build-left" aria-hidden>
                  {b.left}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            className="build-btn"
            disabled={!canBuild || !has(legal, 'buyDevCard')}
            onClick={() => dispatch(me, { type: 'buyDevCard' })}
            aria-label={`Ontwikkelingskaart kopen — kost ${formatResources(COSTS.devCard)}, nog ${view.devDeckCount} op de stapel`}
            title={`Ontwikkelingskaart: ${formatResources(COSTS.devCard)}. Nog ${view.devDeckCount} op de stapel.`}
          >
            <span className="card-back" aria-hidden>
              ?
            </span>
            <span className="build-label">Kaart</span>
            <Cost cost={COSTS.devCard} />
            <span className="build-left" aria-hidden>
              {view.devDeckCount}
            </span>
          </button>
        </div>
        <button type="button" className="dock-trade" disabled={!props.onTrade} onClick={props.onTrade ?? undefined}>
          Ruilen
        </button>
        {status.primary ? (
          <button type="button" className="primary dock-main" onClick={() => dispatch(me, status.primary!.action)}>
            {status.primary.label}
          </button>
        ) : (
          <span className="dock-waiting">{status.waiting}</span>
        )}
      </div>
    </section>
  );
}

function HandCard(props: {
  count: number;
  className: string;
  label: string;
  title: string;
  icon: ReactNode;
  onClick?: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useBump(ref, props.count);
  const face = (
    <>
      {props.icon}
      <span className="card-label">{props.label}</span>
      <span className="card-count" aria-hidden>
        {props.count}
      </span>
    </>
  );
  if (props.onClick) {
    return (
      <button
        ref={ref as RefObject<HTMLButtonElement>}
        type="button"
        className={`card ${props.className}`}
        title={props.title}
        aria-label={props.title}
        onClick={props.onClick}
      >
        {face}
      </button>
    );
  }
  return (
    <span ref={ref} className={`card ${props.className}`} title={props.title} role="img" aria-label={props.title}>
      {face}
    </span>
  );
}

function Cost({ cost }: { cost: Partial<ResourceCount> }) {
  return (
    <span className="build-cost" aria-hidden>
      {RESOURCES.flatMap((r) => Array.from({ length: cost[r] ?? 0 }, (_, i) => <ResourceBadge key={`${r}${i}`} resource={r} size={12} plain />))}
    </span>
  );
}
