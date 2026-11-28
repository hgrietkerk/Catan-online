import type { RoomInfo } from '@catan-online/protocol';
import { useEffect, useRef } from 'react';
import type { CallControls } from '../online/useCall';
import { PlayerDot } from './Panels';

interface Props {
  call: CallControls;
  room: RoomInfo;
  /** Namen van gedempte spelers: hun geluid staat uit. */
  muted?: Set<string>;
  /** In de lobby hebben spelers nog geen kleur. */
  colors?: boolean;
}

const STATE_LABEL: Partial<Record<RTCPeerConnectionState, string>> = {
  new: 'verbinden…',
  connecting: 'verbinden…',
  disconnected: 'verbinding hapert…',
  failed: 'geen verbinding',
};

/** Spraak en video: meedoen, microfoon, camera, volume per speler en (als er camera's aan staan) beeld. */
export function CallPanel({ call, room, muted, colors = true }: Props) {
  const { state } = call;
  const me = room.players.find((p) => p.id === room.you);
  const others = room.players.filter((p) => p.id !== room.you && !p.bot);
  const inCall = room.players.filter((p) => p.call);
  if (!me) return null; // toeschouwers doen niet mee

  const peerOf = (key: string) => state.peers.find((p) => p.key === key);
  const tiles = [
    ...(state.cam && state.local ? [{ key: me.key, name: 'Jij', stream: state.local, mine: true, id: me.id }] : []),
    ...others.flatMap((p) => {
      const peer = peerOf(p.key);
      return p.call?.cam && peer ? [{ key: p.key, name: p.name, stream: peer.stream, mine: false, id: p.id }] : [];
    }),
  ];

  return (
    <section className="call" aria-label="Spraak en video">
      <h3>🎙️ Spraak en video</h3>
      {!state.joined ? (
        <>
          <p className="muted small">
            {inCall.length > 0
              ? `In gesprek: ${inCall.map((p) => p.name).join(', ')}.`
              : 'Praat met je medespelers terwijl je speelt. Je microfoon gaat pas aan als je meedoet.'}
          </p>
          <button type="button" className="primary" disabled={state.busy} onClick={call.join}>
            {state.busy ? 'Toestemming vragen…' : inCall.length > 0 ? 'Meedoen met het gesprek' : 'Start spraakgesprek'}
          </button>
        </>
      ) : (
        <>
          <div className="call-controls">
            <button type="button" aria-pressed={!state.mic} onClick={call.toggleMic} title={state.mic ? 'Microfoon uit' : 'Microfoon aan'}>
              {state.mic ? '🎙️ Microfoon aan' : '🔇 Microfoon uit'}
            </button>
            <button type="button" aria-pressed={state.cam} disabled={state.busy} onClick={call.toggleCam}>
              {state.cam ? '📷 Camera uit' : '📷 Camera aan'}
            </button>
            <button type="button" className="hangup" onClick={call.leave}>
              Ophangen
            </button>
          </div>
          {tiles.length > 0 && (
            <div className="video-grid">
              {tiles.map((t) => (
                <figure key={t.key} className={`video-tile${state.speaking.has(t.key) ? ' speaking' : ''}${t.mine ? ' mine' : ''}`}>
                  <Video stream={t.stream} />
                  <figcaption>
                    {colors && <PlayerDot player={t.id} />} {t.name}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
          <ul className="call-people">
            {others.map((p) => {
              const peer = peerOf(p.key);
              const status = !p.call ? 'doet niet mee' : peer ? (STATE_LABEL[peer.state] ?? (p.call.mic ? '' : 'microfoon uit')) : 'verbinden…';
              const isMuted = muted?.has(p.name) ?? false;
              return (
                <li key={p.key} className={state.speaking.has(p.key) ? 'speaking' : undefined} data-call-state={peer?.state ?? 'none'}>
                  <span className="call-name">
                    {colors ? <PlayerDot player={p.id} /> : <span className="player-dot neutral" aria-hidden />} {p.name}
                    {p.call && !p.call.mic && <span aria-label="microfoon uit"> 🔇</span>}
                  </span>
                  {status && <span className="muted small">{status}</span>}
                  {p.call && peer && (
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : (call.volumes[p.key] ?? 1)}
                      disabled={isMuted}
                      aria-label={`Volume van ${p.name}`}
                      title={isMuted ? 'Gedempt' : 'Volume'}
                      onChange={(e) => call.setVolume(p.key, Number(e.target.value))}
                    />
                  )}
                  {peer && <Audio stream={peer.stream} volume={isMuted ? 0 : (call.volumes[p.key] ?? 1)} />}
                </li>
              );
            })}
          </ul>
          <p className="muted small">Gesprekken gaan rechtstreeks tussen de browsers en worden nergens opgenomen.</p>
        </>
      )}
      {state.error && (
        <p className="error small" role="alert">
          {state.error}
        </p>
      )}
    </section>
  );
}

function Video({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted />;
}

function Audio({ stream, volume }: { stream: MediaStream; volume: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    void el.play().catch(() => undefined);
  }, [stream]);
  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume]);
  return <audio ref={ref} autoPlay />;
}
