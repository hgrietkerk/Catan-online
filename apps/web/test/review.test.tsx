import {
  chooseBotAction,
  createGame,
  createRandom,
  reviewGame,
  simulateGame,
  viewFor,
  type GameEvent,
  type LoggedAction,
  type PlayerReview,
} from '@catan-online/engine';
import type { ClientMessage, ServerMessage } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewDialog } from '../src/components/ReviewDialog';
import { WinnerDialog } from '../src/components/WinnerDialog';
import { computeStats } from '../src/game/stats';
import { signedCards, turnLabel } from '../src/game/review';
import { newHotseatGame } from '../src/game/useHotseatGame';
import { OnlineClient, type OnlineSnapshot } from '../src/online/client';

const names = ['Anna', 'Bram', 'Cem'];

/** Een echt (gesimuleerd) spel met logboek, zoals de app het bewaart. */
function playedGame() {
  const initial = createGame({ playerCount: 3, seed: 'terugblik' });
  const log: LoggedAction[] = [];
  const events: GameEvent[] = [];
  const { state } = simulateGame(initial, createRandom(11), {
    bots: chooseBotAction,
    onStep: ({ player, action, events: e }) => {
      log.push({ player, action });
      events.push(...e);
    },
  });
  return { initial, log, events, state, review: reviewGame(initial, log, names)! };
}

const game = playedGame();

describe('teksten', () => {
  it('beurt en kaarten met een echt minteken', () => {
    expect(turnLabel(0)).toBe('Opbouw');
    expect(turnLabel(12)).toBe('Beurt 12');
    expect(signedCards(3)).toBe('+3');
    expect(signedCards(-4)).toBe('−4');
    expect(signedCards(0)).toBe('0');
  });
});

describe('ReviewDialog', () => {
  const render = (props: Partial<Parameters<typeof ReviewDialog>[0]> = {}) =>
    renderToStaticMarkup(<ReviewDialog state={{ status: 'loading' }} names={names} onClose={() => {}} {...props} />);

  it('wacht en meldt wanneer er geen terugblik is', () => {
    const loading = render();
    expect(loading).toContain('aria-label="Terugblik sluiten"');
    expect(loading).toContain('De ultra-bot speelt het spel na…');
    const none = render({ state: { status: 'unavailable' } });
    expect(none).toContain('geen terugblik beschikbaar');
    expect(none).not.toContain('role="tablist"');
  });

  it('toont oordeel, pech, eigen keuzes en het geluk aan tafel', () => {
    expect(game.state.phase).toBe('gameOver');
    const luck = game.review.players.map((p) => p.luck);
    const html = render({ state: { status: 'ready', players: game.review.players, luck }, initial: 1 });
    const bram = game.review.players[1]!;
    // Aan één scherm: voor iedereen een tabblad; de gekozen speler staat open.
    expect(html).toContain('role="tablist"');
    expect(html.match(/role="tab"/g)).toHaveLength(3);
    expect(html).toMatch(/aria-selected="true"[^>]*>Bram</);
    expect(html).toContain(`<p class="review-headline">${bram.headline}</p>`);
    expect(html).toContain('<h3>Pech en geluk</h3>');
    expect(html).toContain('<h3>Eigen keuzes</h3>');
    expect(html).toContain('<h3>Geluk aan tafel</h3>');
    expect(html).toContain('Dobbelstenen:');
    for (const item of bram.choiceItems) expect(html).toContain(item.title);
    expect(html.match(/<li class="review-item/g)!.length).toBe(bram.luckItems.length + bram.choiceItems.length);
    for (const n of luck) expect(html).toContain(`<span class="review-cards">${signedCards(n)}</span>`);
    expect(html).not.toMatch(/NaN|undefined|−0\b/);
  });

  it('online: alleen je eigen terugblik, zonder tabbladen', () => {
    const own: PlayerReview = {
      ...game.review.players[0]!,
      choiceItems: [
        { kind: 'city', turn: 14, title: 'Stad laten liggen', detail: 'Je kon in beurt 14 een stad bouwen.', cards: -5 },
      ],
    };
    const html = render({ state: { status: 'ready', players: [own], luck: [2, -3, 1] }, initial: 0 });
    expect(html).not.toContain('role="tablist"');
    expect(html).toContain('<span class="review-turn">Beurt 14</span>');
    expect(html).toContain('<strong>Stad laten liggen</strong>');
    expect(html).toContain('−5<span class="visually-hidden"> kaarten</span>');
    const clean = render({ state: { status: 'ready', players: [{ ...own, choiceItems: [] }], luck: [0] } });
    expect(clean).toContain('Geen duidelijke fouten gevonden');
    // Eén speler: geen tafel om mee te vergelijken.
    expect(clean).not.toContain('Geluk aan tafel');
  });
});

describe('WinnerDialog', () => {
  it('heeft een knop naar de terugblik als die er kan zijn', () => {
    const props = {
      view: viewFor(game.state, null),
      names,
      me: null,
      stats: computeStats(game.events, 3),
      awards: [],
      actions: null,
      onViewBoard: () => {},
    };
    expect(renderToStaticMarkup(<WinnerDialog {...props} onReview={() => {}} />)).toContain('Terugblik: pech of eigen keuzes?');
    expect(renderToStaticMarkup(<WinnerDialog {...props} />)).not.toContain('Terugblik');
  });

  it('is bovenin te sluiten, ook als de knoppen onderaan op een telefoon buiten beeld vallen', () => {
    const props = { view: viewFor(game.state, null), names, me: null, stats: computeStats(game.events, 3), awards: [], actions: null, onViewBoard: () => {} };
    const html = renderToStaticMarkup(<WinnerDialog {...props} />);
    expect(html).toMatch(/<div class="winner-top"><span class="stamp">SPEL VOORBIJ<\/span><button type="button" class="winner-close"[^>]*>Sluiten<\/button>/);
    expect(html).toContain('Eerst het bord bekijken');
  });
});

describe('aan één scherm', () => {
  it('een nieuw spel bewaart de beginstand en een leeg logboek', () => {
    const fresh = newHotseatGame(names, 'begin');
    expect(fresh.initial).toBe(fresh.state);
    expect(fresh.log).toEqual([]);
  });
});

describe('OnlineClient', () => {
  /** Nep-socket: wat de client stuurt komt in `sent`, wat de server zegt gaat via `serve`. */
  class FakeSocket {
    static OPEN = 1;
    static last: FakeSocket;
    readyState = 1;
    sent: ClientMessage[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    constructor() {
      FakeSocket.last = this;
    }
    send(data: string) {
      this.sent.push(JSON.parse(data) as ClientMessage);
    }
    close() {}
    serve(msg: ServerMessage) {
      this.onmessage?.({ data: JSON.stringify(msg) });
    }
  }

  afterEach(() => vi.unstubAllGlobals());

  it('vraagt de terugblik één keer op en onthoudt hem', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    let snapshot: OnlineSnapshot | null = null;
    const client = new OnlineClient({ kind: 'create', name: 'Anna' }, (s) => (snapshot = s), 'ws://test');
    const ws = FakeSocket.last;
    ws.onopen?.();
    client.requestReview();
    expect(snapshot!.review).toEqual({ status: 'loading' });
    expect(ws.sent.filter((m) => m.type === 'review')).toHaveLength(1);

    const own = game.review.players[0]!;
    ws.serve({ type: 'review', review: own, luck: [1, 2, 3] });
    expect(snapshot!.review).toEqual({ status: 'ready', players: [own], luck: [1, 2, 3] });
    client.requestReview();
    expect(ws.sent.filter((m) => m.type === 'review')).toHaveLength(1);
    client.dispose();
  });

  it('geen terugblik (oud spel of toeschouwer): dat zegt het scherm dan', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    let snapshot: OnlineSnapshot | null = null;
    const client = new OnlineClient({ kind: 'create', name: 'Anna' }, (s) => (snapshot = s), 'ws://test');
    FakeSocket.last.onopen?.();
    client.requestReview();
    FakeSocket.last.serve({ type: 'review', review: null, luck: [] });
    expect(snapshot!.review).toEqual({ status: 'unavailable' });
    client.requestReview();
    FakeSocket.last.serve({ type: 'error', code: 'SPECTATOR', message: 'Alleen voor spelers.' });
    expect(snapshot!.review).toEqual({ status: 'unavailable' });
    client.dispose();
  });
});
