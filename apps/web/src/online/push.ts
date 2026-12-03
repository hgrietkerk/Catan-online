import type { PushSubscriptionData } from '@catan-online/protocol';

/**
 * Pushmeldingen in de browser ("seintje als je aan de beurt bent"), via een
 * service worker. Werkt in Chrome, Edge en Firefox (computer en Android) en in
 * Safari; op een iPhone/iPad alleen als Eiland op het beginscherm staat.
 */
export type PushSupport = 'ok' | 'unsupported' | 'needs-install';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function pushSupport(): PushSupport {
  const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
  if (ok) return 'ok';
  return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
}

export const isIphone = isIos;

function base64UrlToBytes(value: string): Uint8Array {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function bytesToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  return btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toData(sub: PushSubscription): PushSubscriptionData | null {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  return json.endpoint && p256dh && auth ? { endpoint: json.endpoint, keys: { p256dh, auth } } : null;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  return existing ?? navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

/** Het bestaande abonnement van deze browser (als seintjes al aan staan en bij deze server horen). */
export async function currentSubscription(publicKey: string): Promise<PushSubscriptionData | null> {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub || bytesToBase64Url(sub.options.applicationServerKey) !== publicKey) return null;
  return toData(sub);
}

/** Toestemming vragen en aanmelden. Gooit `denied` of `dismissed` als de speler geen toestemming geeft. */
export async function subscribe(publicKey: string): Promise<PushSubscriptionData> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'denied' : 'dismissed');
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Hoort het abonnement bij andere sleutels (bijv. een andere server), dan opnieuw.
  if (sub && bytesToBase64Url(sub.options.applicationServerKey) !== publicKey) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
  const data = toData(sub);
  if (!data) throw new Error('unsupported');
  return data;
}

/** Seintjes in deze browser uitzetten (voor alle spellen). */
export async function unsubscribe(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  await sub?.unsubscribe();
}
