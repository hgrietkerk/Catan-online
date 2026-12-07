import type { Banner, ChatMessage, ClientMessage, ServerMessage } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BannerDialog } from '../src/components/BannerDialog';
import { Chat } from '../src/components/Chat';
import { SceneView, TowPreview } from '../src/components/SeaLife';
import { skyMessages, timeLeft } from '../src/game/banners';
import { hasFreshMessage, MESSAGE_EVERY, pickMessage, type SkyMessage } from '../src/game/seaLife';
import { OnlineClient } from '../src/online/client';

const NOW = 10_000_000;
const HOUR = 3_600_000;
const msg = (id: string, until = NOW + HOUR): SkyMessage => ({ id, from: `Speler ${id}`, text: `Bericht ${id}`, until });

describe('welk bericht er vliegt', () => {
  it('een nieuw bericht meteen, het oudste eerst', () => {
    const flown = new Map<string, number>();
    expect(pickMessage([msg('a'), msg('b')], flown, 0, NOW)!.id).toBe('a');
    flown.set('a', NOW);
    expect(pickMessage([msg('a'), msg('b')], flown, 0, NOW)!.id).toBe('b');
    expect(hasFreshMessage([msg('a'), msg('b')], flown, NOW)).toBe(true);
    flown.set('b', NOW + 1);
    expect(hasFreshMessage([msg('a'), msg('b')], flown, NOW)).toBe(false);
  });

  it(`daarna na ${MESSAGE_EVERY - 1} andere taferelen weer, het bericht dat het langst niet vloog`, () => {
    const flown = new Map([
      ['a', NOW - 5000],
      ['b', NOW - 9000],
    ]);
    const both = [msg('a'), msg('b')];
    for (let since = 0; since < MESSAGE_EVERY - 1; since++) expect(pickMessage(both, flown, since, NOW)).toBeNull();
    expect(pickMessage(both, flown, MESSAGE_EVERY - 1, NOW)!.id).toBe('b');
    // Komt het vliegtuigje toch al langs (uit de zak), dan neemt het een bericht mee.
    expect(pickMessage(both, flown, Infinity, NOW)!.id).toBe('b');
  });

  it('verlopen berichten vliegen niet meer; zonder berichten een gewoon tafereel', () => {
    expect(pickMessage([msg('a', NOW)], new Map(), Infinity, NOW)).toBeNull();
    expect(pickMessage([], new Map(), Infinity, NOW)).toBeNull();
    expect(hasFreshMessage([msg('a', NOW - 1)], new Map(), NOW)).toBe(false);
  });

  it('spandoeken van de server worden berichten voor het vliegtuigje', () => {
    const banners: Banner[] = [
      { id: 'x', player: 1, from: 'Bram', text: 'Hup!', at: NOW - 10, until: NOW + 10 },
      { id: 'y', player: 2, from: 'Cem', text: 'Weg', at: NOW - 10, until: NOW },
    ];
    expect(skyMessages(banners, NOW)).toEqual([{ id: 'x', from: 'Bram', text: 'Hup!', until: NOW + 10 }]);
    expect(skyMessages(undefined, NOW)).toEqual([]);
  });

  it('resterende tijd in gewone taal', () => {
    expect(timeLeft(1)).toBe('nog 1 minuut');
    expect(timeLeft(35 * 60_000)).toBe('nog 35 minuten');
    expect(timeLeft(HOUR)).toBe('nog 1 uur');
    expect(timeLeft(HOUR + 35 * 60_000)).toBe('nog 1 uur 35 min');
    expect(timeLeft(8 * HOUR)).toBe('nog 8 uur');
  });
});

describe('het spandoek zelf', () => {
  it('met de naam van wie het liet vliegen', () => {
    const flight = { from: { x: -300, y: 80 }, to: { x: 1500, y: 60 }, dir: 1 as const, ms: 12000 };
    const html = renderToStaticMarkup(
      <SceneView s={{ id: 1, kind: 'vliegtuig', ms: flight.ms, x: 0, y: 0, scale: 1, flip: false, flight, text: 'Wie ruilt er erts?', from: 'Anna' }} />,
    );
    expect(html).toContain('Wie ruilt er erts?<span class="tow-from">Anna</span>');
    // Een gewoon spandoek heeft geen afzender.
    const plain = renderToStaticMarkup(<SceneView s={{ id: 2, kind: 'vliegtuig', ms: flight.ms, x: 0, y: 0, scale: 1, flip: false, flight, text: 'Hup Erik!' }} />);
    expect(plain).not.toContain('tow-from');
    expect(renderToStaticMarkup(<TowPreview text="Hoi" from="Bram" />)).toContain('class="tow-preview"');
  });
});

describe('venster "Spandoek"', () => {
  const banners: Banner[] = [
    { id: 'a', player: 0, from: 'Anna', text: 'Wie ruilt er erts?', at: NOW - HOUR, until: NOW + HOUR + 35 * 60_000 },
    { id: 'b', player: 1, from: 'Bram', text: 'Hup Cem!', at: NOW - 1000, until: NOW + 20 * 60_000 },
    { id: 'c', player: 2, from: 'Cem', text: 'Al weg', at: NOW - 3 * HOUR, until: NOW - 1 },
  ];
  const render = (list = banners) =>
    renderToStaticMarkup(<BannerDialog banners={list} me={0} myName="Anna" onSend={() => {}} onRemove={() => {}} onClose={() => {}} now={NOW} />);

  it('een kort bericht en hoe lang het rondvliegt (standaard 2 uur)', () => {
    const html = render([]);
    expect(html).toContain('>Spandoek</h2>');
    expect(html).toContain('maxLength="40"');
    expect(html).toContain('0/40');
    for (const h of [1, 2, 4, 8]) expect(html).toContain(`>${h} uur</button>`);
    expect(html).toMatch(/aria-pressed="true"[^>]*>2 uur/);
    // Leeg: de knop werkt nog niet, het voorbeeld toont waar je tekst komt.
    expect(html).toMatch(/<button type="submit" class="primary" disabled="">/);
    expect(html).toContain('Jouw bericht<span class="tow-from">Anna</span>');
    expect(html).toContain('Nog niets. Wees de eerste!');
  });

  it('wat er nu rondvliegt, met weghalen bij je eigen spandoek', () => {
    const html = render();
    expect(html).toContain('<strong>Jij</strong>: “Wie ruilt er erts?”');
    expect(html).toContain('nog 1 uur 35 min');
    expect(html).toContain('<strong>Bram</strong>: “Hup Cem!”');
    expect(html).toContain('nog 20 minuten');
    expect(html).not.toContain('Al weg');
    expect(html.match(/>Weghalen</g)).toHaveLength(1);
    expect(html).toContain('Een nieuw spandoek vervangt het jouwe');
  });
});

describe('chat', () => {
  const messages: ChatMessage[] = [
    { from: 'Anna', player: 0, text: 'Hoi', at: 1 },
    { from: 'Bram', player: 1, text: 'Wie ruilt er erts?', at: 2, banner: true },
  ];

  it('een spandoek staat ook in de chat, herkenbaar', () => {
    const html = renderToStaticMarkup(<Chat messages={messages} onSend={() => {}} />);
    expect(html).toContain('<strong>Anna:</strong> Hoi');
    expect(html).toContain('<li class="chat-banner">');
    expect(html).toContain('<strong>Bram</strong> liet een spandoek vliegen:');
    expect(html).toContain('Wie ruilt er erts?</span>');
  });

  it('de knop ✈️ alleen als je een spandoek kunt laten vliegen', () => {
    expect(renderToStaticMarkup(<Chat messages={[]} onSend={() => {}} onBanner={() => {}} />)).toContain('aria-label="Spandoek laten vliegen"');
    expect(renderToStaticMarkup(<Chat messages={[]} onSend={() => {}} />)).not.toContain('Spandoek');
  });
});

describe('OnlineClient', () => {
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
    serve(m: ServerMessage) {
      this.onmessage?.({ data: JSON.stringify(m) });
    }
  }

  afterEach(() => vi.unstubAllGlobals());

  it('stuurt een spandoek en haalt het weg', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const client = new OnlineClient({ kind: 'create', name: 'Anna' }, () => {}, 'ws://test');
    FakeSocket.last.onopen?.();
    client.sendBanner('Wie ruilt er erts?', 4);
    client.removeBanner();
    expect(FakeSocket.last.sent.slice(-2)).toEqual([{ type: 'banner', text: 'Wie ruilt er erts?', hours: 4 }, { type: 'bannerDown' }]);
    client.dispose();
  });
});
