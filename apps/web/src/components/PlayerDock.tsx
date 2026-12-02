import {
  COSTS,
  RESOURCES,
  type Action,
  type DevCardType,
  type PlayerId,
  type PlayerView,
  type ResourceCount,
} from '@catan-online/engine';
import type { CSSProperties } from 'react';
import { DEV_CARD_HELP, DEV_CARD_LABEL, formatResources, PLAYER_COLORS, RESOURCE_LABEL } from '../game/labels';
import type { BuildMode } from './ActionPanel';
import { DevCardIcon, PieceIcon, ResourceBadge } from './BoardIcons';
import { has } from './Panels';
import { StreamVideo } from './StreamVideo';

interface Props {
  view: PlayerView;
  me: PlayerId;
  names: string[];
  legal: Action[];
  mode: BuildMode;
  setMode: (mode: BuildMode) => void;
  dispatch: (player: PlayerId, action: Action) => boolean;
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

/**
 * Balk onder het bord met je eigen kaarten, je punten, de bouwknoppen (met
 * hoeveel stukken je nog hebt) en "Beurt beëindigen".
 */
export function PlayerDock({ view, me, names, legal, mode, setMode, dispatch, selfStream, speaking }: Props) {
  const own = view.me;
  const pub = view.players[me];
  if (!own || !pub) return null;
  const color = PLAYER_COLORS[me]!;
  const myTurn = view.currentPlayer === me;
  // In de bouwronde (5–6 spelers) mag je ook buiten je eigen beurt bouwen.
  const builderTurn = view.phase === 'specialBuild' && view.buildQueue[0] === me;

  const dev = new Map<DevCardType, { total: number; fresh: number }>();
  for (const c of own.devCards) {
    const g = dev.get(c.type) ?? { total: 0, fresh: 0 };
    g.total++;
    if (c.boughtOnTurn === view.turn) g.fresh++;
    dev.set(c.type, g);
  }
  const resources = RESOURCES.filter((r) => own.hand[r] > 0);
  const cardCount = resources.reduce((n, r) => n + own.hand[r], 0);

  const build: { key: Exclude<BuildMode, null>; label: string; left: number; type: Action['type'] }[] = [
    { key: 'road', label: 'Weg', left: pub.pieces.roads, type: 'placeRoad' },
    { key: 'settlement', label: 'Dorp', left: pub.pieces.settlements, type: 'placeSettlement' },
    { key: 'city', label: 'Stad', left: pub.pieces.cities, type: 'buildCity' },
  ];
  const canBuild = (view.phase === 'main' && myTurn) || builderTurn;

  return (
    <section className="dock" aria-label={`Kaarten en bouwen van ${names[me]}`} style={{ ['--player' as string]: color }}>
      <div className={`dock-me${speaking ? ' speaking' : ''}`} title="Jouw punten, inclusief verborgen overwinningspunten">
        {selfStream ? (
          <span className="dock-self">
            <StreamVideo stream={selfStream} mirror />
            <span className="dock-self-points">
              {own.totalPoints}
              <span className="visually-hidden"> punten</span>
            </span>
          </span>
        ) : (
          <span className="dock-avatar">
            {own.totalPoints}
            <span className="visually-hidden"> punten</span>
          </span>
        )}
        <span className="dock-name">{names[me]}</span>
      </div>

      <div className="dock-hand" aria-label={`Hand: ${cardCount} grondstofkaarten`}>
        {resources.map((r) => (
          <Card
            key={r}
            count={own.hand[r]}
            className={`card-${r}`}
            label={RESOURCE_LABEL[r]}
            title={`${own.hand[r]}× ${RESOURCE_LABEL[r]}`}
            icon={<ResourceBadge resource={r} size={30} />}
          />
        ))}
        {resources.length > 0 && dev.size > 0 && <span className="dock-divider" aria-hidden />}
        {DEV_ORDER.filter((t) => dev.has(t)).map((t) => {
          const g = dev.get(t)!;
          const freshNote = g.fresh > 0 ? ` (${g.fresh} nieuw: pas vanaf je volgende beurt te spelen)` : '';
          return (
            <Card
              key={t}
              count={g.total}
              className={`card-dev${g.fresh === g.total && t !== 'victoryPoint' ? ' fresh' : ''}`}
              label={DEV_SHORT[t]}
              title={`${g.total}× ${DEV_CARD_LABEL[t]}${freshNote}. ${DEV_CARD_HELP[t]}`}
              icon={<DevCardIcon type={t} size={30} />}
            />
          );
        })}
        {cardCount === 0 && dev.size === 0 && <p className="dock-empty">Nog geen kaarten</p>}
      </div>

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
              <span className="build-icon">
                <PieceIcon kind={b.key} color={color} size={30} />
                <span className="build-left">{b.left}</span>
              </span>
              <span className="build-label">{b.label}</span>
              <Cost cost={cost} />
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
          <span className="build-icon">
            <span className="card-back" aria-hidden>
              ?
            </span>
            <span className="build-left">{view.devDeckCount}</span>
          </span>
          <span className="build-label">Kaart</span>
          <Cost cost={COSTS.devCard} />
        </button>
      </div>

      <button
        type="button"
        className="primary dock-end"
        disabled={!((myTurn && view.phase === 'main') || builderTurn)}
        onClick={() => dispatch(me, { type: 'endTurn' })}
      >
        {builderTurn ? 'Klaar met bouwen' : 'Beurt beëindigen'}
      </button>
    </section>
  );
}

function Card(props: { count: number; className: string; label: string; title: string; icon: JSX.Element }) {
  const layers = Math.min(props.count - 1, 2);
  return (
    <div
      className={`card ${props.className}`}
      style={{ ['--layers' as string]: layers } as CSSProperties}
      title={props.title}
      role="img"
      aria-label={props.title}
    >
      {Array.from({ length: layers }, (_, i) => (
        <span key={i} className="card-layer" style={{ ['--i' as string]: i + 1 } as CSSProperties} aria-hidden />
      ))}
      <span className="card-face" aria-hidden>
        {props.icon}
        <span className="card-label">{props.label}</span>
      </span>
      <span className="card-count" aria-hidden>
        {props.count}
      </span>
    </div>
  );
}

function Cost({ cost }: { cost: Partial<ResourceCount> }) {
  return (
    <span className="build-cost" aria-hidden>
      {RESOURCES.flatMap((r) => Array.from({ length: cost[r] ?? 0 }, (_, i) => <ResourceBadge key={`${r}${i}`} resource={r} size={13} plain />))}
    </span>
  );
}
