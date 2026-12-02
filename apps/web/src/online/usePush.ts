import { useCallback, useEffect, useState } from 'react';
import type { OnlineClient } from './client';
import { currentSubscription, pushSupport, subscribe, unsubscribe } from './push';

/**
 * - `unsupported` / `needs-install`: deze browser kan geen meldingen (iPhone: eerst op het beginscherm zetten);
 * - `no-server`: de server stuurt geen meldingen;
 * - `denied`: geblokkeerd in de browser;
 * - `off` / `on` / `busy` / `checking`.
 */
export type PushStatus = 'checking' | 'unsupported' | 'needs-install' | 'no-server' | 'denied' | 'off' | 'on' | 'busy';

export interface PushControls {
  status: PushStatus;
  error: string | null;
  enable: () => void;
  disable: () => void;
}

/**
 * Seintjes als je aan de beurt bent. Staan ze in deze browser al aan, dan
 * wordt het abonnement meteen aan deze kamer doorgegeven (één keer aanzetten
 * geldt voor al je spellen).
 */
export function usePush(client: OnlineClient | null, pushKey: string | null, isPlayer: boolean): PushControls {
  const [status, setStatus] = useState<PushStatus>('checking');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const support = pushSupport();
      if (support !== 'ok') return setStatus(support);
      if (!pushKey) return setStatus('no-server');
      if (Notification.permission === 'denied') return setStatus('denied');
      const sub = await currentSubscription(pushKey).catch(() => null);
      if (cancelled) return;
      if (sub && isPlayer) client?.setPush(sub);
      setStatus(sub ? 'on' : 'off');
    })();
    return () => {
      cancelled = true;
    };
  }, [client, pushKey, isPlayer]);

  const enable = useCallback(() => {
    if (!pushKey || !client) return;
    setStatus('busy');
    setError(null);
    subscribe(pushKey)
      .then((sub) => {
        client.setPush(sub);
        setStatus('on');
      })
      .catch((err: Error) => {
        if (err.message === 'denied') return setStatus('denied');
        setStatus('off');
        if (err.message !== 'dismissed') {
          setError('Aanmelden voor seintjes lukte niet. In een privé- of incognitovenster kan het niet; probeer het in een gewoon venster.');
        }
      });
  }, [client, pushKey]);

  const disable = useCallback(() => {
    setStatus('busy');
    void unsubscribe()
      .catch(() => undefined)
      .then(() => {
        client?.setPush(null);
        setStatus('off');
      });
  }, [client]);

  return { status, error, enable, disable };
}
