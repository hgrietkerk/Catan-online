import type { Banner } from '@catan-online/protocol';
import type { SkyMessage } from './seaLife';

/** Spandoeken van de server als berichten voor het vliegtuigje (alleen wat nog vliegt). */
export function skyMessages(banners: Banner[] | undefined, now: number): SkyMessage[] {
  return (banners ?? []).filter((b) => b.until > now).map(({ id, from, text, until }) => ({ id, from, text, until }));
}

/** "nog 1 minuut", "nog 35 minuten", "nog 1 uur", "nog 1 uur 35 min". */
export function timeLeft(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return minutes === 1 ? 'nog 1 minuut' : `nog ${minutes} minuten`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `nog ${hours} uur ${rest} min` : `nog ${hours} uur`;
}
