import {
  emptyResources,
  hasResources,
  isTradeRequest,
  nearWinCutoffFor,
  type BotLevel,
  RESOURCES,
  totalResources,
  type Action,
  type PlayerId,
  type PlayerView,
  type Resource,
  type ResourceCount,
  type TradeOffer,
} from '@catan-online/engine';
import { useState, type ReactNode } from 'react';
import { floatStyle } from '../game/floatLayout';
import { DEV_CARD_LABEL, formatResources, RESOURCE_LABEL } from '../game/labels';
import type { BuildMode } from '../game/turnStatus';
import { useFloatingPanel } from '../game/useFloatingPanel';
import { Avatar } from './Avatar';
import { ResourceButtons, ResourceStepper } from './ResourcePicker';

export type { BuildMode };

/** Welke spelers bots zijn en op welk niveau ze spelen (voor de uitleg bij hun nee). */
export interface BotRefusal {
  bots: boolean[];
  level: BotLevel;
}

/**
 * Waarom een bot nee zei, als dat is omdat de aanbieder bijna wint (bots ruilen dan nooit): "Nee: je staat bijna te
 * winnen". `null` als het om iets anders kan gaan (of het geen bot is).
 */
export function refusalNote(view: PlayerView, offer: TradeOffer, player: PlayerId, me: PlayerId, names: string[], refusal?: BotRefusal): string | null {
  if (!refusal?.bots[player] || offer.responses[player] !== 'rejected') return null;
  const cutoff = nearWinCutoffFor(refusal.level, view.config.victoryPointsToWin);
  const points = view.players[offer.from]?.publicPoints ?? 0;
  if (cutoff === null || points < cutoff) return null;
  return offer.from === me ? 'Nee: je staat bijna te winnen' : `Nee: ${names[offer.from] ?? 'de aanbieder'} staat bijna te winnen`;
}

/** Voor wie een tegenbod deed dat de aanbieder afwees: het voorstel staat nog, wat nu? */
export function declinedNote(offer: TradeOffer, names: string[], request = isTradeRequest(offer)): string {
  const from = names[offer.from] ?? 'De aanbieder';
  return request
    ? `${from} wil je bod niet. De vraag staat nog: doe een ander bod of zeg nee.`
    : `${from} wil je tegenbod niet. Het voorstel staat nog: accepteer het, weiger, of doe een ander tegenbod.`;
}

/** Een speler voor wie dit scherm op een ruilaanbod mag reageren. */
export interface Responder {
  player: PlayerId;
  canAccept: boolean;
  /** Wat deze speler mist om het aanbod te kunnen accepteren (leeg of weggelaten: niets). */
  missing?: Partial<ResourceCount>;
}

/** Wat er van `need` ontbreekt in `hand`, per grondstof (alleen wat echt ontbreekt). */
export function missingCards(hand: ResourceCount, need: Partial<ResourceCount>): Partial<ResourceCount> {
  const out: Partial<ResourceCount> = {};
  for (const r of RESOURCES) {
    const short = (need[r] ?? 0) - hand[r];
    if (short > 0) out[r] = short;
  }
  return out;
}

/** "1 graan", "1 graan en 2 hout", "1 hout, 1 wol en 2 erts". */
export function resourceList(count: Partial<ResourceCount>): string {
  const parts = formatResources(count).split(', ');
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} en ${parts.at(-1)}` : parts[0]!;
}

/** Onder een grijze knop: waarom het niet kan ("Je mist 1 graan"), zodat je niet blijft tikken. */
function Missing({ who, missing }: { who: string; missing?: Partial<ResourceCount> }) {
  if (!missing || !RESOURCES.some((r) => (missing[r] ?? 0) > 0)) return null;
  return (
    <p className="trade-missing">
      {who} mist {resourceList(missing)}
    </p>
  );
}

/** Ontwikkelingskaart waarvoor je nog een grondstof kiest. */
export type DevPick = 'monopoly' | 'yearOfPlenty' | null;

export interface ActionSheetProps {
  view: PlayerView;
  /** De speler achter dit scherm (hot seat: wie nu moet handelen). */
  me: PlayerId;
  names: string[];
  legal: Action[];
  dispatch: (player: PlayerId, action: Action) => boolean;
  responders: Responder[];
  devPick: DevPick;
  setDevPick: (pick: DevPick) => void;
  /** Het ruilvenster is open: daar staat je eigen aanbod al. */
  tradeOpen: boolean;
  /** Wie een bot is (per speler) en op welk niveau: zegt een bot nee omdat de aanbieder bijna wint, dan staat dat erbij. */
  botRefusal?: BotRefusal;
  /**
   * Groot scherm: een smal paneel dat rechts naast het bord zweeft, zoals de chat. Te verslepen aan de
   * greep bovenaan en breder of smaller te maken aan de hoek rechtsonder; plek en breedte worden onthouden.
   */
  floating?: boolean;
}

const SHEET_LAYOUT_KEY = 'eiland.sheetLayout';

/**
 * Kaart boven het dock voor keuzes die niet op het bord of in het dock passen:
 * afleggen bij een 7, stelen, een ontwikkelingskaart afmaken en ruilaanbiedingen.
 * Niets te kiezen: niets te zien.
 */
export function ActionSheet(props: ActionSheetProps) {
  const { view, me, names, legal, dispatch, responders, devPick, setDevPick, tradeOpen, floating = false } = props;
  const float = useFloatingPanel(SHEET_LAYOUT_KEY, { floating, sizeHeight: false });
  const offer = view.tradeOffer;
  const parts: ReactNode[] = [];

  if ((view.pendingDiscards[me] ?? 0) > 0) parts.push(<Discard key={`discard-${me}`} {...props} />);

  if (view.phase === 'steal' && view.currentPlayer === me) {
    parts.push(
      <div key="steal" className="sheet-block">
        <h3>Van wie steel je een kaart?</h3>
        <div className="sheet-choices">
          {legal.flatMap((a) =>
            a.type === 'steal'
              ? [
                  <button key={a.victim} type="button" className="choice" onClick={() => dispatch(me, a)}>
                    <Avatar player={a.victim} name={names[a.victim] ?? ''} size={30} />
                    <span>
                      <strong>{names[a.victim]}</strong>
                      <span className="muted small"> · {view.players[a.victim]!.resourceCount} kaarten</span>
                    </span>
                  </button>,
                ]
              : [],
          )}
        </div>
      </div>,
    );
  }

  if (devPick) parts.push(<DevPicker key="dev" view={view} me={me} dispatch={dispatch} pick={devPick} onDone={() => setDevPick(null)} />);

  if (offer) {
    const mineOffer = offer.from === me && view.currentPlayer === me;
    const involved = mineOffer ? !tradeOpen : responders.length > 0 || offer.responses[me] !== null;
    if (involved) parts.push(<TradeOfferBox key={`offer-${offer.id}`} {...props} offer={offer} />);
  }

  if (parts.length === 0) return null;
  if (!floating) {
    return (
      <section className="sheet panel" aria-label="Keuzes" id="acties">
        {parts}
      </section>
    );
  }
  const classes = ['sheet', 'panel', 'floating', float.placed && 'placed', float.dragging && `dragging ${float.dragging}`];
  return (
    <section
      ref={float.ref}
      className={classes.filter(Boolean).join(' ')}
      style={float.placed ? { ...floatStyle(float.layout!), right: 'auto', bottom: 'auto' } : undefined}
      aria-label="Keuzes"
      id="acties"
    >
      <button
        type="button"
        className="sheet-move"
        aria-label="Keuzes verplaatsen"
        title="Versleep dit paneel (of gebruik de pijltjestoetsen)"
        {...float.handle('move')}
      >
        <svg viewBox="0 0 22 8" width="22" height="8" aria-hidden>
          {[2, 8, 14, 20].flatMap((x) => [2, 6].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
        </svg>
      </button>
      {float.placed && (
        <button type="button" className="sheet-reset" onClick={float.reset} aria-label="Keuzes terug op hun plek" title="Terug op zijn plek">
          ↺
        </button>
      )}
      {parts}
      <button
        type="button"
        className="sheet-resize"
        aria-label="Keuzes breder of smaller maken"
        title="Sleep om dit paneel breder of smaller te maken (of gebruik de pijltjestoetsen)"
        {...float.handle('resize')}
      >
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
          <path d="M11 3 3 11M11 7 7 11" />
        </svg>
      </button>
    </section>
  );
}

/** Monopolie (één grondstof) of Uitvinding (twee grondstoffen uit de bank) afmaken. */
function DevPicker({
  view,
  me,
  dispatch,
  pick,
  onDone,
}: {
  view: PlayerView;
  me: PlayerId;
  dispatch: ActionSheetProps['dispatch'];
  pick: Exclude<DevPick, null>;
  onDone: () => void;
}) {
  const [plenty, setPlenty] = useState<Resource[]>([]);
  return (
    <div className="sheet-block">
      <div className="sheet-head">
        <h3>{DEV_CARD_LABEL[pick]}</h3>
        <button type="button" className="quiet" onClick={onDone}>
          Annuleren
        </button>
      </div>
      {pick === 'monopoly' ? (
        <>
          <p className="muted small">Welke grondstof wil je van iedereen hebben?</p>
          <ResourceButtons onPick={(resource) => dispatch(me, { type: 'playMonopoly', resource }) && onDone()} />
        </>
      ) : (
        <>
          <p className="muted small">
            Kies 2 grondstoffen uit de bank{plenty.length === 1 ? ` (gekozen: ${RESOURCE_LABEL[plenty[0]!]})` : ''}.
          </p>
          <ResourceButtons
            disabled={(r) => view.bank[r] < (plenty[0] === r ? 2 : 1)}
            onPick={(r) => {
              if (plenty.length === 0) return setPlenty([r]);
              if (dispatch(me, { type: 'playYearOfPlenty', resources: [plenty[0]!, r] })) onDone();
              setPlenty([]);
            }}
          />
        </>
      )}
    </div>
  );
}

const RESPONSE_LABEL = { pending: 'denkt na…', rejected: 'weigert', accepted: 'accepteert', countered: 'doet een tegenbod' } as const;
/** Bij een vraag ("ik wil een steen") is een tegenbod gewoon een bod. */
const REQUEST_LABEL = { pending: 'denkt na…', rejected: 'ruilt niet', accepted: 'accepteert', countered: 'doet een bod' } as const;

/** Een lopend ruilaanbod: wie wat antwoordt, en (als het mag) zelf antwoorden of de ruil afmaken. */
export function TradeOfferBox({
  view,
  names,
  me,
  legal,
  dispatch,
  responders,
  offer,
  botRefusal,
}: Pick<ActionSheetProps, 'view' | 'names' | 'me' | 'legal' | 'dispatch' | 'responders' | 'botRefusal'> & { offer: TradeOffer }) {
  const myTurn = me === view.currentPlayer;
  const [countering, setCountering] = useState<PlayerId | null>(null);
  // Een vraag: niets aangeboden; wie het heeft zegt wat die ervoor wil, de vrager kiest.
  const request = isTradeRequest(offer);
  const labels = request ? REQUEST_LABEL : RESPONSE_LABEL;
  return (
    <div className={`sheet-block trade-offer${request ? ' trade-request' : ''}`}>
      <h3>{request ? (myTurn ? 'Jouw vraag' : `Vraag van ${names[offer.from]}`) : myTurn ? 'Jouw ruilvoorstel' : `Ruilvoorstel van ${names[offer.from]}`}</h3>
      {request ? (
        <p className="trade-terms">
          {myTurn ? 'Jij vraagt' : `${names[offer.from]} vraagt`} <strong>{formatResources(offer.receive)}</strong>.{' '}
          {myTurn ? 'Wie het heeft, zegt wat die ervoor wil; daarna kies jij.' : 'Wat wil je ervoor?'}
        </p>
      ) : (
        <p className="trade-terms">
          {myTurn ? 'Jij geeft' : `${names[offer.from]} geeft`} <strong>{formatResources(offer.give)}</strong> en vraagt{' '}
          <strong>{formatResources(offer.receive)}</strong>.
        </p>
      )}
      <ul className="responses">
        {offer.responses.map((r, player) => {
          if (r === null) return null;
          const responder = responders.find((x) => x.player === player);
          const counter = r === 'countered' ? offer.counters?.[player] : null;
          const canConfirm = legal.some((a) => a.type === 'confirmTrade' && a.partner === player);
          return (
            <li key={player} className="response">
              <div className="response-row">
                <Avatar player={player} name={names[player] ?? ''} size={30} />
                <strong>
                  {names[player]}
                  {player === me && !myTurn ? ' (jij)' : ''}
                </strong>
                {!(r === 'pending' && responder) && (
                  <span className="muted">{refusalNote(view, offer, player, me, names, botRefusal) ?? labels[r]}</span>
                )}
                {r === 'accepted' && myTurn && (
                  <button
                    type="button"
                    className="confirm"
                    onClick={() => dispatch(me, { type: 'confirmTrade', offerId: offer.id, partner: player })}
                  >
                    Ruil met {names[player]}
                  </button>
                )}
              </div>
              {r === 'pending' && responder && offer.declined?.[player] && (
                <p className="trade-declined">{declinedNote(offer, names, request)}</p>
              )}
              {r === 'pending' && responder && request && (
                <RequestReply
                  offer={offer}
                  hand={player === view.me?.id ? view.me.hand : undefined}
                  onSend={(give, receive) => dispatch(player, { type: 'counterTrade', offerId: offer.id, give, receive })}
                  onReject={() => dispatch(player, { type: 'respondTrade', offerId: offer.id, accept: false })}
                />
              )}
              {r === 'pending' && responder && !request && (
                <div className="response-actions">
                  <button
                    type="button"
                    className="confirm"
                    disabled={!responder.canAccept}
                    title={responder.canAccept ? undefined : 'Niet genoeg van de gevraagde kaarten'}
                    onClick={() => dispatch(player, { type: 'respondTrade', offerId: offer.id, accept: true })}
                  >
                    Accepteren
                  </button>
                  <button type="button" onClick={() => dispatch(player, { type: 'respondTrade', offerId: offer.id, accept: false })}>
                    Weigeren
                  </button>
                  <button
                    type="button"
                    aria-pressed={countering === player}
                    onClick={() => setCountering(countering === player ? null : player)}
                  >
                    Tegenbod…
                  </button>
                  {!responder.canAccept && <Missing who={player === me ? 'Je' : (names[player] ?? 'Deze speler')} missing={responder.missing} />}
                </div>
              )}
              {counter && (
                <div className="counter-offer">
                  {request ? (
                    <span>
                      Wil <strong>{formatResources(counter.receive)}</strong> voor <strong>{formatResources(counter.give)}</strong>.
                    </span>
                  ) : (
                    <span>
                      Tegenbod: geeft <strong>{formatResources(counter.give)}</strong>, wil <strong>{formatResources(counter.receive)}</strong>.
                    </span>
                  )}
                  {myTurn && (
                    <div className="counter-actions">
                      <button
                        type="button"
                        className="confirm"
                        disabled={!canConfirm}
                        title={canConfirm ? undefined : 'Je hebt de gevraagde kaarten niet'}
                        onClick={() => dispatch(me, { type: 'confirmTrade', offerId: offer.id, partner: player })}
                      >
                        {request ? `Ruil met ${names[player]}` : `Akkoord: ruil met ${names[player]}`}
                      </button>
                      <button
                        type="button"
                        aria-label={`Nee tegen het ${request ? 'bod' : 'tegenbod'} van ${names[player]}`}
                        title={`Je ${request ? 'vraag' : 'voorstel'} blijft staan; ${names[player]} kan er alsnog op ingaan.`}
                        onClick={() => dispatch(me, { type: 'declineCounter', offerId: offer.id, partner: player })}
                      >
                        Nee
                      </button>
                    </div>
                  )}
                  {myTurn && !canConfirm && view.me && <Missing who="Je" missing={missingCards(view.me.hand, counter.receive)} />}
                </div>
              )}
              {countering === player && r === 'pending' && (
                <CounterEditor
                  offer={offer}
                  hand={player === view.me?.id ? view.me.hand : undefined}
                  onCancel={() => setCountering(null)}
                  onSend={(give, receive) => {
                    if (dispatch(player, { type: 'counterTrade', offerId: offer.id, give, receive })) setCountering(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      {myTurn && (
        <button type="button" className="withdraw" onClick={() => dispatch(me, { type: 'cancelTrade' })}>
          {request ? 'Vraag intrekken' : 'Aanbod intrekken'}
        </button>
      )}
    </div>
  );
}

/**
 * Antwoord op een vraag ("ik wil een steen"): zeg wat je ervoor wilt hebben, of nee. Wat je geeft staat al klaar
 * (wat er gevraagd wordt); heb je dat niet, dan kun je ook iets anders aanbieden.
 */
function RequestReply({
  offer,
  hand,
  onSend,
  onReject,
}: {
  offer: TradeOffer;
  /** Je eigen hand (als die bekend is) als maximum voor wat je geeft. */
  hand?: ResourceCount;
  onSend: (give: ResourceCount, receive: ResourceCount) => void;
  onReject: () => void;
}) {
  const [give, setGive] = useState<ResourceCount>(() => ({ ...offer.receive }));
  const [receive, setReceive] = useState<ResourceCount>(emptyResources);
  const lacks = hand !== undefined && !hasResources(hand, offer.receive);
  const valid =
    totalResources(give) > 0 &&
    totalResources(receive) > 0 &&
    RESOURCES.every((r) => give[r] === 0 || receive[r] === 0) &&
    (!hand || RESOURCES.every((r) => give[r] <= hand[r]));
  return (
    <div className="counter-editor request-reply">
      <p className="small">Jij wilt ervoor:</p>
      <ResourceStepper value={receive} onChange={setReceive} label="Jij wilt ervoor" />
      <p className="small">
        Jij geeft{lacks ? ` (je hebt geen ${formatResources(offer.receive)}, maar je kunt iets anders bieden)` : ''}:
      </p>
      <ResourceStepper value={give} onChange={setGive} max={hand} label="Jij geeft" />
      <div className="button-row">
        <button type="button" className="primary" disabled={!valid} onClick={() => onSend(give, receive)}>
          {valid ? `Bied ${formatResources(give)} voor ${formatResources(receive)}` : 'Kies wat je ervoor wilt'}
        </button>
        <button type="button" onClick={onReject}>
          Nee, ruil niet
        </button>
      </div>
    </div>
  );
}

/** Andere voorwaarden voorstellen. Begint met het omgekeerde van het aanbod, zodat je alleen hoeft bij te stellen. */
function CounterEditor({
  offer,
  hand,
  onSend,
  onCancel,
}: {
  offer: TradeOffer;
  /** Je eigen hand (als die bekend is) als maximum voor wat je geeft. */
  hand?: ResourceCount;
  onSend: (give: ResourceCount, receive: ResourceCount) => void;
  onCancel: () => void;
}) {
  const [give, setGive] = useState<ResourceCount>(() => ({ ...offer.receive }));
  const [receive, setReceive] = useState<ResourceCount>(() => ({ ...offer.give }));
  const valid =
    totalResources(give) > 0 &&
    totalResources(receive) > 0 &&
    RESOURCES.every((r) => give[r] === 0 || receive[r] === 0) &&
    (!hand || RESOURCES.every((r) => give[r] <= hand[r]));
  return (
    <div className="counter-editor">
      <p className="small">Jij geeft:</p>
      <ResourceStepper value={give} onChange={setGive} max={hand} label="Tegenbod: jij geeft" />
      <p className="small">Jij wilt:</p>
      <ResourceStepper value={receive} onChange={setReceive} label="Tegenbod: jij wilt" />
      <div className="button-row">
        <button type="button" className="primary" disabled={!valid} onClick={() => onSend(give, receive)}>
          Stuur tegenbod
        </button>
        <button type="button" onClick={onCancel}>
          Annuleren
        </button>
      </div>
    </div>
  );
}

function Discard({ view, me, names, dispatch }: ActionSheetProps) {
  const needed = view.pendingDiscards[me] ?? 0;
  const [cards, setCards] = useState(emptyResources());
  const hand = view.me?.hand ?? emptyResources();
  const waiting = view.pendingDiscards.flatMap((n, pl) => (n > 0 && pl !== me ? [names[pl]] : []));
  return (
    <div className="sheet-block">
      <h3>Er is een 7 gegooid</h3>
      <p className="small">
        {names[me]} heeft meer dan {view.config.discardLimit} kaarten en moet er <strong>{needed}</strong> afleggen.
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
