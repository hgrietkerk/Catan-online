import { MAX_CHAT_LENGTH, type ChatMessage } from '@catan-online/protocol';
import { useEffect, useRef, useState } from 'react';
import { PlayerDot } from './Panels';

export function Chat({ messages, onSend }: { messages: ChatMessage[]; onSend: (text: string) => void }) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, messages.at(-1)?.at]);

  return (
    <section className="chat" aria-label="Chat">
      <h3>Chat</h3>
      <ol ref={listRef}>
        {messages.length === 0 && <li className="muted small">Nog geen berichten.</li>}
        {messages.map((m, i) => (
          <li key={`${m.at}-${i}`}>
            {m.player !== null && <PlayerDot player={m.player} />} <strong>{m.from}:</strong> {m.text}
          </li>
        ))}
      </ol>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          onSend(t);
          setText('');
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_CHAT_LENGTH}
          placeholder="Typ een bericht…"
          aria-label="Chatbericht"
        />
        <button type="submit" disabled={!text.trim()}>
          Stuur
        </button>
      </form>
    </section>
  );
}
