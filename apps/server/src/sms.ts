import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Sms-seintjes via Telnyx: een korte sms als je in een spel op je gemak iets moet doen en Eiland niet open hebt.
 * De afzender is een naam ("Eiland", alfanumeriek): daar kun je niet op antwoorden. Uitzetten gaat in Eiland.
 */
export type SmsResult = 'sent' | 'failed';
/** Verstuurt één sms naar `to` (`+316…`). */
export type SmsSender = (to: string, text: string) => Promise<SmsResult>;

/** Hooguit één sms-deel (160 tekens), zodat elk seintje één sms kost. */
export const SMS_MAX_LENGTH = 160;

/** De tekens die in één gewone sms passen (GSM 03.38, zonder de uitbreiding met dubbele tekens). */
const GSM =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_SET = new Set(GSM);
const REPLACE: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '–': '-',
  '—': '-',
  '…': '...',
  '·': '-',
  '•': '*',
  '\t': ' ',
};

/**
 * Maakt een tekst geschikt voor één gewone sms: letters met een accent die niet in de sms-tekenset staan
 * worden een gewone letter (ë → e), en emoji en andere tekens vallen weg.
 * Eén teken buiten de tekenset zou de sms anders 70 tekens lang maken (of in stukken laten gaan).
 */
export function smsSafe(text: string): string {
  let out = '';
  for (const ch of text) {
    if (GSM_SET.has(ch)) out += ch;
    else if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else {
      const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      if ([...plain].every((c) => GSM_SET.has(c))) out += plain;
    }
  }
  return out.replace(/ {2,}/g, ' ').trim();
}

/** `tekst` + (als die er is) de link, samen hooguit 160 tekens; de tekst wordt zo nodig ingekort, de link nooit. */
export function smsText(text: string, link?: string | null): string {
  const body = smsSafe(text);
  const tail = link ? ` ${link}` : '';
  const room = SMS_MAX_LENGTH - tail.length;
  const short = body.length <= room ? body : `${body.slice(0, Math.max(0, room - 3)).trimEnd()}...`;
  return `${short}${tail}`;
}

/**
 * Geheim voor het bewijs dat een nummer bevestigd is, afgeleid van de API-sleutel: zonder sleutel geen sms,
 * en een nieuwe sleutel betekent alleen dat spelers hun nummer één keer opnieuw bevestigen.
 */
export function smsSecretFrom(apiKey: string): string {
  return createHash('sha256').update(`eiland-sms|${apiKey}`).digest('base64url');
}

/** Bewijs dat `phone` met een code bevestigd is (de browser bewaart het, zodat het voor al je spellen geldt). */
export function smsProof(secret: string, phone: string): string {
  return createHmac('sha256', secret).update(phone).digest('base64url').slice(0, 32);
}

export function checkSmsProof(secret: string, phone: string, proof: string): boolean {
  const expected = Buffer.from(smsProof(secret, phone));
  const given = Buffer.from(proof);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: 'numeric', hourCycle: 'h23' });

/** Het uur (0–23) in Nederland. */
export function dutchHour(ms: number): number {
  return Number(HOUR.format(ms));
}

/** Stille uren: van `from` uur 's avonds tot `to` uur 's ochtends (Nederlandse tijd) geen sms. */
export interface QuietHours {
  from: number;
  to: number;
}

const isQuiet = (hour: number, q: QuietHours) => (q.from > q.to ? hour >= q.from || hour < q.to : hour >= q.from && hour < q.to);

/** In de stille uren: het eerste moment daarna (op 5 minuten nauwkeurig); anders `null`. */
export function quietUntil(ms: number, quiet: QuietHours | null): number | null {
  if (!quiet || !isQuiet(dutchHour(ms), quiet)) return null;
  const step = 5 * 60_000;
  let t = Math.ceil(ms / step) * step;
  for (let i = 0; i < 24 * 12 && isQuiet(dutchHour(t), quiet); i++) t += step;
  return t;
}

/** Afzendernaam voor Telnyx: 1–11 letters, cijfers of spaties, met minstens één letter. */
export function validSender(from: string): boolean {
  return /^[A-Za-z0-9 ]{1,11}$/.test(from) && /[A-Za-z]/.test(from);
}

/**
 * Verstuurt sms'jes via de Telnyx Messaging API (`POST /v2/messages`) met een alfanumerieke afzender.
 * Het messaging profile moet die afzender toestaan. Fouten komen in de log, zonder het telefoonnummer.
 */
export function telnyxSender(options: {
  apiKey: string;
  profileId: string;
  from: string;
  log: (message: string) => void;
  fetch?: typeof fetch;
}): SmsSender {
  const doFetch = options.fetch ?? fetch;
  let failures = 0;
  return async (to, text) => {
    try {
      const res = await doFetch('https://api.telnyx.com/v2/messages', {
        method: 'POST',
        headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: options.from, to, text, messaging_profile_id: options.profileId }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return 'sent';
      let detail = '';
      try {
        const body = (await res.json()) as { errors?: { title?: string; detail?: string }[] };
        const first = body.errors?.[0];
        detail = first ? `: ${first.title ?? ''}${first.detail ? ` (${first.detail})` : ''}` : '';
      } catch {
        // geen JSON
      }
      if (++failures <= 10 || failures % 100 === 0) options.log(`sms mislukt (HTTP ${res.status}${detail})`);
      return 'failed';
    } catch (err) {
      if (++failures <= 10 || failures % 100 === 0) options.log(`sms mislukt (${(err as Error).message})`);
      return 'failed';
    }
  };
}
