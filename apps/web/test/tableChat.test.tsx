import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { botChatTip, Chat } from '../src/components/Chat';
import { TableChat } from '../src/components/TableChat';
import { FLOAT_MARGIN, floatStyle, movePanel, parseLayout, resizePanel, toLayout } from '../src/game/floatLayout';

const noop = () => {};
const messages = [
  { from: 'Hermen', player: 0, text: 'Iemand hout?', at: 1 },
  { from: 'Erik', player: 1, text: 'Ah zo kun je elkaar een hint geven', at: 2 },
];

describe('chat aan tafel', () => {
  it('staat open in beeld met de berichten, het invoerveld en een knop om in te klappen', () => {
    const html = renderToStaticMarkup(
      <TableChat hidden={false} onToggle={noop} unread={0}>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(html).toContain('class="table-chat panel"');
    expect(html).toContain('<strong>Hermen:</strong> Iemand hout?');
    expect(html).toContain('aria-label="Chatbericht"');
    expect(html).toContain('aria-label="Chat inklappen"');
  });

  it('ingeklapt: een knopje met het aantal nieuwe berichten', () => {
    const html = renderToStaticMarkup(
      <TableChat hidden onToggle={noop} unread={3}>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(html).toContain('class="table-chat-pill"');
    expect(html).toContain('aria-label="Chat tonen, 3 nieuwe berichten"');
    expect(html).not.toContain('Iemand hout?');
  });

  it('ingeklapt zonder nieuwe berichten: geen bolletje', () => {
    const html = renderToStaticMarkup(
      <TableChat hidden onToggle={noop} unread={0}>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(html).toContain('aria-label="Chat tonen"');
    expect(html).not.toContain('count-badge');
  });
});

describe('pratende bots', () => {
  it('zolang de chat leeg is: een tip om een bot bij naam te noemen', () => {
    expect(botChatTip(['Bot Ada', 'Bot Bo'])).toBe('De bots praten mee: noem er een bij naam, bijvoorbeeld „Hoi Ada”.');
    expect(botChatTip([])).toBeNull();
    const empty = renderToStaticMarkup(<Chat messages={[]} onSend={noop} bots={['Bot Ada']} />);
    expect(empty).toContain('Nog geen berichten. De bots praten mee');
    // Zonder pratende bots (of als er al berichten zijn) geen tip.
    expect(renderToStaticMarkup(<Chat messages={[]} onSend={noop} />)).not.toContain('praten mee');
    expect(renderToStaticMarkup(<Chat messages={messages} onSend={noop} bots={['Bot Ada']} />)).not.toContain('praten mee');
  });
});

describe('zwevende chat (groot scherm)', () => {
  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('krijgt een greep om te verslepen en een hoekje om te schalen, en nog geen terugzetknop', () => {
    const html = renderToStaticMarkup(
      <TableChat hidden={false} onToggle={noop} unread={0} floating>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(html).toContain('class="table-chat panel floating"');
    expect(html).toContain('aria-label="Chat verplaatsen"');
    expect(html).toContain('aria-label="Chat groter of kleiner maken"');
    expect(html).not.toContain('Chat terug op zijn plek');
    expect(html.startsWith('<div class="table-chat panel floating">')).toBe(true);
  });

  it('niet zwevend (telefoon): niets te verslepen of te schalen', () => {
    const html = renderToStaticMarkup(
      <TableChat hidden={false} onToggle={noop} unread={0}>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(html).not.toContain('Chat verplaatsen');
    expect(html).not.toContain('Chat groter of kleiner maken');
  });

  it('onthoudt plek en maat per apparaat, met een knop om terug te zetten', () => {
    const store = new Map([['eiland.chatLayout', JSON.stringify({ x: 1, y: 0.5, w: 400, h: 300 })]]);
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    const html = renderToStaticMarkup(
      <TableChat hidden={false} onToggle={noop} unread={0} floating>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(html).toContain('class="table-chat panel floating on-right"');
    expect(html).toContain('width:400px');
    expect(html).toContain('height:300px');
    expect(html).toContain('aria-label="Chat terug op zijn plek"');
    // Ingeklapt staat het knopje op dezelfde plek, zonder de maat.
    const pill = renderToStaticMarkup(
      <TableChat hidden onToggle={noop} unread={0} floating>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(pill).toContain('translate(-100%, -50%)');
    expect(pill).not.toContain('width:400px');
    // Op de telefoon telt de bewaarde plek niet.
    const phone = renderToStaticMarkup(
      <TableChat hidden={false} onToggle={noop} unread={0}>
        <Chat messages={messages} onSend={noop} />
      </TableChat>,
    );
    expect(phone.startsWith('<div class="table-chat panel">')).toBe(true);
  });
});

describe('plek en maat van een zwevend paneel', () => {
  const box = { width: 1000, height: 600 };
  const m = FLOAT_MARGIN;

  it('verslepen blijft binnen de tafel', () => {
    const r = { left: 100, top: 100, width: 300, height: 200 };
    expect(movePanel(r, box, 50, -20)).toEqual({ ...r, left: 150, top: 80 });
    expect(movePanel(r, box, -500, -500)).toEqual({ ...r, left: m, top: m });
    expect(movePanel(r, box, 5000, 5000)).toEqual({ ...r, left: 1000 - m - 300, top: 600 - m - 200 });
  });

  it('schalen houdt de linkerbovenhoek vast, met een kleinste en grootste maat', () => {
    const r = { left: 600, top: 300, width: 300, height: 200 };
    expect(resizePanel(r, box, 40, 30)).toEqual({ ...r, width: 340, height: 230 });
    expect(resizePanel(r, box, -1000, -1000)).toEqual({ ...r, width: 240, height: 150 });
    expect(resizePanel(r, box, 1000, 1000)).toEqual({ ...r, width: 1000 - m - 600, height: 600 - m - 300 });
  });

  it('de plek is een deel van de vrije ruimte, zodat hij meeschaalt met het venster', () => {
    expect(toLayout({ left: m, top: m, width: 300, height: 200 }, box, { w: null, h: null })).toEqual({ x: 0, y: 0, w: null, h: null });
    expect(toLayout({ left: 1000 - m - 300, top: 600 - m - 200, width: 300, height: 200 }, box, { w: 300, h: 200 })).toEqual({
      x: 1,
      y: 1,
      w: 300,
      h: 200,
    });
    expect(toLayout({ left: m + 344, top: m + 194, width: 300, height: 200 }, box, { w: null, h: null })).toEqual({
      x: 0.5,
      y: 0.5,
      w: null,
      h: null,
    });
  });

  it('als CSS: links plus een deel van de tafel, min hetzelfde deel van het paneel zelf', () => {
    expect(floatStyle({ x: 0.25, y: 1, w: 320, h: null })).toEqual({
      left: `calc(${m}px + (100% - ${2 * m}px) * 0.25)`,
      top: `calc(${m}px + (100% - ${2 * m}px) * 1)`,
      transform: 'translate(-25%, -100%)',
      width: '320px',
      maxWidth: `calc(100% - ${2 * m}px)`,
    });
    expect(floatStyle({ x: 0, y: 0, w: 320, h: 300 }, false)).not.toHaveProperty('width');
  });

  it('een bewaarde plek die niet klopt telt niet', () => {
    expect(parseLayout({ x: 0.2, y: 0.9, w: null, h: 280 })).toEqual({ x: 0.2, y: 0.9, w: null, h: 280 });
    expect(parseLayout({ x: 2, y: 0, w: null, h: null })).toBeNull();
    expect(parseLayout({ x: 0, y: 0, w: 10, h: null })).toBeNull();
    expect(parseLayout({ x: 0, y: 0 })).toBeNull();
    expect(parseLayout('kapot')).toBeNull();
    expect(parseLayout(null)).toBeNull();
  });
});
