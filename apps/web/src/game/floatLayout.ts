import type { CSSProperties } from 'react';

/**
 * Plek en grootte van een zwevend paneel (de chat aan tafel), los van de schermgrootte.
 *
 * De plek is een deel van de vrije ruimte: x = 0 is tegen de linkerkant, x = 1 tegen de rechterkant.
 * Wordt het venster smaller of breder, dan blijft een paneel dat rechtsonder stond dus rechtsonder,
 * en kan het nooit buiten beeld raken.
 */
export interface FloatLayout {
  x: number;
  y: number;
  /** Breedte en hoogte in pixels; `null` = de standaardmaat. */
  w: number | null;
  h: number | null;
}

export interface Box {
  width: number;
  height: number;
}

/** Plek en maat in pixels, gemeten vanaf de linkerbovenhoek van de tafel. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Afstand tot de rand van de tafel. */
export const FLOAT_MARGIN = 6;
/** Kleiner dan dit kan het paneel niet (tenzij de tafel zelf kleiner is). */
export const FLOAT_MIN: Box = { width: 240, height: 150 };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Verschuif het paneel, maar binnen de tafel. */
export function movePanel(r: Rect, box: Box, dx: number, dy: number): Rect {
  return {
    ...r,
    left: clamp(r.left + dx, FLOAT_MARGIN, box.width - FLOAT_MARGIN - r.width),
    top: clamp(r.top + dy, FLOAT_MARGIN, box.height - FLOAT_MARGIN - r.height),
  };
}

/** Maak het paneel groter of kleiner vanuit de hoek rechtsonder; de linkerbovenhoek blijft staan. */
export function resizePanel(r: Rect, box: Box, dw: number, dh: number): Rect {
  const maxW = box.width - FLOAT_MARGIN - r.left;
  const maxH = box.height - FLOAT_MARGIN - r.top;
  return {
    ...r,
    width: clamp(r.width + dw, Math.min(FLOAT_MIN.width, maxW), maxW),
    height: clamp(r.height + dh, Math.min(FLOAT_MIN.height, maxH), maxH),
  };
}

/** Van pixels naar een plek die meeschaalt; `size` is de maat die bewaard wordt (of `null`). */
export function toLayout(r: Rect, box: Box, size: { w: number | null; h: number | null }): FloatLayout {
  const part = (pos: number, free: number) => (free > 0 ? clamp((pos - FLOAT_MARGIN) / free, 0, 1) : 0);
  const round = (n: number) => Math.round(n * 10000) / 10000;
  return {
    x: round(part(r.left, box.width - 2 * FLOAT_MARGIN - r.width)),
    y: round(part(r.top, box.height - 2 * FLOAT_MARGIN - r.height)),
    w: size.w === null ? null : Math.round(size.w),
    h: size.h === null ? null : Math.round(size.h),
  };
}

/**
 * De plek als CSS, zonder iets te hoeven meten: `left` schuift mee met de tafel en `translate`
 * (in procenten van het paneel zelf) trekt er het juiste deel van de eigen breedte af.
 */
export function floatStyle(l: FloatLayout, sized = true): CSSProperties {
  const m = FLOAT_MARGIN;
  const style: CSSProperties = {
    left: `calc(${m}px + (100% - ${2 * m}px) * ${l.x})`,
    top: `calc(${m}px + (100% - ${2 * m}px) * ${l.y})`,
    transform: `translate(${-l.x * 100}%, ${-l.y * 100}%)`,
  };
  if (!sized) return style;
  if (l.w !== null) Object.assign(style, { width: `${l.w}px`, maxWidth: `calc(100% - ${2 * m}px)` });
  if (l.h !== null) Object.assign(style, { height: `${l.h}px`, maxHeight: `calc(100% - ${2 * m}px)` });
  return style;
}

/** Een bewaarde plek controleren; alles wat niet klopt telt als "nog niets aangepast". */
export function parseLayout(raw: unknown): FloatLayout | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { x, y, w, h } = raw as Record<string, unknown>;
  const part = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;
  const size = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 100 && v <= 4000);
  if (!part(x) || !part(y) || !size(w) || !size(h)) return null;
  return { x: x as number, y: y as number, w: w as number | null, h: h as number | null };
}
