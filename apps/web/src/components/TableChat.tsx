import type { ReactNode } from 'react';
import { floatStyle, type FloatLayout } from '../game/floatLayout';
import { loadLayout, useFloatingPanel } from '../game/useFloatingPanel';

const LAYOUT_KEY = 'eiland.chatLayout';

export function loadChatLayout(): FloatLayout | null {
  return loadLayout(LAYOUT_KEY);
}

interface Props {
  /** Ingeklapt tot een knopje "Chat". */
  hidden: boolean;
  onToggle: () => void;
  /** Nieuwe berichten sinds je de chat inklapte. */
  unread: number;
  /**
   * Zwevend boven de tafel (groot scherm): te verslepen aan de kopregel en te schalen aan de hoek
   * rechtsonder. Plek en maat worden per apparaat onthouden.
   */
  floating?: boolean;
  /** De chat zelf (berichten en invoerveld). */
  children: ReactNode;
}

/**
 * De chat aan tafel: altijd in beeld tijdens het spel (desktop zwevend boven de tafel, eerst linksboven;
 * telefoon onder het bord). In te klappen tot een knopje met het aantal nieuwe berichten.
 */
export function TableChat({ hidden, onToggle, unread, floating = false, children }: Props) {
  const { layout, placed, dragging, ref, handle, reset } = useFloatingPanel(LAYOUT_KEY, { floating });
  if (hidden) {
    return (
      <button
        ref={ref}
        type="button"
        className="table-chat-pill"
        style={placed ? floatStyle(layout!, false) : undefined}
        onClick={onToggle}
        aria-label={unread > 0 ? `Chat tonen, ${unread} nieuwe berichten` : 'Chat tonen'}
      >
        <span aria-hidden>💬</span> Chat
        {unread > 0 && (
          <span className="count-badge" aria-hidden>
            {unread}
          </span>
        )}
      </button>
    );
  }
  const classes = ['table-chat', 'panel', floating && 'floating', dragging && `dragging ${dragging}`, placed && layout!.x > 0.5 && 'on-right'];
  return (
    <div ref={ref} className={classes.filter(Boolean).join(' ')} style={placed ? floatStyle(layout!) : undefined}>
      {children}
      {floating && (
        <button
          type="button"
          className="table-chat-move"
          aria-label="Chat verplaatsen"
          title="Versleep de chat (of gebruik de pijltjestoetsen)"
          {...handle('move')}
        >
          <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden>
            {[2, 8].flatMap((x) => [2, 8, 14].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />))}
          </svg>
        </button>
      )}
      <div className="table-chat-tools">
        {placed && (
          <button type="button" className="table-chat-reset" onClick={reset} aria-label="Chat terug op zijn plek" title="Terug op zijn plek">
            ↺
          </button>
        )}
        <button type="button" className="table-chat-hide" onClick={onToggle} aria-label="Chat inklappen" title="Chat inklappen">
          –
        </button>
      </div>
      {floating && (
        <button
          type="button"
          className="table-chat-resize"
          aria-label="Chat groter of kleiner maken"
          title="Sleep om de chat groter of kleiner te maken (of gebruik de pijltjestoetsen)"
          {...handle('resize')}
        >
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M11 3 3 11M11 7 7 11" />
          </svg>
        </button>
      )}
    </div>
  );
}
