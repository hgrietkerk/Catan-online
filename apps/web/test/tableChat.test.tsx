import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Chat } from '../src/components/Chat';
import { TableChat } from '../src/components/TableChat';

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
