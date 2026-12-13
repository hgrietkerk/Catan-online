import { normalizePhone, SMS_CODE_LENGTH, type SmsReply } from '@catan-online/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OnlineClient } from './client';

/**
 * - `unavailable`: de server stuurt geen sms (of je kijkt alleen mee);
 * - `off`: nummer invullen; `sending`: de code wordt verstuurd;
 * - `code`: code invullen; `checking`: de code wordt gecontroleerd;
 * - `on`: sms staat aan.
 */
export type SmsStatus = 'unavailable' | 'off' | 'sending' | 'code' | 'checking' | 'on';

export interface SmsControls {
  status: SmsStatus;
  /** Het nummer (`+316…`) waar de code heen ging of waarvoor de sms aan staat. */
  phone: string | null;
  error: string | null;
  requestCode: (input: string) => void;
  verify: (code: string) => void;
  /** Terug naar nummer invullen (ander nummer, of een nieuwe code). */
  restart: () => void;
  disable: () => void;
}

/** In deze browser onthouden: het bevestigde nummer met het bewijs van de server, of dat je de sms uitzette. */
type Stored = { phone: string; proof: string } | { off: true };
const KEY = 'eiland.sms';

export function readStoredSms(): Stored | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    if (raw && raw.off === true) return { off: true };
    if (raw && typeof raw.phone === 'string' && typeof raw.proof === 'string' && normalizePhone(raw.phone)) {
      return { phone: raw.phone, proof: raw.proof };
    }
  } catch {
    // geen opslag (privévenster) of kapotte waarde
  }
  return null;
}

function store(value: Stored | null) {
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch {
    // niet erg: dan geldt het alleen voor deze kamer
  }
}

/**
 * Sms-seintjes. Eén keer je nummer bevestigen (met een code per sms) geldt voor al je spellen in deze
 * browser: het bewijs van de server wordt bewaard en aan elke kamer doorgegeven. Uitzetten geldt ook
 * overal: elke kamer die je daarna opent, vergeet je nummer.
 */
export function useSms(
  client: OnlineClient | null,
  available: boolean,
  isPlayer: boolean,
  reply: (SmsReply & { at: number }) | null,
): SmsControls {
  const [status, setStatus] = useState<SmsStatus>('unavailable');
  const [phone, setPhone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  // Bij binnenkomen: wat deze browser weet, doorgeven aan deze kamer.
  useEffect(() => {
    if (!client || !available || !isPlayer) return setStatus('unavailable');
    const stored = readStoredSms();
    if (stored && 'phone' in stored) {
      client.setSms(stored);
      setPhone(stored.phone);
      setStatus('on');
    } else {
      if (stored) client.setSms(null);
      setStatus('off');
    }
  }, [client, available, isPlayer]);

  // Antwoorden van de server.
  useEffect(() => {
    if (!reply) return;
    if (reply.status === 'codeSent') {
      setPhone(reply.phone);
      setError(null);
      setStatus('code');
    } else if (reply.status === 'on') {
      if (reply.proof) store({ phone: reply.phone, proof: reply.proof });
      setPhone(reply.phone);
      setError(null);
      setStatus('on');
    } else if (reply.status === 'invalid') {
      store(null);
      setError('Bevestig je nummer nog een keer, dan staat de sms weer aan.');
      setStatus('off');
    } else {
      setError(reply.message);
      const now = statusRef.current;
      if (now === 'sending') setStatus('off');
      else if (now === 'checking') setStatus('code');
    }
  }, [reply]);

  const requestCode = useCallback(
    (input: string) => {
      const number = normalizePhone(input);
      if (!number) return setError('Vul een Nederlands mobiel nummer in, bijvoorbeeld 06 12345678.');
      if (!client) return;
      setError(null);
      setPhone(number);
      setStatus('sending');
      client.requestSmsCode(number);
    },
    [client],
  );

  const verify = useCallback(
    (input: string) => {
      const code = input.replace(/\s/g, '');
      if (!new RegExp(`^\\d{${SMS_CODE_LENGTH}}$`).test(code)) return setError(`De code bestaat uit ${SMS_CODE_LENGTH} cijfers.`);
      if (!client) return;
      setError(null);
      setStatus('checking');
      client.verifySmsCode(code);
    },
    [client],
  );

  const restart = useCallback(() => {
    setError(null);
    setStatus('off');
  }, []);

  const disable = useCallback(() => {
    store({ off: true });
    client?.setSms(null);
    setError(null);
    setStatus('off');
  }, [client]);

  return { status, phone, error, requestCode, verify, restart, disable };
}
