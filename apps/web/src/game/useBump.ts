import { useRef, type RefObject } from 'react';
import { useBrowserLayoutEffect } from './useBrowserLayoutEffect';

/**
 * Een tikje als een teller omhoog gaat (een oogstkaart landt in je hand of bij een stoel, of je krijgt er
 * een bij een ruil). Niet bij het laden en niet bij *verminderde beweging*.
 */
export function useBump(ref: RefObject<Element | null>, count: number) {
  const last = useRef(count);
  useBrowserLayoutEffect(() => {
    const up = count > last.current;
    last.current = count;
    const el = ref.current;
    if (!up || !el || typeof el.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16) translateY(-3px)', offset: 0.35 }, { transform: 'scale(1)' }], {
      duration: 380,
      easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)',
    });
  }, [count]);
}
