import { DEFAULT_SETTINGS, type RoomInfo, type RoomPreview } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InviteScreen } from '../src/components/InviteScreen';
import { claimMessage, PinDialog } from '../src/components/Pin';
import { StartScreen } from '../src/components/StartScreen';

const noop = () => {};

afterEach(() => {
  vi.unstubAllGlobals();
});

const preview = (status: RoomPreview['status']): RoomPreview => ({
  code: 'K7M2P',
  status,
  host: 'Hans',
  players: [
    { name: 'Erik', bot: false, pin: true },
    { name: 'Bot Ada', bot: true, pin: false },
    { name: 'Hermen', bot: false, pin: false },
  ],
  settings: { ...DEFAULT_SETTINGS, turnSeconds: 86400 },
});

const invite = (status: RoomPreview['status'], player: number | null = null) =>
  renderToStaticMarkup(
    <InviteScreen code="K7M2P" player={player} initial={preview(status)} onJoin={noop} onResume={noop} onHome={noop} />,
  );

describe('pincode: meldingen bij terugnemen', () => {
  it('zegt hoeveel pogingen er nog zijn, en tot wanneer je moet wachten', () => {
    const now = new Date(2026, 11, 3, 23, 30).getTime();
    expect(claimMessage({ error: '', reason: 'wrong', left: 3 }, now)).toBe('Die pincode klopt niet. Nog 3 pogingen.');
    expect(claimMessage({ error: '', reason: 'wrong', left: 1 }, now)).toBe('Die pincode klopt niet. Nog 1 poging.');
    expect(claimMessage({ error: '', reason: 'wrong', left: 0, retryIn: 5 * 60_000 }, now)).toMatch(/tiende keer\. Je kunt het om .*23:35 weer proberen\./);
    expect(claimMessage({ error: '', reason: 'locked', retryIn: 60_000 }, now)).toMatch(/^Te vaak een verkeerde pincode\. Je kunt het om .*23:31 weer proberen\.$/);
    expect(claimMessage({ error: 'Hermen heeft nog geen pincode.', reason: 'no-pin' }, now)).toBe('Hermen heeft nog geen pincode.');
  });
});

describe('pincode: welkomstscherm', () => {
  it('spel bezig: eerst "Speel je al mee?" met alleen de mensen, daarna meekijken (zonder pincode)', () => {
    const html = invite('playing');
    expect(html).toContain('Speel je al mee?');
    expect(html).toContain('>Erik</button>');
    expect(html).toContain('>Hermen</button>');
    expect(html).not.toContain('>Bot Ada</button>');
    expect(html).toContain('of kijk mee');
    expect(html).toContain('Meekijken');
    expect(html).not.toContain('Kies een pincode');
    expect(html.indexOf('Speel je al mee?')).toBeLessThan(html.indexOf('Meekijken'));
  });

  it('vanuit een seintje staat jouw naam al klaar met het pincodeveld', () => {
    const html = invite('playing', 0);
    expect(html).toContain('aria-pressed="true">Erik</button>');
    expect(html).toContain('Pincode van Erik');
    expect(html).toContain('Verder spelen als Erik');
  });

  it('zonder pincode: wat je dan kunt doen', () => {
    const html = invite('playing', 2);
    expect(html).toContain('Hermen heeft nog geen pincode');
    expect(html).toContain('vraag Hans om');
    // De host zelf kan niemand om een nieuwe vragen.
    const host = renderToStaticMarkup(
      <InviteScreen code="K7M2P" player={0} initial={{ ...preview('playing'), host: 'Erik' }} onJoin={noop} onResume={noop} onHome={noop} />,
    );
    expect(host).not.toContain('Vraag');
    expect(host).toContain('Pincode vergeten? Ga verder op het apparaat waarop je meedeed en kies daar een nieuwe.');
    expect(html).not.toContain('Verder spelen als Hermen');
  });

  it('wachtkamer: aanmelden met naam en pincode; terugnemen op verzoek', () => {
    const html = invite('lobby');
    expect(html).toContain('Kies een pincode');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('Niet je bankpincode');
    expect(html).toContain('Meedoen');
    expect(html).toContain('Al aangemeld op een ander apparaat of in een andere browser?');
    expect(html).not.toContain('Speel je al mee?');
    // Uit een seintje: meteen open.
    expect(invite('lobby', 0)).toContain('Speel je al mee?');
  });

  it('afgelopen: alleen terugnemen (geen meedoen)', () => {
    const html = invite('finished');
    expect(html).toContain('Speel je al mee?');
    expect(html).not.toContain('Meekijken');
    expect(html).not.toContain('Meedoen');
  });
});

describe('pincode: beginscherm', () => {
  it('een nieuwe kamer maak je met naam en pincode', () => {
    const html = renderToStaticMarkup(
      <StartScreen savedHotseat={null} savedSessions={[]} initialCode={null} onHotseat={noop} onResumeHotseat={noop} onOnline={noop} onInvite={noop} />,
    );
    expect(html).toContain('Pincode');
    expect(html).toContain('Niet je bankpincode');
    expect(html.indexOf('Pincode')).toBeLessThan(html.indexOf('Nieuwe kamer maken'));
  });
});

describe('pincode: instellen in het spel', () => {
  const room = (you: number, pins: boolean[]): RoomInfo => ({
    code: 'K7M2P',
    status: 'playing',
    you,
    spectators: 0,
    settings: DEFAULT_SETTINGS,
    players: ['Anna', 'Bram', 'Bot Bo'].map((name, id) => ({
      id,
      name,
      connected: true,
      isHost: id === 0,
      bot: id === 2,
      autopilot: false,
      rematch: false,
      key: `${id}`.repeat(8),
      call: null,
      pin: pins[id] ?? false,
    })),
  });
  const dialog = (r: RoomInfo, issued: { player: number; pin: string } | null = null, saved = 0) =>
    renderToStaticMarkup(<PinDialog room={r} saved={saved} issued={issued} onSave={noop} onIssue={noop} onClose={noop} />);

  it('zonder pincode: zeg het en laat er een kiezen', () => {
    const html = dialog(room(1, [true, false]));
    expect(html).toContain('Je hebt nog geen pincode.');
    expect(html).toContain('Kies een pincode');
    expect(html).toContain('Vergeten? Dan maakt Anna een nieuwe voor je.');
    expect(html).not.toContain('Nieuwe pincode voor');
  });

  it('met pincode: wijzigen', () => {
    const html = dialog(room(1, [true, true]));
    expect(html).toContain('Je hebt een pincode.');
    expect(html).toContain('Nieuwe pincode');
  });

  it('de host maakt een nieuwe pincode voor een medespeler (niet voor bots) en kan hem doorsturen', () => {
    vi.stubGlobal('location', new URL('https://eiland.example/'));
    expect(dialog(room(0, [true, true]))).toContain('Vergeten? Kies hier een nieuwe zolang je nog aan tafel zit.');
    expect(dialog(room(0, [true, true]))).toContain('Nieuwe pincode voor Bram');
    expect(dialog(room(0, [true, true]))).not.toContain('Nieuwe pincode voor Bot Bo');
    const html = dialog(room(0, [true, true]), { player: 1, pin: '0815' });
    expect(html).toContain('Nieuwe pincode voor <strong>Bram</strong>: <strong class="pin-code">0815</strong>');
    expect(html).toContain('https://wa.me/?text=');
    expect(html).toContain(encodeURIComponent('je nieuwe pincode voor Eiland is 0815'));
    expect(html).toContain(encodeURIComponent('https://eiland.example/?kamer=K7M2P'));
  });
});
