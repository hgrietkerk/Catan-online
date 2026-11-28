import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CallManager, type CallState } from './call';
import type { OnlineClient, OnlineSnapshot } from './client';

const IDLE: CallState = { joined: false, busy: false, mic: true, cam: false, local: null, peers: [], speaking: new Set(), error: null };
const noop = () => () => undefined;

/** React-koppeling rond `CallManager`: één gesprek zolang het online scherm open is (lobby én spel). */
export function useCall(client: OnlineClient | null, snapshot: OnlineSnapshot | null) {
  const [manager, setManager] = useState<CallManager | null>(null);

  useEffect(() => {
    if (!client) return;
    const m = new CallManager({
      setCall: (joined, mic, cam) => client.setCall(joined, mic, cam),
      sendSignal: (to, data) => client.sendSignal(to, data),
    });
    client.onSignal((from, data) => void m.handleSignal(from, data));
    setManager(m);
    return () => {
      client.onSignal(null);
      m.dispose();
    };
  }, [client]);

  const state = useSyncExternalStore(manager?.subscribe ?? noop, manager?.getState ?? (() => IDLE));

  const room = snapshot?.room ?? null;
  const me = room?.players.find((p) => p.id === room.you) ?? null;
  const inCallKey = room?.players.filter((p) => p.call).map((p) => p.key).join(',') ?? '';
  const iceServers = snapshot?.iceServers;
  useEffect(() => {
    manager?.setRoom(me?.key ?? null, inCallKey ? inCallKey.split(',') : [], iceServers ?? []);
  }, [manager, me?.key, inCallKey, iceServers]);

  // Na een weggevallen verbinding met de server weet die niet meer dat wij meedoen.
  const meMissing = Boolean(me && !me.call);
  const online = snapshot?.status === 'open';
  useEffect(() => {
    if (state.joined && meMissing && online) manager?.announce();
  }, [manager, state.joined, meMissing, online]);

  const [volumes, setVolumes] = useState<Record<string, number>>({});
  return useMemo(
    () => ({
      state,
      join: () => void manager?.join(),
      leave: () => manager?.leave(),
      toggleMic: () => manager?.toggleMic(),
      toggleCam: () => void manager?.toggleCam(),
      volumes,
      setVolume: (key: string, v: number) => setVolumes((old) => ({ ...old, [key]: v })),
    }),
    [state, manager, volumes],
  );
}

export type CallControls = ReturnType<typeof useCall>;
