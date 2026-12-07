import { MAX_CHAT_LENGTH, type ChatMessage } from '@catan-online/protocol';
import { useEffect, useRef, useState } from 'react';
import { PlayerDot } from './Panels';

interface Props {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  /** Namen van gedempte spelers: hun berichten worden verborgen. */
  muted?: Set<string>;
  /** Volwassenenversie: grove woorden worden niet weggesterd. */
  adult?: boolean;
  /** Bots die meepraten (als de server aan Claude gekoppeld is): voor de tip zolang de chat leeg is. */
  bots?: string[];
  /** Een spandoek laten vliegen (alleen spelers, in het spel): de knop ✈️ naast "Stuur". */
  onBanner?: () => void;
}

/** "Noem een bot bij naam, bijvoorbeeld „Hoi Ada”, en hij praat terug." */
export function botChatTip(bots: string[]): string | null {
  const first = bots[0]?.replace(/^bot\s+/i, '');
  return first ? `De bots praten mee: noem er een bij naam, bijvoorbeeld „Hoi ${first}”.` : null;
}

export function Chat({ messages: all, onSend, muted, adult, bots = [], onBanner }: Props) {
  const [text, setText] = useState('');
  const messages = muted && muted.size > 0 ? all.filter((m) => m.player === null || !muted.has(m.from)) : all;
  const hidden = all.length - messages.length;
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, messages.at(-1)?.at]);

  return (
    <section className="chat" aria-label="Chat">
      <h3>
        Chat{' '}
        {adult && (
          <span className="badge muted-badge" title="Volwassenenversie: grove woorden worden niet weggesterd">
            18+
          </span>
        )}
      </h3>
      <ol ref={listRef}>
        {messages.length === 0 && <li className="muted small">Nog geen berichten. {botChatTip(bots)}</li>}
        {hidden > 0 && (
          <li className="muted small">
            {hidden} {hidden === 1 ? 'bericht' : 'berichten'} van gedempte spelers verborgen.
          </li>
        )}
        {messages.map((m, i) =>
          m.banner ? (
            <li key={`${m.at}-${i}`} className="chat-banner">
              {m.player !== null && <PlayerDot player={m.player} />} <strong>{m.from}</strong> liet een spandoek vliegen:{' '}
              <span className="chat-banner-text">
                <span aria-hidden>✈️</span> {m.text}
              </span>
            </li>
          ) : (
            <li key={`${m.at}-${i}`}>
              {m.player !== null && <PlayerDot player={m.player} />} <strong>{m.from}:</strong> {m.text}
            </li>
          ),
        )}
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
        {onBanner && (
          <button type="button" className="chat-plane" onClick={onBanner} aria-label="Spandoek laten vliegen" title="Spandoek laten vliegen">
            <span aria-hidden>✈️</span>
          </button>
        )}
      </form>
    </section>
  );
}
