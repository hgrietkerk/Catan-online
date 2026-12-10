import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export interface MenuItem {
  label: string;
  icon: string;
  /** Staat dit onderdeel nu open (bijv. de zijlade op dit tabblad)? */
  open: boolean;
  onSelect: () => void;
}

interface Props {
  /** Onderdelen die je opent, zoals de tabbladen van de zijlade. */
  items: MenuItem[];
  /** Instellingen die je aan- of uitzet (bijv. "Handen afschermen"); het menu blijft dan open. */
  extra?: ReactNode;
  /** De knop onderaan: "Naar startscherm" (online) of "Nieuw spel" (aan één scherm). */
  leave: { label: string; onClick: () => void };
  /** Online, klein onder de knop (vraagt nog om bevestiging): de host stopt het spel voor iedereen, een ander stapt uit. */
  end?: { label: string; onClick: () => void };
  /** Begint opengeklapt (voor tests). */
  defaultOpen?: boolean;
}

/**
 * De knop "Menu" in de kopbalk met een uitklapmenu: spelers, gesprek en logboek (de zijlade), en onderaan
 * naar het startscherm. Sluit met Escape, met een tik ernaast of na een keuze.
 */
export function GameMenu({ items, extra, leave, end, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    // Meteen naar de eerste keuze, zodat je met Tab en Enter verder kunt.
    panel.current?.querySelector<HTMLElement>('button, input')?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div
      className="game-menu"
      ref={root}
      onBlur={(e) => {
        // Met Tab het menu uit: dicht.
        if (open && e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="bar-button menu-button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        Menu
        <svg className="menu-chevron" viewBox="0 0 12 8" width="12" height="8" aria-hidden>
          <path d="M1.5 1.5 6 6l4.5-4.5" />
        </svg>
      </button>
      {open && (
        <div ref={panel} id={id} className="menu-panel">
          <div className="menu-items">
            {items.map((item) => (
              <button key={item.label} type="button" className="menu-item" aria-pressed={item.open} onClick={pick(item.onSelect)}>
                <span className="menu-icon" aria-hidden>
                  {item.icon}
                </span>
                <span className="menu-label">{item.label}</span>
                {item.open && <span className="menu-state">open</span>}
              </button>
            ))}
          </div>
          {extra && <div className="menu-extra">{extra}</div>}
          <button type="button" className="menu-leave" onClick={pick(leave.onClick)}>
            {leave.label}
          </button>
          {end && (
            <button type="button" className="menu-end" onClick={pick(end.onClick)}>
              {end.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
