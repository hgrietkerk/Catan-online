import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { floatStyle, movePanel, parseLayout, resizePanel, toLayout, type Box, type FloatLayout, type Rect } from '../game/floatLayout';

const LAYOUT_KEY = 'eiland.chatLayout';
/** Zoveel pixels per pijltjestoets (met Shift drie keer zo veel). */
const KEY_STEP = 20;

export function loadChatLayout(): FloatLayout | null {
  try {
    return parseLayout(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

function saveChatLayout(layout: FloatLayout | null) {
  try {
    if (layout) localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    else localStorage.removeItem(LAYOUT_KEY);
  } catch {
    // alleen een gemak
  }
}

type Kind = 'move' | 'resize';

interface Drag {
  kind: Kind;
  pointer: number;
  x: number;
  y: number;
  rect: Rect;
  box: Box;
  /** Plek en maat van vóór het slepen. */
  before: FloatLayout | null;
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
  const [layout, setLayout] = useState<FloatLayout | null>(loadChatLayout);
  const [dragging, setDragging] = useState<Kind | null>(null);
  const ref = useRef<HTMLElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const placed = floating && layout !== null;

  // Waar staat het paneel nu, ten opzichte van de tafel?
  const measure = (): { rect: Rect; box: Box } | null => {
    const el = ref.current;
    const table = el?.parentElement;
    if (!el || !table) return null;
    const t = table.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      rect: { left: r.left - t.left, top: r.top - t.top, width: r.width, height: r.height },
      box: { width: t.width, height: t.height },
    };
  };

  const next = (kind: Kind, rect: Rect, box: Box, dx: number, dy: number, before = layout): FloatLayout => {
    if (kind === 'move') return toLayout(movePanel(rect, box, dx, dy), box, { w: before?.w ?? null, h: before?.h ?? null });
    const r = resizePanel(rect, box, dx, dy);
    return toLayout(r, box, { w: r.width, h: r.height });
  };

  const commit = (l: FloatLayout | null) => {
    setLayout(l);
    saveChatLayout(l);
  };

  const onPointerDown = (kind: Kind) => (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const m = measure();
    if (!m) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { kind, pointer: e.pointerId, x: e.clientX, y: e.clientY, ...m, before: layout };
    setDragging(kind);
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    setLayout(next(d.kind, d.rect, d.box, e.clientX - d.x, e.clientY - d.y, d.before));
  };
  const onPointerEnd = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setDragging(null);
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    // Alleen geklikt, niet gesleept: alles blijft zoals het was.
    if (Math.abs(dx) + Math.abs(dy) < 3) setLayout(d.before);
    else commit(next(d.kind, d.rect, d.box, dx, dy, d.before));
  };
  const onKeyDown = (kind: Kind) => (e: KeyboardEvent<HTMLElement>) => {
    const step = e.shiftKey ? KEY_STEP * 3 : KEY_STEP;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!delta) return;
    e.preventDefault();
    const m = measure();
    if (m) commit(next(kind, m.rect, m.box, delta[0]!, delta[1]!));
  };
  const handle = (kind: Kind) => ({
    onPointerDown: onPointerDown(kind),
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
    onKeyDown: onKeyDown(kind),
  });

  if (hidden) {
    return (
      <button
        ref={(el) => {
          ref.current = el;
        }}
        type="button"
        className="table-chat-pill"
        style={placed ? floatStyle(layout, false) : undefined}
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
  const classes = ['table-chat', 'panel', floating && 'floating', dragging && `dragging ${dragging}`, placed && layout.x > 0.5 && 'on-right'];
  return (
    <div
      ref={(el) => {
        ref.current = el;
      }}
      className={classes.filter(Boolean).join(' ')}
      style={placed ? floatStyle(layout) : undefined}
    >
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
          <button type="button" className="table-chat-reset" onClick={() => commit(null)} aria-label="Chat terug op zijn plek" title="Terug op zijn plek">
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
