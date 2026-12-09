import { useEffect, useMemo, useRef, useState } from 'react';
import { encode } from 'uqr';
import { seatLink } from '../online/session';

/** QR-code als SVG: één pad met een vierkantje per donkere module, op wit (ook in het donker scanbaar). */
export function QrCode({ text, label, size = 224 }: { text: string; label: string; size?: number }) {
  const { path, modules } = useMemo(() => {
    const { data } = encode(text, { ecc: 'M', border: 2 });
    let d = '';
    data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { path: d, modules: data.length };
  }, [text]);
  return (
    <svg className="qr" role="img" aria-label={label} viewBox={`0 0 ${modules} ${modules}`} width={size} height={size} shapeRendering="crispEdges">
      <rect width={modules} height={modules} fill="#fff" />
      <path d={path} fill="#1b1209" />
    </svg>
  );
}

interface Props {
  code: string;
  token: string;
  /** Jouw naam in deze kamer. */
  name: string;
  onClose: () => void;
}

/**
 * Verder op je telefoon (of een ander apparaat): een QR-code en een persoonlijke link naar jouw plek.
 * Opent het andere apparaat de link, dan speelt het daar verder en stopt het hier.
 */
export function OtherDeviceDialog({ code, token, name, onClose }: Props) {
  const link = seatLink(code, token);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="device-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog device-dialog" ref={ref} tabIndex={-1}>
        <div className="dialog-head">
          <h2 id="device-title">Verder op je telefoon</h2>
          <button type="button" onClick={onClose}>
            Sluiten
          </button>
        </div>
        <p>
          Scan deze code met de camera van je telefoon. Je speelt daar verder als <strong>{name}</strong>, op dezelfde plek
          met dezelfde kaarten. Hier stopt het spel dan.
        </p>
        <div className="qr-frame">
          <QrCode text={link} label={`QR-code: verder spelen als ${name} in kamer ${code}`} />
        </div>
        <div className="button-row">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(link).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? 'Link gekopieerd' : 'Kopieer link'}
          </button>
          {canShare && (
            <button
              type="button"
              onClick={() => {
                navigator.share({ title: 'Eiland', text: `Mijn plek in kamer ${code}`, url: link }).catch(() => {
                  // Delen geannuleerd: niets aan de hand.
                });
              }}
            >
              Stuur naar jezelf…
            </button>
          )}
        </div>
        <p className="device-warning small">
          Dit is je persoonlijke sleutel: wie deze link of code heeft, speelt op jouw plek. Deel hem niet met anderen. Terug
          naar dit scherm? Klik hier dan op <em>Hier verder spelen</em>.
        </p>
      </div>
    </div>
  );
}
