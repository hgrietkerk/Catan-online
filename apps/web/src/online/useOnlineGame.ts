import { useEffect, useRef, useState } from 'react';
import { OnlineClient, type Intent, type OnlineSnapshot } from './client';

/** React-koppeling rond `OnlineClient`: één verbinding zolang het scherm open is. */
export function useOnlineGame(intent: Intent) {
  const clientRef = useRef<OnlineClient | null>(null);
  const [snapshot, setSnapshot] = useState<OnlineSnapshot | null>(null);

  useEffect(() => {
    const client = new OnlineClient(intent, setSnapshot);
    clientRef.current = client;
    setSnapshot(client.state);
    return () => client.dispose();
    // Het intent verandert niet zolang dit scherm bestaat (het scherm krijgt een nieuwe key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { snapshot, client: clientRef.current };
}
