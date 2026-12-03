import type { ReactNode } from 'react';

interface Props {
  /** Ingeklapt tot een knopje "Chat". */
  hidden: boolean;
  onToggle: () => void;
  /** Nieuwe berichten sinds je de chat inklapte. */
  unread: number;
  /** De chat zelf (berichten en invoerveld). */
  children: ReactNode;
}

/**
 * De chat aan tafel: altijd in beeld tijdens het spel (desktop linksboven naast het bord,
 * telefoon onder het bord). In te klappen tot een knopje met het aantal nieuwe berichten.
 */
export function TableChat({ hidden, onToggle, unread, children }: Props) {
  if (hidden) {
    return (
      <button type="button" className="table-chat-pill" onClick={onToggle} aria-label={unread > 0 ? `Chat tonen, ${unread} nieuwe berichten` : 'Chat tonen'}>
        <span aria-hidden>💬</span> Chat
        {unread > 0 && (
          <span className="count-badge" aria-hidden>
            {unread}
          </span>
        )}
      </button>
    );
  }
  return (
    <div className="table-chat panel">
      {children}
      <button type="button" className="table-chat-hide" onClick={onToggle} aria-label="Chat inklappen" title="Chat inklappen">
        –
      </button>
    </div>
  );
}
