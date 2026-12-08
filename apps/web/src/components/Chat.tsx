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

const DAY = 24 * 60 * 60 * 1000;

/** Middernacht (lokale tijd) van de dag waarin `at` valt. */
const dayStart = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/**
 * Wanneer een chatbericht kwam, kort: "14:32" vandaag, "gisteren 14:32", "ma 14:32" deze week,
 * anders "3 dec 14:32". Een potje kan dagen duren, dus alleen de tijd is niet genoeg.
 */
export function chatTime(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((dayStart(now) - dayStart(at)) / DAY);
  if (days <= 0) return time;
  if (days === 1) return `gisteren ${time}`;
  if (days < 7) return `${d.toLocaleDateString('nl-NL', { weekday: 'short' })} ${time}`;
  return `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }).replace('.', '')} ${time}`;
}

/** Het tijdstip vooraan een chatregel, met de volledige datum bij aanwijzen. */
function Stamp({ at }: { at: number }) {
  const full = new Date(at).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return (
    <time className="chat-time" dateTime={new Date(at).toISOString()} title={full}>
      {chatTime(at)}
    </time>
  );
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
              <Stamp at={m.at} /> {m.player !== null && <PlayerDot player={m.player} />} <strong>{m.from}</strong> liet een spandoek vliegen:{' '}
              <span className="chat-banner-text">
                <span aria-hidden>✈️</span> {m.text}
              </span>
            </li>
          ) : (
            <li key={`${m.at}-${i}`}>
              <Stamp at={m.at} /> {m.player !== null && <PlayerDot player={m.player} />} <strong>{m.from}:</strong> {m.text}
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
