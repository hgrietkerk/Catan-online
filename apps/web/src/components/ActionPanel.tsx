import {
  COSTS,
  emptyResources,
  RESOURCES,
  stealCandidates,
  totalResources,
  tradeRatio,
  type Action,
  type GameState,
  type PlayerId,
  type Resource,
  type ResourceCount,
} from '@catan-online/engine';
import { useState } from 'react';
import { DEV_CARD_HELP, DEV_CARD_LABEL, formatResources, PHASE_LABEL, RESOURCE_ICON, RESOURCE_LABEL } from '../game/labels';
import { has, PlayerDot } from './Panels';
import { ResourceButtons, ResourceStepper } from './ResourcePicker';

export type BuildMode = 'road' | 'settlement' | 'city' | null;

interface Props {
  state: GameState;
  names: string[];
  actor: PlayerId;
  legal: Action[];
  dispatch: (player: PlayerId, action: Action) => boolean;
  mode: BuildMode;
  setMode: (mode: BuildMode) => void;
}

const costText = (cost: Partial<ResourceCount>) =>
  RESOURCES.filter((r) => cost[r]).map((r) => `${cost[r]}${RESOURCE_ICON[r]}`).join(' ');

export function ActionPanel(props: Props) {
  const { state, names, actor, dispatch } = props;

  return (
    <section className="actions" aria-label="Acties">
      <h2>
        <PlayerDot player={actor} /> {names[actor]} — {PHASE_LABEL[state.phase]}
      </h2>
      {state.dice && state.phase !== 'roll' && (
        <p className="dice" aria-label={`Worp ${state.dice[0]} en ${state.dice[1]}`}>
          <span className="die">{state.dice[0]}</span>
          <span className="die">{state.dice[1]}</span>
          <span className="muted">= {state.dice[0] + state.dice[1]}</span>
        </p>
      )}
      <PhaseBody {...props} />
      {state.phase === 'main' && (
        <button type="button" className="primary end-turn" onClick={() => dispatch(actor, { type: 'endTurn' })}>
          Beurt beëindigen
        </button>
      )}
    </section>
  );
}

function PhaseBody(p: Props) {
  const { state, names, actor, dispatch } = p;
  switch (state.phase) {
    case 'setupSettlement':
      return <p className="hint">Klik op een gemarkeerd hoekpunt om je dorp te plaatsen.</p>;
    case 'setupRoad':
      return <p className="hint">Klik op een gemarkeerde rand naast je nieuwe dorp.</p>;
    case 'roll':
      return (
        <>
          <button type="button" className="primary big" onClick={() => dispatch(actor, { type: 'rollDice' })}>
            🎲 Dobbelen
          </button>
          <DevCards {...p} />
        </>
      );
    case 'discard':
      return <Discard key={actor} {...p} />;
    case 'moveRobber':
      return <p className="hint">Klik op de tegel waar de rover naartoe moet.</p>;
    case 'steal':
      return (
        <div className="button-row">
          {stealCandidates(state, state.robber, actor).map((victim) => (
            <button key={victim} type="button" onClick={() => dispatch(actor, { type: 'steal', victim })}>
              <PlayerDot player={victim} /> Steel van {names[victim]} ({totalResources(state.players[victim]!.hand)}{' '}
              kaarten)
            </button>
          ))}
        </div>
      );
    case 'roadBuilding':
      return (
        <p className="hint">
          Klik op een gemarkeerde rand. Nog {state.roadBuildingRemaining} gratis{' '}
          {state.roadBuildingRemaining === 1 ? 'weg' : 'wegen'}.
        </p>
      );
    case 'main':
      return (
        <>
          <Build {...p} />
          <DevCards {...p} />
          <BankTrade {...p} />
          <PlayerTrade {...p} />
        </>
      );
    case 'gameOver':
      return null;
  }
}

function Build({ state, actor, legal, dispatch, mode, setMode }: Props) {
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
          onClick={() => dispatch(actor, { type: 'buyDevCard' })}
          title={`Kosten: ${formatResources(COSTS.devCard)}`}
        >
          Ontwikkelingskaart <span className="cost">{costText(COSTS.devCard)}</span>
        </button>
      </div>
      {mode && <p className="hint">Klik op een gemarkeerde plek op het bord (nogmaals klikken op de knop annuleert).</p>}
      {state.devDeck.length === 0 && <p className="muted small">De stapel ontwikkelingskaarten is op.</p>}
    </div>
  );
}

function DevCards({ state, actor, legal, dispatch }: Props) {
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
                if (type === 'knight') dispatch(actor, { type: 'playKnight' });
                else if (type === 'roadBuilding') dispatch(actor, { type: 'playRoadBuilding' });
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
          <ResourceButtons onPick={(resource) => dispatch(actor, { type: 'playMonopoly', resource }) && setPicking(null)} />
        </>
      )}
      {picking === 'yearOfPlenty' && (
        <>
          <p className="hint">
            Kies 2 grondstoffen uit de bank{plenty.length === 1 ? ` (gekozen: ${RESOURCE_LABEL[plenty[0]!]})` : ''}.
          </p>
          <ResourceButtons
            disabled={(r) => state.bank[r] < (plenty[0] === r ? 2 : 1)}
            onPick={(r) => {
              if (plenty.length === 0) return setPlenty([r]);
              if (dispatch(actor, { type: 'playYearOfPlenty', resources: [plenty[0]!, r] })) setPicking(null);
              setPlenty([]);
            }}
          />
        </>
      )}
    </div>
  );
}

function BankTrade({ state, actor, dispatch }: Props) {
  const hand = state.players[actor]!.hand;
  const ratios = Object.fromEntries(RESOURCES.map((r) => [r, tradeRatio(state, actor, r)])) as Record<Resource, number>;
  const giveOptions = RESOURCES.filter((r) => hand[r] >= ratios[r]);
  const [give, setGive] = useState<Resource | ''>('');
  const [receive, setReceive] = useState<Resource | ''>('');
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
          {RESOURCES.filter((r) => r !== validGive && state.bank[r] > 0).map((r) => (
            <option key={r} value={r}>
              1× {RESOURCE_LABEL[r]}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!validGive || !receive || validGive === receive}
          onClick={() => {
            if (validGive && receive && dispatch(actor, { type: 'bankTrade', give: validGive, receive })) setGive('');
          }}
        >
          Ruil
        </button>
      </div>
    </div>
  );
}

function PlayerTrade({ state, names, actor, dispatch }: Props) {
  const [give, setGive] = useState(emptyResources());
  const [receive, setReceive] = useState(emptyResources());
  const others = state.players.map((p) => p.id).filter((id) => id !== actor);
  const [targets, setTargets] = useState<PlayerId[]>(others);
  const offer = state.tradeOffer;

  if (offer) {
    return (
      <div className="group trade-offer">
        <h3>Open ruilaanbod</h3>
        <p>
          {names[offer.from]} geeft <strong>{formatResources(offer.give)}</strong> en vraagt{' '}
          <strong>{formatResources(offer.receive)}</strong>.
        </p>
        <ul className="responses">
          {offer.responses.map((r, player) => {
            if (r === null) return null;
            const canAccept = RESOURCES.every((res) => state.players[player]!.hand[res] >= offer.receive[res]);
            return (
              <li key={player}>
                <PlayerDot player={player} /> {names[player]}:{' '}
                {r === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={!canAccept}
                      title={canAccept ? undefined : 'Heeft de gevraagde kaarten niet'}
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
                {r === 'rejected' && <span className="muted">geweigerd</span>}
                {r === 'accepted' && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => dispatch(actor, { type: 'confirmTrade', offerId: offer.id, partner: player })}
                  >
                    Ruil met {names[player]}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => dispatch(actor, { type: 'cancelTrade' })}>
          Aanbod intrekken
        </button>
      </div>
    );
  }

  const hand = state.players[actor]!.hand;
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
          if (dispatch(actor, { type: 'offerTrade', give, receive, to: targets })) {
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

function Discard({ state, names, actor, dispatch }: Props) {
  const needed = state.pendingDiscards[actor] ?? 0;
  const [cards, setCards] = useState(emptyResources());
  const waiting = state.pendingDiscards.flatMap((n, p) => (n > 0 && p !== actor ? [names[p]] : []));
  return (
    <div className="group">
      <p>
        Er is een 7 gegooid. {names[actor]} heeft meer dan {state.config.discardLimit} kaarten en moet er{' '}
        <strong>{needed}</strong> afleggen.
      </p>
      <ResourceStepper value={cards} onChange={setCards} max={state.players[actor]!.hand} label="Afleggen" />
      <button
        type="button"
        className="primary"
        disabled={totalResources(cards) !== needed}
        onClick={() => dispatch(actor, { type: 'discard', resources: cards }) && setCards(emptyResources())}
      >
        Leg {totalResources(cards)}/{needed} af
      </button>
      {waiting.length > 0 && <p className="muted small">Daarna nog: {waiting.join(', ')}.</p>}
    </div>
  );
}
