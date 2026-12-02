import type { PushPayload, PushSubscriptionData } from '@catan-online/protocol';
import webpush from 'web-push';
import type { Notifier } from './rooms.js';
import type { RoomStore } from './store.js';

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

const isKeys = (v: unknown): v is VapidKeys =>
  typeof v === 'object' && v !== null && typeof (v as VapidKeys).publicKey === 'string' && typeof (v as VapidKeys).privateKey === 'string';

/**
 * Pushmeldingen via Web Push (gratis, zonder telefoonnummer of e-mailadres):
 * de browser van de speler geeft een abonnement, de server stuurt daar een
 * versleuteld bericht naartoe via de pushdienst van de browser (Google, Apple,
 * Mozilla).
 *
 * Sleutels (VAPID): uit `VAPID_PUBLIC_KEY` en `VAPID_PRIVATE_KEY`, anders één
 * keer gemaakt en in de opslag bewaard (met Postgres blijven abonnementen dus
 * geldig na een herstart). `PUSH_NOTIFICATIONS=off` zet het uit.
 */
export async function createPushNotifier(
  store: RoomStore,
  env: NodeJS.ProcessEnv,
  log: (message: string) => void,
): Promise<{ notify: Notifier; publicKey: string } | null> {
  if (env.PUSH_NOTIFICATIONS === 'off') {
    log('pushmeldingen staan uit (PUSH_NOTIFICATIONS=off)');
    return null;
  }

  let keys: VapidKeys | null = null;
  const fromEnv = { publicKey: env.VAPID_PUBLIC_KEY?.trim() ?? '', privateKey: env.VAPID_PRIVATE_KEY?.trim() ?? '' };
  if (fromEnv.publicKey && fromEnv.privateKey) {
    keys = fromEnv;
  } else {
    try {
      const saved = await store.getConfig('vapid');
      if (isKeys(saved)) {
        keys = saved;
      } else {
        keys = webpush.generateVAPIDKeys();
        await store.setConfig('vapid', keys);
        log(`nieuwe sleutels voor pushmeldingen gemaakt (${store.kind === 'postgres' ? 'bewaard in de database' : 'alleen in het geheugen'})`);
      }
    } catch (err) {
      log(`pushmeldingen niet beschikbaar: ${(err as Error).message}`);
      return null;
    }
  }

  // Wie stuurt de meldingen: een https-adres of mailto (Apple eist een geldige waarde).
  const domain = env.RAILWAY_PUBLIC_DOMAIN?.trim();
  const subject = env.VAPID_SUBJECT?.trim() || (domain ? `https://${domain}` : 'mailto:eiland@example.invalid');
  try {
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  } catch (err) {
    log(`pushmeldingen niet beschikbaar: ${(err as Error).message}`);
    return null;
  }

  // Achter een uitgaande proxy (bijv. in een bedrijfsnetwerk) via die proxy versturen.
  const proxy = env.HTTPS_PROXY || env.https_proxy || undefined;
  let failures = 0;
  const notify: Notifier = async (subscription: PushSubscriptionData, payload: PushPayload) => {
    try {
      // TTL: een melding die een dag niet bezorgd kon worden, is niet meer nuttig.
      await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: 24 * 3600, urgency: 'high', ...(proxy ? { proxy } : {}) });
      return 'sent';
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone';
      if (++failures <= 5 || failures % 100 === 0) log(`pushmelding mislukt (${status ?? (err as Error).message})`);
      return 'failed';
    }
  };
  return { notify, publicKey: keys.publicKey };
}
