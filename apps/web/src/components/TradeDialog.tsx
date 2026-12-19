import { emptyResources, RESOURCES, totalResources, type Action, type PlayerId, type PlayerView, type Resource, type ResourceCount } from '@catan-online/engine';
import { useEffect, useRef, useState } from 'react';
import { formatResources, RESOURCE_LABEL } from '../game/labels';
import { TradeOfferBox, type BotRefusal, type Responder } from './ActionPanel';
import { Avatar } from './Avatar';
import { ResourceBadge } from './BoardIcons';

interface Props {
  view: PlayerView;
  me: PlayerId;
  names: string[];
  legal: Action[];
  dispatch: (player: PlayerId, action: Action) => boolean;
  responders: Responder[];
  onClose: () => void;
  botRefusal?: BotRefusal;
}

type Mode = 'players' | 'bank';

/** "2 hout en 1 erts". */
function listResources(count: Partial<ResourceCount>): string {
  const parts = formatResources(count).split(', ');
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} en ${parts.at(-1)}` : parts[0]!;
}

/**
 * Ruilen in een eigen venster: met spelers (een aanbod, daarna wie wat antwoordt)
 * of met de bank (tegen je beste verhouding, 4:1 of via een haven 3:1 of 2:1).
 */
export function TradeDialog({ view, me, names, legal, dispatch, responders, onClose, botRefusal }: Props) {
  const own = view.me;
  const hand = own?.hand ?? emptyResources();
  const ratios = own?.tradeRatios ?? { wood: 4, brick: 4, wool: 4, grain: 4, ore: 4 };
  const bestRatio = Math.min(...RESOURCES.map((r) => ratios[r]));
  const [mode, setMode] = useState<Mode>('players');
  const [give, setGive] = useState<ResourceCount>(emptyResources);
  const [ask, setAsk] = useState<ResourceCount>(emptyResources);
  const others = view.players.map((p) => p.id).filter((id) => id !== me);
  const [targets, setTargets] = useState<PlayerId[]>(others);
  const offer = view.tradeOffer && view.tradeOffer.from === me ? view.tradeOffer : null;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const reset = () => {
    setGive(emptyResources());
    setAsk(emptyResources());
  };
  const switchMode = (m: Mode) => {
    setMode(m);
    reset();
  };

  // Met de bank ruil je één soort tegen één soort; met spelers stel je zelf een stapeltje samen.
  const bankGive = RESOURCES.find((r) => give[r] > 0);
  const bankAsk = RESOURCES.find((r) => ask[r] > 0);
  const addGive = (r: Resource) => {
    if (mode === 'bank') setGive({ ...emptyResources(), [r]: ratios[r] });
    else setGive({ ...give, [r]: give[r] + 1 });
    if (ask[r] > 0) setAsk({ ...ask, [r]: 0 });
  };
  const addAsk = (r: Resource) => {
    if (mode === 'bank') setAsk({ ...emptyResources(), [r]: 1 });
    else setAsk({ ...ask, [r]: ask[r] + 1 });
    if (give[r] > 0) setGive({ ...give, [r]: 0 });
  };
  const less = (row: ResourceCount, set: (c: ResourceCount) => void, r: Resource) =>
    set({ ...row, [r]: mode === 'bank' ? 0 : Math.max(0, row[r] - 1) });

  const canGive = (r: Resource) => (mode === 'bank' ? hand[r] >= ratios[r] : give[r] < hand[r]);
  const canAsk = (r: Resource) => (mode === 'bank' ? view.bank[r] > 0 && r !== bankGive : true);

  // Niets geven mag: dan is het een vraag ("ik wil een steen") en zeggen de anderen wat ze ervoor willen.
  const request = mode === 'players' && totalResources(give) === 0 && totalResources(ask) > 0;
  const playersValid =
    totalResources(ask) > 0 &&
    targets.length > 0 &&
    RESOURCES.every((r) => give[r] === 0 || (ask[r] === 0 && give[r] <= hand[r])) &&
    // Aanbiedingen staan niet in `legal` (vrije keuze); wel moet het jouw beurt zijn, na het gooien.
    view.phase === 'main' &&
    view.currentPlayer === me;
  const bankValid =
    bankGive !== undefined && bankAsk !== undefined && legal.some((a) => a.type === 'bankTrade' && a.give === bankGive && a.receive === bankAsk);

  const summary =
    totalResources(give) === 0 && totalResources(ask) === 0
      ? mode === 'bank'
        ? 'Tik op wat je aan de bank geeft en wat je ervoor terug wilt.'
        : 'Tik op wat je wilt hebben en wat je ervoor geeft. Geef je niets op, dan vraag je het rond en zeggen de anderen wat ze ervoor willen.'
      : mode === 'bank'
        ? `Jij geeft ${totalResources(give) > 0 ? listResources(give) : '…'} aan de bank en krijgt ${totalResources(ask) > 0 ? listResources(ask) : '…'}.`
        : request
          ? `Jij vraagt ${listResources(ask)}. De anderen zeggen wat ze ervoor willen (of nee); daarna kies jij.`
          : `Jij geeft ${listResources(give)} en vraagt ${totalResources(ask) > 0 ? listResources(ask) : '…'}.`;

  const submit = () => {
    if (mode === 'bank') {
      if (bankValid && dispatch(me, { type: 'bankTrade', give: bankGive!, receive: bankAsk! })) reset();
    } else if (playersValid) {
      const to = targets.length === others.length ? undefined : targets;
      if (dispatch(me, { type: 'offerTrade', give, receive: ask, ...(to ? { to } : {}) })) reset();
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="trade-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog trade-dialog" ref={ref} tabIndex={-1}>
        <div className="dialog-head">
          <h2 id="trade-title">Ruilen</h2>
          <button type="button" onClick={onClose}>
            Sluiten
          </button>
        </div>

        {offer ? (
          <TradeOfferBox
            view={view}
            names={names}
            me={me}
            legal={legal}
            dispatch={dispatch}
            responders={responders}
            offer={offer}
            botRefusal={botRefusal}
          />
        ) : (
          <>
            <div className="seg wide" role="group" aria-label="Met wie ruil je?">
              <button type="button" aria-pressed={mode === 'players'} onClick={() => switchMode('players')}>
                Met spelers
              </button>
              <button type="button" aria-pressed={mode === 'bank'} onClick={() => switchMode('bank')}>
                Met de bank ({bestRatio}:1)
              </button>
            </div>

            <TradeRow
              title="Jij geeft"
              row={give}
              can={canGive}
              onAdd={addGive}
              onLess={(r) => less(give, setGive, r)}
              note={mode === 'bank' ? (r) => `${ratios[r]}:1` : undefined}
            />
            <TradeRow
              title={mode === 'bank' ? 'Jij krijgt' : 'Jij vraagt'}
              row={ask}
              can={canAsk}
              onAdd={addAsk}
              onLess={(r) => less(ask, setAsk, r)}
            />

            {mode === 'players' && others.length > 1 && (
              <div className="trade-targets" role="group" aria-label="Aan wie">
                <span className="muted small">Aan:</span>
                {others.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="target-pill"
                    aria-pressed={targets.includes(id)}
                    onClick={() => setTargets(targets.includes(id) ? targets.filter((t) => t !== id) : [...targets, id])}
                  >
                    <Avatar player={id} name={names[id] ?? ''} size={22} />
                    {names[id]}
                  </button>
                ))}
              </div>
            )}

            <p className="trade-summary" aria-live="polite">
              {summary}
            </p>
            <button type="button" className="primary big" disabled={mode === 'bank' ? !bankValid : !playersValid} onClick={submit}>
              {mode === 'bank' ? 'Ruil met de bank' : request ? 'Vraag rond' : 'Aanbieden'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function TradeRow(props: {
  title: string;
  row: ResourceCount;
  can: (r: Resource) => boolean;
  onAdd: (r: Resource) => void;
  onLess: (r: Resource) => void;
  note?: (r: Resource) => string;
}) {
  return (
    <div className="trade-row" role="group" aria-label={props.title}>
      <span className="trade-row-title">{props.title}</span>
      <div className="trade-cards">
        {RESOURCES.map((r) => {
          const n = props.row[r];
          const enabled = props.can(r);
          return (
            <div key={r} className={`trade-card${!enabled && n === 0 ? ' off' : ''}`}>
              <button
                type="button"
                className={`card-face card-${r}`}
                disabled={!enabled}
                onClick={() => props.onAdd(r)}
                aria-label={`${RESOURCE_LABEL[r]}: ${props.title.toLowerCase()} er één bij (nu ${n})`}
              >
                <ResourceBadge resource={r} size={34} />
                {n > 0 && (
                  <span className="card-count" aria-hidden>
                    {n}
                  </span>
                )}
              </button>
              <span className="trade-card-label">
                {RESOURCE_LABEL[r]}
                {props.note && <span className="muted"> · {props.note(r)}</span>}
              </span>
              <button type="button" className="trade-less" disabled={n === 0} onClick={() => props.onLess(r)} aria-label={`${RESOURCE_LABEL[r]}: één minder`}>
                −
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
