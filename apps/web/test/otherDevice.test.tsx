import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encode } from 'uqr';
import { LeaveDialog } from '../src/components/LeaveDialog';
import { OtherDeviceDialog, QrCode } from '../src/components/OtherDevice';
import { clearSeatFromUrl, clearTurnFromUrl, roomFromUrl, seatFromUrl, seatLink, turnLink } from '../src/online/session';

const noop = () => {};
const TOKEN = 'abcdefghijklmnop_QRST-123';

/** Een adresbalk zonder browser: `location` en `history.replaceState` die de URL bijwerken. */
function fakeAddressBar(href: string) {
  let url = new URL(href);
  const location = {
    get href() {
      return url.href;
    },
    get origin() {
      return url.origin;
    },
    get pathname() {
      return url.pathname;
    },
    get search() {
      return url.search;
    },
    get hash() {
      return url.hash;
    },
  };
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { replaceState: (_: unknown, __: string, next: URL | string) => (url = new URL(String(next))) });
  return location;
}

afterEach(() => vi.unstubAllGlobals());

describe('verder op je telefoon', () => {
  it('maakt een persoonlijke link met de sleutel achter #, zodat die niet naar de server gaat', () => {
    fakeAddressBar('https://eiland.example/?kamer=K7M2P');
    expect(seatLink('K7M2P', TOKEN)).toBe(`https://eiland.example/?kamer=K7M2P#plek=${TOKEN}`);
  });

  it('leest de plek uit de link en haalt de sleutel daarna uit de adresbalk', () => {
    const location = fakeAddressBar(`https://eiland.example/?kamer=k7m2p#plek=${TOKEN}`);
    expect(seatFromUrl()).toEqual({ code: 'K7M2P', token: TOKEN });
    clearSeatFromUrl();
    expect(location.hash).toBe('');
    expect(location.search).toBe('?kamer=k7m2p');
    expect(seatFromUrl()).toBeNull();
  });

  it('negeert een link zonder kamer of met een ongeldige sleutel', () => {
    fakeAddressBar(`https://eiland.example/#plek=${TOKEN}`);
    expect(seatFromUrl()).toBeNull();
    fakeAddressBar('https://eiland.example/?kamer=K7M2P#plek=te-kort');
    expect(seatFromUrl()).toBeNull();
    fakeAddressBar('https://eiland.example/?kamer=K7M2P#plek=<script>alert(1)</script>xxxxxxxx');
    expect(seatFromUrl()).toBeNull();
  });

  it('tekent de QR-code als vierkantjes op wit', () => {
    const text = `https://eiland.example/?kamer=K7M2P#plek=${TOKEN}`;
    const modules = encode(text, { ecc: 'M', border: 2 }).data.length;
    const html = renderToStaticMarkup(<QrCode text={text} label="QR-code" />);
    expect(html).toContain(`viewBox="0 0 ${modules} ${modules}"`);
    expect(html).toContain('fill="#fff"');
    expect(html).toMatch(/<path d="M\d+ \d+h1v1h-1z/);
    expect(html).toContain('aria-label="QR-code"');
  });

  it('het venster noemt je naam en waarschuwt dat de link je sleutel is', () => {
    fakeAddressBar('https://eiland.example/?kamer=K7M2P');
    const html = renderToStaticMarkup(<OtherDeviceDialog code="K7M2P" token={TOKEN} name="Hans Guido" onClose={noop} />);
    expect(html).toContain('Verder op je telefoon');
    expect(html).toContain('<strong>Hans Guido</strong>');
    expect(html).toContain('Kopieer link');
    expect(html).toContain('Deel hem niet met anderen');
    expect(html).toContain('Hier verder spelen');
    // De sleutel zelf staat niet als tekst in beeld, alleen in de QR-code.
    expect(html).not.toContain(TOKEN);
  });

  it('staat als keuze bij "Verlaten", alleen voor spelers', () => {
    const withDevice = renderToStaticMarkup(
      <LeaveDialog async={false} isHost={false} hostName="Hans" others={['Hans']} onPause={noop} onEnd={noop} onOtherDevice={noop} onClose={noop} />,
    );
    expect(withDevice).toContain('Verder op je telefoon');
    const without = renderToStaticMarkup(<LeaveDialog async={false} isHost={false} hostName="Hans" others={['Hans']} onPause={noop} onEnd={noop} onClose={noop} />);
    expect(without).not.toContain('Verder op je telefoon');
  });
});

describe('seintje via WhatsApp', () => {
  it('eigen link per speler (voor het linkvoorbeeld), die na het openen gewoon de kamer is', () => {
    fakeAddressBar('https://eiland.example/?kamer=D8J4B');
    expect(turnLink('D8J4B', 2)).toBe('https://eiland.example/?kamer=D8J4B&beurt=2');

    const location = fakeAddressBar('https://eiland.example/?kamer=D8J4B&beurt=2');
    expect(roomFromUrl()).toBe('D8J4B');
    clearTurnFromUrl();
    expect(location.search).toBe('?kamer=D8J4B');
    clearTurnFromUrl(); // niets meer te doen
    expect(location.search).toBe('?kamer=D8J4B');
  });
});
