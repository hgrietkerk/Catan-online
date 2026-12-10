import type { ChatMessage } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Chat, chatTime } from '../src/components/Chat';

// Lokale tijd, zodat de test in elke tijdzone hetzelfde uitkomt.
const NOW = new Date(2026, 11, 8, 10, 0).getTime(); // di 8 dec 2026, 10:00
const at = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m).getTime();

describe('tijd bij een chatbericht', () => {
  it('vandaag alleen de tijd, daarna met de dag erbij', () => {
    expect(chatTime(at(8, 9, 5), NOW)).toBe('09:05');
    expect(chatTime(at(8, 0, 1), NOW)).toBe('00:01');
    expect(chatTime(at(7, 23, 59), NOW)).toBe('gisteren 23:59');
    expect(chatTime(at(6, 14, 32), NOW)).toMatch(/^zo\.? 14:32$/);
    expect(chatTime(at(2, 14, 32), NOW)).toMatch(/^wo\.? 14:32$/);
    expect(chatTime(at(1, 21, 40), NOW)).toBe('1 dec 21:40');
    expect(chatTime(new Date(2026, 10, 20, 8, 0).getTime(), NOW)).toBe('20 nov 08:00');
  });

  it('klein vooraan elke regel, ook bij een spandoek, met de volledige datum bij aanwijzen', () => {
    const now = Date.now();
    const messages: ChatMessage[] = [
      { from: 'Hermen', player: 0, text: 'IJzer voor steen!!', at: now },
      { from: 'Geert', player: 1, text: 'Geduld is een schone zaak', at: now, banner: true },
    ];
    const html = renderToStaticMarkup(<Chat messages={messages} onSend={() => {}} />);
    const stamps = html.match(/<time class="chat-time" dateTime="[^"]+" title="[^"]+">\d\d:\d\d<\/time>/g);
    expect(stamps).toHaveLength(2);
    expect(html).toContain(`dateTime="${new Date(now).toISOString()}"`);
    expect(html).toContain('<strong>Hermen:</strong> IJzer voor steen!!');
  });

  it('een toeschouwer kan meepraten, met "kijker" erbij (geen kleur, en niet te verwarren met Eiland of een speler)', () => {
    const now = Date.now();
    const messages: ChatMessage[] = [
      { from: 'Eiland', player: null, text: 'Bram is uit het spel gestapt.', at: now },
      { from: 'Eiland', player: null, text: 'Ik ben de baas', at: now, watcher: true },
    ];
    const html = renderToStaticMarkup(<Chat messages={messages} onSend={() => {}} />);
    expect(html).toContain('<strong>Eiland:</strong> Bram is uit het spel gestapt.');
    expect(html).toContain('<li class="chat-watcher">');
    expect(html).toContain('<strong>Eiland</strong> <span class="badge muted-badge">kijker</span>: Ik ben de baas');
  });
});
