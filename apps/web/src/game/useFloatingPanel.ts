import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { movePanel, parseLayout, resizePanel, toLayout, type Box, type FloatLayout, type Rect } from './floatLayout';

/** Zoveel pixels per pijltjestoets (met Shift drie keer zo veel). */
const KEY_STEP = 20;

export type DragKind = 'move' | 'resize';

interface Drag {
  kind: DragKind;
  pointer: number;
  x: number;
  y: number;
  rect: Rect;
  box: Box;
  /** Plek en maat van vóór het slepen. */
  before: FloatLayout | null;
}

export function loadLayout(key: string): FloatLayout | null {
  try {
    return parseLayout(JSON.parse(localStorage.getItem(key) ?? 'null'));
  } catch {
    return null;
  }
}

function saveLayout(key: string, layout: FloatLayout | null) {
  try {
    if (layout) localStorage.setItem(key, JSON.stringify(layout));
    else localStorage.removeItem(key);
  } catch {
    // alleen een gemak
  }
}

/**
 * Een paneel dat boven de tafel zweeft (chat, advies): te verslepen en te schalen met muis, vinger of
 * pijltjestoetsen. Plek en maat worden per apparaat onthouden onder `key`. Het paneel staat binnen zijn
 * ouder (de tafel); zonder `floating` (telefoon) doet dit niets.
 *
 * `sizeHeight: false`: schalen verandert alleen de breedte (de hoogte volgt de inhoud).
 */
export function useFloatingPanel(key: string, { floating, sizeHeight = true }: { floating: boolean; sizeHeight?: boolean }) {
  const [layout, setLayout] = useState<FloatLayout | null>(() => loadLayout(key));
  const [dragging, setDragging] = useState<DragKind | null>(null);
  const element = useRef<HTMLElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const placed = floating && layout !== null;

  // Waar staat het paneel nu, ten opzichte van de tafel?
  const measure = (): { rect: Rect; box: Box } | null => {
    const el = element.current;
    const table = el?.parentElement;
    if (!el || !table) return null;
    const t = table.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      rect: { left: r.left - t.left, top: r.top - t.top, width: r.width, height: r.height },
      box: { width: t.width, height: t.height },
    };
  };

  const next = (kind: DragKind, rect: Rect, box: Box, dx: number, dy: number, before = layout): FloatLayout => {
    if (kind === 'move') return toLayout(movePanel(rect, box, dx, dy), box, { w: before?.w ?? null, h: before?.h ?? null });
    const r = resizePanel(rect, box, dx, sizeHeight ? dy : 0);
    return toLayout(r, box, { w: r.width, h: sizeHeight ? r.height : null });
  };

  const commit = (l: FloatLayout | null) => {
    setLayout(l);
    saveLayout(key, l);
  };

  const onPointerDown = (kind: DragKind) => (e: PointerEvent<HTMLElement>) => {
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
  const onKeyDown = (kind: DragKind) => (e: KeyboardEvent<HTMLElement>) => {
    const step = e.shiftKey ? KEY_STEP * 3 : KEY_STEP;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!delta) return;
    e.preventDefault();
    const m = measure();
    if (m) commit(next(kind, m.rect, m.box, delta[0]!, delta[1]!));
  };

  return {
    layout,
    placed,
    dragging,
    /** Als `ref` op het paneel (of het ingeklapte knopje). */
    ref: (el: HTMLElement | null) => {
      element.current = el;
    },
    /** Props voor de greep (verplaatsen) of het hoekje (schalen). */
    handle: (kind: DragKind) => ({
      onPointerDown: onPointerDown(kind),
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onKeyDown: onKeyDown(kind),
    }),
    /** Terug naar de standaardplek en -maat. */
    reset: () => commit(null),
  };
}
