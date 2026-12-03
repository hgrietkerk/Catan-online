import type { IncomingMessage } from 'node:http';
import { inviteDescription, inviteTitle, turnNudgeDescription, turnNudgeTitle, type RoomPreview } from '@catan-online/protocol';

/** Tekst veilig in een HTML-attribuut zetten. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * Het openbare adres waarop de bezoeker de site opende (achter de proxy van
 * Railway: `x-forwarded-proto` en `host`). `null` als de host er vreemd uitziet.
 */
export function publicOrigin(req: IncomingMessage): string | null {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim();
  const host = first(req.headers['x-forwarded-host']) ?? first(req.headers.host);
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const proto = first(req.headers['x-forwarded-proto']) === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

function setMeta(html: string, attr: 'name' | 'property', key: string, value: string): string {
  const pattern = new RegExp(`(<meta ${attr}="${key.replace(/[.:]/g, '\\$&')}" content=")[^"]*(")`);
  return html.replace(pattern, (_, before: string, after: string) => before + escapeHtml(value) + after);
}

/**
 * Vult het linkvoorbeeld (Open Graph) in `index.html` in. WhatsApp, Signal,
 * iMessage en Telegram halen bij het versturen van een link deze tags op en
 * tonen dan titel, beschrijving en plaatje. Voor een uitnodiging (`?kamer=…`)
 * wordt dat "Hans nodigt je uit voor een rondje Eiland" met de instellingen; voor een seintje
 * aan wie aan zet is (`&beurt=…`, `turn` is dan diens naam) "Hermen, je bent aan zet in Eiland".
 */
export function renderLinkPreview(
  html: string,
  { origin, path, preview, turn = null }: { origin: string | null; path: string; preview: RoomPreview | null; turn?: string | null },
): string {
  let out = html;
  if (preview && preview.status !== 'finished') {
    const nudge = turn !== null && preview.status === 'playing';
    const title = nudge ? turnNudgeTitle(turn) : inviteTitle(preview.host);
    const description = nudge ? turnNudgeDescription(preview.code) : inviteDescription(preview);
    out = setMeta(out, 'property', 'og:title', title);
    out = setMeta(out, 'property', 'og:description', description);
    out = setMeta(out, 'name', 'description', description);
  }
  if (origin) {
    // Plaatje en adres moeten volledige URL's zijn.
    out = out.replace(/(<meta property="og:image" content=")\/([^"]*")/, (_, before: string, rest: string) => `${before}${origin}/${rest}`);
    out = out.replace('<!-- /linkvoorbeeld -->', `<meta property="og:url" content="${escapeHtml(origin + path)}" />\n    <!-- /linkvoorbeeld -->`);
  }
  return out;
}

/**
 * Eenvoudige limiet per IP-adres (token bucket), zodat niemand met de
 * kamersamenvatting alle kamercodes kan aflopen.
 */
export function createLookupLimiter({ burst = 30, perSecond = 0.5, now = Date.now } = {}) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  return function allow(key: string): boolean {
    const t = now();
    if (buckets.size > 10_000) {
      for (const [k, b] of buckets) if (t - b.at > 60_000) buckets.delete(k);
    }
    const b = buckets.get(key) ?? { tokens: burst, at: t };
    b.tokens = Math.min(burst, b.tokens + ((t - b.at) / 1000) * perSecond);
    b.at = t;
    buckets.set(key, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  };
}

/** IP-adres van de bezoeker (achter de proxy: het eerste adres in `x-forwarded-for`). */
export function clientAddress(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first || req.socket.remoteAddress || 'onbekend';
}
