import { DEFAULT_SETTINGS, type RoomPreview } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InviteScreen } from '../src/components/InviteScreen';
import { claimMessage } from '../src/components/Pin';
import { StartScreen } from '../src/components/StartScreen';

const noop = () => {};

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
    expect(html).toContain('Hermen heeft nog geen pincode. Ga verder op het apparaat waarop je meedeed: met Verder op je telefoon neem je je plek mee.');
    expect(html).not.toContain('Verder spelen als Hermen');
    // Vergeten: ook via het eigen apparaat (niemand maakt een nieuwe voor je).
    const known = invite('playing', 0);
    expect(known).toContain('Pincode vergeten? Ga verder op het apparaat waarop je meedeed: met Verder op je telefoon neem je je plek mee.');
    expect(known).not.toContain('Vraag');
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
      <StartScreen savedHotseat={null} savedSessions={[]} onHotseat={noop} onResumeHotseat={noop} onOnline={noop} />,
    );
    expect(html).toContain('Pincode');
    expect(html).toContain('niet je bankpincode');
    expect(html.indexOf('Pincode')).toBeLessThan(html.indexOf('Nieuwe kamer maken'));
    // Naam en pincode naast elkaar, met de uitleg eronder (niet in het smalle pincodeveld).
    const fields = html.slice(html.indexOf('class="start-fields"'), html.indexOf('start-hint'));
    expect(fields).toContain('Jouw naam');
    expect(fields).toContain('inputMode="numeric"');
    expect(fields).not.toContain('bankpincode');
  });
});
