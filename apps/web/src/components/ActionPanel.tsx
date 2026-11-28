import {
  COSTS,
  emptyResources,
  RESOURCES,
  totalResources,
  type Action,
  type PlayerId,
  type PlayerView,
  type Resource,
  type ResourceCount,
  type TradeOffer,
} from '@catan-online/engine';
import { useState } from 'react';
import { DEV_CARD_HELP, DEV_CARD_LABEL, formatResources, PHASE_LABEL, RESOURCE_ICON, RESOURCE_LABEL } from '../game/labels';
import { has, PlayerDot } from './Panels';
import { ResourceButtons, ResourceStepper } from './ResourcePicker';

export type BuildMode = 'road' | 'settlement' | 'city' | null;

/** Een speler voor wie dit scherm op een ruilaanbod mag reageren. */
export interface Responder {
  player: PlayerId;
  canAccept: boolean;
}

export interface ActionPanelProps {
  view: PlayerView;
  /** De speler achter dit scherm (hot seat: wie nu moet handelen). */
  me: PlayerId;
  names: string[];
  legal: Action[];
  dispatch: (player: PlayerId, action: Action) => boolean;
  mode: BuildMode;
  setMode: (mode: BuildMode) => void;
  responders: Responder[];
  /** Online: toon "(jij)" bij je eigen beurt. */
  online?: boolean;
}

const costText = (cost: Partial<ResourceCount>) =>
  RESOURCES.filter((r) => cost[r]).map((r) => `${cost[r]}${RESOURCE_ICON[r]}`).join(' ');

export function ActionPanel(props: ActionPanelProps) {
  const { view, me, names, dispatch, online } = props;
  const current = view.currentPlayer;
  const myTurn = me === current;

  return (
    <section className="actions" aria-label="Acties" id="acties">
      <h2>
        <PlayerDot player={current} /> {names[current]}
        {online && myTurn ? ' (jij)' : ''} — {PHASE_LABEL[view.phase]}
      </h2>
      {view.dice && view.phase !== 'roll' && (
        <p key={`${view.turn}-${view.dice.join('-')}`} className="dice" aria-label={`Worp ${view.dice[0]} en ${view.dice[1]}`}>
          <span className="die">{view.dice[0]}</span>
          <span className="die">{view.dice[1]}</span>
          <span className="muted">= {view.dice[0] + view.dice[1]}</span>
        </p>
      )}
      <Body {...props} />
      {myTurn && view.phase === 'main' && (
        <button type="button" className="primary end-turn" onClick={() => dispatch(me, { type: 'endTurn' })}>
          Beurt beëindigen
        </button>
      )}
    </section>
  );
}

function Body(p: ActionPanelProps) {
  const { view, me, names, legal, dispatch } = p;
  const current = view.currentPlayer;

  if (view.phase === 'gameOver') return null;
  if ((view.pendingDiscards[me] ?? 0) > 0) return <Discard key={me} {...p} />;
  if (view.phase === 'discard') {
    const waiting = view.pendingDiscards.flatMap((n, pl) => (n > 0 ? [names[pl]] : []));
    return <p className="hint">Er is een 7 gegooid. Wachten tot {waiting.join(', ')} kaarten afleggen…</p>;
  }
  if (me !== current) {
    return (
      <>
        <p className="hint">Wachten op {names[current]}…</p>
        {view.tradeOffer && <TradeOfferBox {...p} offer={view.tradeOffer} />}
      </>
    );
  }

  switch (view.phase) {
    case 'setupSettlement':
      return <p className="hint">Klik op een gemarkeerd hoekpunt om je dorp te plaatsen.</p>;
    case 'setupRoad':
      return <p className="hint">Klik op een gemarkeerde rand naast je nieuwe dorp.</p>;
    case 'roll':
      return (
        <>
          <button type="button" className="primary big" onClick={() => dispatch(me, { type: 'rollDice' })}>
            🎲 Dobbelen
          </button>
          <DevCards {...p} />
        </>
      );
    case 'moveRobber':
      return <p className="hint">Klik op de tegel waar de rover naartoe moet.</p>;
    case 'steal':
      return (
        <div className="button-row">
          {legal.flatMap((a) =>
            a.type === 'steal'
              ? [
                  <button key={a.victim} type="button" onClick={() => dispatch(me, a)}>
                    <PlayerDot player={a.victim} /> Steel van {names[a.victim]} ({view.players[a.victim]!.resourceCount}{' '}
                    kaarten)
                  </button>,
                ]
              : [],
          )}
        </div>
      );
    case 'roadBuilding':
      return (
        <p className="hint">
          Klik op een gemarkeerde rand. Nog {view.roadBuildingRemaining} gratis{' '}
          {view.roadBuildingRemaining === 1 ? 'weg' : 'wegen'}.
        </p>
      );
    case 'main':
      return (
        <>
          <Build {...p} />
          <DevCards {...p} />
          <BankTrade {...p} />
          {view.tradeOffer ? <TradeOfferBox {...p} offer={view.tradeOffer} /> : <PlayerTrade {...p} />}
        </>
      );
    default:
      return null;
  }
}

function Build({ view, me, legal, dispatch, mode, setMode }: ActionPanelProps) {
  const options: { key: Exclude<BuildMode, null>; label: string; cost: Partial<ResourceCount>; type: Action['type'] }[] = [
    { key: 'road', label: 'Weg', cost: COSTS.road, type: 'placeRoad' },
    { key: 'settlement', label: 'Dorp', cost: COSTS.settlement, type: 'placeSettlement' },
    { key: 'city', label: 'Stad', cost: COSTS.city, type: 'buildCity' },
  ];
  return (
    <div className="group">
      <h3>Bouwen</h3>
      <div className="button-row">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            aria-pressed={mode === o.key}
            disabled={!has(legal, o.type)}
            onClick={() => setMode(mode === o.key ? null : o.key)}
            title={`Kosten: ${formatResources(o.cost)}`}
          >
            {o.label} <span className="cost">{costText(o.cost)}</span>
          </button>
        ))}
        <button
          type="button"
          disabled={!has(legal, 'buyDevCard')}
          onClick={() => dispatch(me, { type: 'buyDevCard' })}
          title={`Kosten: ${formatResources(COSTS.devCard)}`}
        >
          Ontwikkelingskaart <span className="cost">{costText(COSTS.devCard)}</span>
        </button>
      </div>
      {mode && <p className="hint">Klik op een gemarkeerde plek op het bord (nogmaals klikken op de knop annuleert).</p>}
      {view.devDeckCount === 0 && <p className="muted small">De stapel ontwikkelingskaarten is op.</p>}
    </div>
  );
}

function DevCards({ view, me, legal, dispatch }: ActionPanelProps) {
  const [picking, setPicking] = useState<'monopoly' | 'yearOfPlenty' | null>(null);
  const [plenty, setPlenty] = useState<Resource[]>([]);
  const playable = {
    knight: has(legal, 'playKnight'),
    roadBuilding: has(legal, 'playRoadBuilding'),
    monopoly: has(legal, 'playMonopoly'),
    yearOfPlenty: has(legal, 'playYearOfPlenty'),
  };
  if (!Object.values(playable).some(Boolean)) return null;

  return (
    <div className="group">
      <h3>Ontwikkelingskaart spelen</h3>
      <div className="button-row">
        {(Object.keys(playable) as (keyof typeof playable)[])
          .filter((t) => playable[t])
          .map((type) => (
            <button
              key={type}
              type="button"
              title={DEV_CARD_HELP[type]}
              aria-pressed={picking === type}
              onClick={() => {
                if (type === 'knight') dispatch(me, { type: 'playKnight' });
                else if (type === 'roadBuilding') dispatch(me, { type: 'playRoadBuilding' });
                else {
                  setPlenty([]);
                  setPicking(picking === type ? null : type);
                }
              }}
            >
              {DEV_CARD_LABEL[type]}
            </button>
          ))}
      </div>
      {picking === 'monopoly' && (
        <>
          <p className="hint">Welke grondstof wil je van iedereen hebben?</p>
          <ResourceButtons onPick={(resource) => dispatch(me, { type: 'playMonopoly', resource }) && setPicking(null)} />
        </>
      )}
      {picking === 'yearOfPlenty' && (
        <>
          <p className="hint">
            Kies 2 grondstoffen uit de bank{plenty.length === 1 ? ` (gekozen: ${RESOURCE_LABEL[plenty[0]!]})` : ''}.
          </p>
          <ResourceButtons
            disabled={(r) => view.bank[r] < (plenty[0] === r ? 2 : 1)}
            onPick={(r) => {
              if (plenty.length === 0) return setPlenty([r]);
              if (dispatch(me, { type: 'playYearOfPlenty', resources: [plenty[0]!, r] })) setPicking(null);
              setPlenty([]);
            }}
          />
        </>
      )}
    </div>
  );
}

function BankTrade({ view, me, dispatch }: ActionPanelProps) {
  const [give, setGive] = useState<Resource | ''>('');
  const [receive, setReceive] = useState<Resource | ''>('');
  const own = view.me;
  if (!own) return null;
  const ratios = own.tradeRatios;
  const giveOptions = RESOURCES.filter((r) => own.hand[r] >= ratios[r]);
  const validGive = give && giveOptions.includes(give) ? give : '';

  return (
    <div className="group">
      <h3>Handel met de bank</h3>
      <p className="muted small">
        Jouw ratio's: {RESOURCES.map((r) => `${RESOURCE_ICON[r]} ${ratios[r]}:1`).join(' · ')}
      </p>
      <div className="trade-row">
        <select aria-label="Geef" value={validGive} onChange={(e) => setGive(e.target.value as Resource)}>
          <option value="">Geef…</option>
          {giveOptions.map((r) => (
            <option key={r} value={r}>
              {ratios[r]}× {RESOURCE_LABEL[r]}
            </option>
          ))}
        </select>
        <span aria-hidden>→</span>
        <select aria-label="Ontvang" value={receive} onChange={(e) => setReceive(e.target.value as Resource)}>
          <option value="">Ontvang…</option>
          {RESOURCES.filter((r) => r !== validGive && view.bank[r] > 0).map((r) => (
            <option key={r} value={r}>
              1× {RESOURCE_LABEL[r]}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!validGive || !receive || validGive === receive}
          onClick={() => {
            if (validGive && receive && dispatch(me, { type: 'bankTrade', give: validGive, receive })) setGive('');
          }}
        >
          Ruil
        </button>
      </div>
    </div>
  );
}

function PlayerTrade({ view, names, me, dispatch }: ActionPanelProps) {
  const [give, setGive] = useState(emptyResources());
  const [receive, setReceive] = useState(emptyResources());
  const others = view.players.map((p) => p.id).filter((id) => id !== me);
  const [targets, setTargets] = useState<PlayerId[]>(others);
  const hand = view.me?.hand ?? emptyResources();
  const valid =
    totalResources(give) > 0 &&
    totalResources(receive) > 0 &&
    targets.length > 0 &&
    RESOURCES.every((r) => give[r] === 0 || receive[r] === 0);

  return (
    <details className="group">
      <summary>
        <h3>Handel met spelers</h3>
      </summary>
      <p className="small">Jij geeft:</p>
      <ResourceStepper value={give} onChange={setGive} max={hand} label="Jij geeft" />
      <p className="small">Jij vraagt:</p>
      <ResourceStepper value={receive} onChange={setReceive} label="Jij vraagt" />
      <div className="button-row targets">
        {others.map((id) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={targets.includes(id)}
              onChange={(e) => setTargets(e.target.checked ? [...targets, id] : targets.filter((t) => t !== id))}
            />{' '}
            {names[id]}
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={!valid}
        onClick={() => {
          if (dispatch(me, { type: 'offerTrade', give, receive, to: targets })) {
            setGive(emptyResources());
            setReceive(emptyResources());
          }
        }}
      >
        Aanbieden
      </button>
    </details>
  );
}

function TradeOfferBox({ view, names, me, dispatch, responders, offer }: ActionPanelProps & { offer: TradeOffer }) {
  const myTurn = me === view.currentPlayer;
  return (
    <div className="group trade-offer">
      <h3>Ruilaanbod</h3>
      <p>
        {names[offer.from]} geeft <strong>{formatResources(offer.give)}</strong> en vraagt{' '}
        <strong>{formatResources(offer.receive)}</strong>.
      </p>
      <ul className="responses">
        {offer.responses.map((r, player) => {
          if (r === null) return null;
          const responder = responders.find((x) => x.player === player);
          return (
            <li key={player}>
              <PlayerDot player={player} /> {names[player]}
              {player === me && !myTurn ? ' (jij)' : ''}:{' '}
              {r === 'pending' && responder && (
                <>
                  <button
                    type="button"
                    disabled={!responder.canAccept}
                    title={responder.canAccept ? undefined : 'Niet genoeg van de gevraagde kaarten'}
                    onClick={() => dispatch(player, { type: 'respondTrade', offerId: offer.id, accept: true })}
                  >
                    Accepteren
                  </button>{' '}
                  <button
                    type="button"
                    onClick={() => dispatch(player, { type: 'respondTrade', offerId: offer.id, accept: false })}
                  >
                    Weigeren
                  </button>
                </>
              )}
              {r === 'pending' && !responder && <span className="muted">denkt na…</span>}
              {r === 'rejected' && <span className="muted">geweigerd</span>}
              {r === 'accepted' && !myTurn && <span>geaccepteerd</span>}
              {r === 'accepted' && myTurn && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => dispatch(me, { type: 'confirmTrade', offerId: offer.id, partner: player })}
                >
                  Ruil met {names[player]}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {myTurn && (
        <button type="button" onClick={() => dispatch(me, { type: 'cancelTrade' })}>
          Aanbod intrekken
        </button>
      )}
    </div>
  );
}

function Discard({ view, me, names, dispatch }: ActionPanelProps) {
  const needed = view.pendingDiscards[me] ?? 0;
  const [cards, setCards] = useState(emptyResources());
  const hand = view.me?.hand ?? emptyResources();
  const waiting = view.pendingDiscards.flatMap((n, pl) => (n > 0 && pl !== me ? [names[pl]] : []));
  return (
    <div className="group">
      <p>
        Er is een 7 gegooid. {names[me]} heeft meer dan {view.config.discardLimit} kaarten en moet er{' '}
        <strong>{needed}</strong> afleggen.
      </p>
      <ResourceStepper value={cards} onChange={setCards} max={hand} label="Afleggen" />
      <button
        type="button"
        className="primary"
        disabled={totalResources(cards) !== needed}
        onClick={() => dispatch(me, { type: 'discard', resources: cards }) && setCards(emptyResources())}
      >
        Leg {totalResources(cards)}/{needed} af
      </button>
      {waiting.length > 0 && <p className="muted small">Ook nog: {waiting.join(', ')}.</p>}
    </div>
  );
}
