import { readFileSync } from 'node:fs';
import type { MyGame } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findMyGames, myGamesMessage } from '../src/components/Pin';
import { Resume, StartScreen } from '../src/components/StartScreen';
import { MenuRooms, RoomTabs } from '../src/components/RoomSwitch';
import { fetchSeatGames, gameSummary, otherRooms, refreshSeats } from '../src/online/myRooms';
import { loadSessions, rememberSessions, saveSession, setSessionInfo } from '../src/online/session';
import { RoomTitle } from '../src/components/RoomName';

// Eenvoudige localStorage voor de tests (vitest draait hier zonder browser).
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  },
});

const noop = () => {};

const game = (over: Partial<MyGame> = {}): MyGame => ({
  code: 'K7M2P',
  token: 't'.repeat(24),
  status: 'playing',
  name: 'Hans',
  others: ['Anna', 'Bram', 'Bot Bo'],
  yourTurn: false,
  turn: 12,
  at: 0,
  ...over,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mijn spellen ophalen: beginscherm', () => {
  it('onder Nieuwe kamer maken: "Mijn spellen ophalen", met uitleg; geen invoer voor een kamercode', () => {
    const html = renderToStaticMarkup(
      <StartScreen savedHotseat={null} savedSessions={[]} onHotseat={noop} onResumeHotseat={noop} onOnline={noop} />,
    );
    expect(html).toContain('Mijn spellen ophalen');
    expect(html).toContain('Hiermee vind je je spellen terug op een ander apparaat.');
    expect(html.indexOf('Nieuwe kamer maken')).toBeLessThan(html.indexOf('Mijn spellen ophalen'));
    // Meedoen gaat via de gedeelde link: daar zit de code al in.
    expect(html).not.toContain('Kamercode');
    expect(html).not.toContain('doe mee met een code');
    // Onderaan een link naar beheer (het inlogvak met de beheersleutel).
    expect(html).toContain('<a href="/?beheer">Beheer</a></nav>');
  });

  it('per spel: of je aan zet bent, hoe ver het is en met wie', () => {
    expect(gameSummary(game({ yourTurn: true }))).toBe('Jij bent aan zet · beurt 12 · met Anna, Bram en Bot Bo');
    expect(gameSummary(game({ turn: 0, others: ['Anna'] }))).toBe('opbouwronde · met Anna');
    expect(gameSummary(game({ status: 'lobby', turn: null, others: [] }))).toBe('wachtkamer');
  });

  it('meldingen in gewone taal', () => {
    const now = new Date(2026, 11, 4, 12, 30).getTime();
    expect(myGamesMessage({ error: '', reason: 'wrong' }, now)).toBe(
      'Geen lopende spellen gevonden met deze naam en pincode. Gebruik precies de naam waarmee je meespeelt.',
    );
    expect(myGamesMessage({ error: '', reason: 'locked', retryIn: 5 * 60_000 }, now)).toMatch(/^Te vaak een verkeerde pincode\. Je kunt het om .*12:35 weer proberen\.$/);
    expect(myGamesMessage({ error: 'Vul je naam in.', reason: 'invalid' }, now)).toBe('Vul je naam in.');
  });
});

describe('mijn spellen ophalen: server en opslag', () => {
  beforeEach(() => store.clear());

  it('vraagt de server met naam en pincode; bij een netwerkfout een nette melding', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ games: [game()] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await findMyGames('Hans', '1234')).toEqual({ games: [game()] });
    expect(fetch).toHaveBeenCalledWith('/api/mijn-spellen', expect.objectContaining({ method: 'POST', body: '{"name":"Hans","pin":"1234"}' }));

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'x', reason: 'wrong' }), { status: 403 })));
    expect(await findMyGames('Hans', '9999')).toEqual({ error: 'x', reason: 'wrong' });

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await findMyGames('Hans', '1234')).toMatchObject({ reason: 'invalid', error: expect.stringContaining('Geen verbinding') });
  });

  it('opgehaalde spellen komen bovenaan je bewaarde kamers, met het nieuwe token; de rest blijft', () => {
    saveSession({ code: 'AAAAA', token: 'a'.repeat(20) });
    saveSession({ code: 'BBBBB', token: 'oud'.repeat(7) });
    rememberSessions([game({ code: 'BBBBB', token: 'nieuw'.repeat(4) }), game({ code: 'CCCCC', token: 'c'.repeat(20) })]);
    expect(loadSessions().map((s) => [s.code, s.token])).toEqual([
      ['BBBBB', 'nieuw'.repeat(4)],
      ['CCCCC', 'c'.repeat(20)],
      ['AAAAA', 'a'.repeat(20)],
    ]);
  });
});

describe('wisselen tussen je kamers', () => {
  const seat = (code: string) => ({ code, token: `${code}-token-1234567890` });

  it('alleen andere kamers die nog lopen, op volgorde van de code (de knoppen verspringen niet)', () => {
    const seats = [seat('ZZZZZ'), seat('DHA35'), seat('K7M2P'), seat('AAAAA')];
    const games = [game({ code: 'K7M2P', token: seat('K7M2P').token }), game({ code: 'AAAAA', token: seat('AAAAA').token, yourTurn: true }), game({ code: 'DHA35', token: seat('DHA35').token })];
    // ZZZZZ kent de server niet meer; DHA35 is de kamer waar je nu bent.
    expect(otherRooms(seats, games, 'DHA35').map((r) => r.code)).toEqual(['AAAAA', 'K7M2P']);
    // Een ander token voor dezelfde kamer telt niet.
    expect(otherRooms([seat('K7M2P')], [game({ code: 'K7M2P', token: 'iets-anders-1234567' })], null)).toEqual([]);
  });

  it('kopbalk: een knop per kamer, met een stip waar jij aan zet bent', () => {
    const rooms = [
      { ...seat('AAAAA'), game: game({ code: 'AAAAA', yourTurn: true }) },
      { ...seat('K7M2P'), game: game({ code: 'K7M2P', status: 'lobby', turn: null, others: [] }) },
    ];
    const html = renderToStaticMarkup(<RoomTabs rooms={rooms} onSwitch={noop} />);
    expect(html).toContain('aria-label="Je andere kamers"');
    expect(html.split('<button').length - 1).toBe(2);
    expect(html.split('turn-dot').length - 1).toBe(1);
    expect(html).toContain('title="Naar kamer AAAAA: Jij bent aan zet · beurt 12 · met Anna, Bram en Bot Bo"');
    expect(html).toContain('title="Naar kamer K7M2P: wachtkamer"');
    expect(renderToStaticMarkup(<RoomTabs rooms={[]} onSwitch={noop} />)).toBe('');
  });

  it('ook op de telefoon in de kopbalk (niet alleen in het Menu), en nooit helemaal weggedrukt', () => {
    const screen = readFileSync(new URL('../src/components/OnlineScreen.tsx', import.meta.url), 'utf8');
    expect(screen).toContain('barExtra={<RoomTabs rooms={otherRooms}');
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    const rule = css.slice(css.indexOf('.gamebar > .room-tabs {'), css.indexOf('}', css.indexOf('.gamebar > .room-tabs {')));
    expect(rule).toContain('min-width: 5.5rem');
  });

  it('het spel waar je nu zit is gevuld als er andere kamers naast staan, de andere alleen een rand', () => {
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    const start = css.indexOf('.gamebar:has(> .room-tabs) > .room-pill {');
    expect(start).toBeGreaterThan(-1);
    const rule = css.slice(start, css.indexOf('}', start));
    expect(rule).toContain('background: var(--on-wood)');
    expect(rule).toContain('color: var(--text)');
    // Geen geel: dat betekent bij de andere knoppen "jij bent aan zet".
    expect(rule).not.toMatch(/var\(--(turn|title|gold)\)/);
  });

  it('menu (telefoon): dezelfde kamers, met wat erover te zeggen valt', () => {
    const html = renderToStaticMarkup(<MenuRooms rooms={[{ ...seat('AAAAA'), game: game({ code: 'AAAAA', yourTurn: true }) }]} onSwitch={noop} />);
    expect(html).toContain('Andere kamers');
    expect(html).toContain('menu-room your-turn');
    expect(html).toContain('Jij bent aan zet · beurt 12');
  });

  it('vraagt de server met de bewaarde plekken (geen pincode); bij een fout niets', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ games: [game()], gone: ['ZZZZZ'] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    expect(await fetchSeatGames([{ code: 'K7M2P', token: 't'.repeat(24), at: 5 }])).toEqual({ games: [game()], gone: ['ZZZZZ'] });
    expect(fetch).toHaveBeenCalledWith('/api/mijn-spellen', expect.objectContaining({ body: `{"seats":[{"code":"K7M2P","token":"${'t'.repeat(24)}"}]}` }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    expect(await fetchSeatGames([{ code: 'K7M2P', token: 't'.repeat(24) }])).toBeNull();
    // Een oudere server zonder `gone`: dan is er niets verdwenen.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ games: [] }), { status: 200 })));
    expect(await fetchSeatGames([{ code: 'K7M2P', token: 't'.repeat(24) }])).toEqual({ games: [], gone: [] });
  });

  it('vergeet kamers die niet meer bestaan; bij een fout vergeet hij niets', async () => {
    store.clear();
    const seat = (code: string) => ({ code, token: `${code}-token-1234567890` });
    for (const code of ['AAAAA', 'BBBBB', 'CCCCC']) saveSession(seat(code));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('kapot', { status: 500 })));
    expect(await refreshSeats(loadSessions())).toBeNull();
    expect(loadSessions()).toHaveLength(3);
    const running = game({ code: 'AAAAA', token: seat('AAAAA').token });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ games: [running], gone: ['BBBBB'] }), { status: 200 })));
    expect(await refreshSeats(loadSessions())).toEqual([running]);
    // BBBBB is weg; CCCCC (bijv. afgelopen, voor de uitslag) blijft staan.
    expect(loadSessions().map((s) => s.code).sort()).toEqual(['AAAAA', 'CCCCC']);
  });
});

describe('Verder spelen: kleuren', () => {
  const seat = (code: string) => ({ code, token: `${code}-token-1234567890`, at: 0 });
  const render = (known: MyGame[]) => {
    const seats = [seat('WWWWW'), seat('VVVVV')];
    return renderToStaticMarkup(
      <Resume
        savedHotseat={null}
        savedSessions={seats}
       
        onHotseat={noop}
        onResumeHotseat={noop}
        onOnline={noop}
       
        found={null}
        known={known.map((g) => ({ ...g, token: `${g.code}-token-1234567890` }))}
        sectionRef={null}
      />,
    );
  };

  it('geen gele hoofdknop voor het laatst gespeelde: geel betekent "jij bent aan zet"', () => {
    // Zoals op de foto: WieOWie bovenaan (laatst gespeeld), maar daar is Gertjan aan zet.
    const html = render([game({ code: 'WWWWW', title: 'WieOWie', turn: 0 }), game({ code: 'VVVVV', title: 'Voor Jur' })]);
    expect(html).not.toContain('primary');
    expect(html).not.toContain('your-turn');
    expect(html).not.toContain('turn-dot');
    // Ook zolang de server nog niets heeft teruggegeven: geen geel dat straks weer verdwijnt.
    expect(render([])).not.toContain('primary');
  });

  it('ben je ergens aan zet, dan krijgt alleen dat spel de gele rand en stip', () => {
    const html = render([game({ code: 'WWWWW', title: 'WieOWie' }), game({ code: 'VVVVV', title: 'Voor Jur', yourTurn: true })]);
    expect(html.match(/class="resume-game your-turn"/g)).toHaveLength(1);
    expect(html).toMatch(/Voor Jur<\/span><span class="turn-dot" aria-hidden="true"><\/span>/);
    expect(html).toContain('Jij bent aan zet · beurt 12');
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
    const start = css.indexOf('.resume .button-row button.resume-game.your-turn {');
    expect(css.slice(start, css.indexOf('}', start))).toContain('border: 2px solid var(--gold)');
  });
});

describe('naam van het spel', () => {
  beforeEach(() => store.clear());
  const seat = (code: string) => ({ code, token: `${code}-token-1234567890` });

  it('kopbalk en menu: de naam in plaats van de code, of anders "Spel van <host>"', () => {
    const rooms = [
      { ...seat('AAAAA'), game: game({ code: 'AAAAA', title: 'Familie', host: 'Hans' }) },
      { ...seat('BBBBB'), game: game({ code: 'BBBBB', host: 'Hans Guido' }) },
    ];
    const tabs = renderToStaticMarkup(<RoomTabs rooms={rooms} onSwitch={noop} />);
    expect(tabs).toContain('>Familie<');
    expect(tabs).toContain('title="Naar Familie: beurt 12');
    expect(tabs).toContain('title="Naar het spel van Hans Guido: beurt 12');
    expect(tabs).toContain('<span class="room-name">Spel van Hans Guido</span>');
    expect(tabs).not.toContain('BBBBB');
    const menu = renderToStaticMarkup(<MenuRooms rooms={rooms} onSwitch={noop} />);
    expect(menu).toContain('>Familie<');
    expect(menu).toContain('>Spel van Hans Guido<');
    // Kopbalk: alleen de naam; de code alleen nog in de tooltip.
    expect(renderToStaticMarkup(<RoomTitle code="AAAAA" name="Familie" host="Hans" />)).toBe(
      '<strong class="room-name" title="Code AAAAA">Familie</strong>',
    );
    expect(renderToStaticMarkup(<RoomTitle code="AAAAA" name={undefined} host="Hans" />)).toBe(
      '<strong class="room-name" title="Code AAAAA">Spel van Hans</strong>',
    );
  });

  it('heten twee spellen hetzelfde ("Spel van Hans"), dan staat de code klein erachter; anders niet', () => {
    const rooms = [
      { ...seat('AAAAA'), game: game({ code: 'AAAAA', host: 'Hans' }) },
      { ...seat('BBBBB'), game: game({ code: 'BBBBB', title: 'Familie', host: 'Hans' }) },
    ];
    // Hier ben je in een ander spel van Hans: AAAAA heet net zo, Familie niet.
    const tabs = renderToStaticMarkup(<RoomTabs rooms={rooms} current="Spel van Hans" onSwitch={noop} />);
    expect(tabs).toContain('<span class="room-name">Spel van Hans</span><span class="code room-code-hint"> AAAAA</span>');
    expect(tabs).not.toContain('BBBBB');
    expect(renderToStaticMarkup(<MenuRooms rooms={rooms} current="Spel van Hans" onSwitch={noop} />)).toContain('room-code-hint"> AAAAA');
    // In een spel met een eigen naam: niets dubbel, geen code.
    expect(renderToStaticMarkup(<RoomTabs rooms={rooms} current="Club" onSwitch={noop} />)).not.toContain('room-code-hint');

    saveSession(seat('CCCCC'));
    setSessionInfo('CCCCC', { title: undefined, host: 'Hans' });
    saveSession(seat('DDDDD'));
    setSessionInfo('DDDDD', { title: undefined, host: 'Hans' });
    const html = renderToStaticMarkup(
      <StartScreen savedHotseat={null} savedSessions={loadSessions()} onHotseat={noop} onResumeHotseat={noop} onOnline={noop} />,
    );
    expect(html).toContain('<span class="room-name">Spel van Hans</span><span class="code room-code-hint"> CCCCC</span>');
    expect(html).toContain('<span class="room-name">Spel van Hans</span><span class="code room-code-hint"> DDDDD</span>');
  });

  it('wordt onthouden voor "Verder spelen", ook na opnieuw opslaan of ophalen', () => {
    saveSession(seat('AAAAA'));
    setSessionInfo('AAAAA', { title: 'Familie', host: 'Hans' });
    saveSession(seat('BBBBB'));
    saveSession(seat('AAAAA'));
    expect(loadSessions().map((s) => [s.code, s.title, s.host])).toEqual([
      ['AAAAA', 'Familie', 'Hans'],
      ['BBBBB', undefined, undefined],
    ]);
    rememberSessions([game({ code: 'BBBBB', token: 'b'.repeat(20), title: 'Club', host: 'Anna' })]);
    expect(loadSessions()[0]).toMatchObject({ code: 'BBBBB', title: 'Club', host: 'Anna' });
    setSessionInfo('AAAAA', { title: undefined, host: 'Hans' });
    expect(loadSessions().find((s) => s.code === 'AAAAA')).toEqual(expect.objectContaining({ host: 'Hans' }));
    expect(loadSessions().find((s) => s.code === 'AAAAA')!.title).toBeUndefined();
    saveSession(seat('CCCCC')); // oude opslag: geen naam en geen host bekend

    const html = renderToStaticMarkup(
      <StartScreen savedHotseat={null} savedSessions={loadSessions()} onHotseat={noop} onResumeHotseat={noop} onOnline={noop} />,
    );
    expect(html).toContain('<span class="room-name">Club</span>');
    expect(html).toContain('<span class="room-name">Spel van Hans</span>');
    expect(html).not.toContain('AAAAA');
    expect(html).toContain('Kamer <span class="code">CCCCC</span>');
  });
});
