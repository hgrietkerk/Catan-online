/**
 * Spraak en video met WebRTC: elke deelnemer verbindt rechtstreeks met elke
 * andere deelnemer (bij maximaal 4 spelers is dat prima). De server geeft
 * alleen de signalering door (`signal`-berichten).
 *
 * Opzet per paar spelers: de speler met de laagste `key` belt (maakt de
 * verbinding, één audio- en één videokanaal, en doet het aanbod); de ander
 * neemt op en hangt zijn eigen microfoon en camera aan die kanalen. Daardoor
 * botsen aanbiedingen nooit, en kan de camera aan en uit zonder opnieuw te
 * onderhandelen (`replaceTrack`).
 */
import type { IceCandidateData, IceServerConfig, SignalData } from '@catan-online/protocol';

export interface CallPeer {
  key: string;
  /** Inkomende audio en video van deze speler. */
  stream: MediaStream;
  state: RTCPeerConnectionState;
}

export interface CallState {
  joined: boolean;
  /** Bezig met toestemming vragen voor microfoon of camera. */
  busy: boolean;
  mic: boolean;
  cam: boolean;
  local: MediaStream | null;
  peers: CallPeer[];
  /** Sleutels van wie nu praat (ook jezelf). */
  speaking: Set<string>;
  error: string | null;
}

export interface CallSignaling {
  setCall(joined: boolean, mic: boolean, cam: boolean): void;
  sendSignal(to: string, data: SignalData): void;
}

interface Peer {
  key: string;
  pc: RTCPeerConnection;
  /** Wij bellen (en doen dus de aanbiedingen). */
  caller: boolean;
  stream: MediaStream;
  audio: RTCRtpSender | null;
  video: RTCRtpSender | null;
  remoteCandidates: RTCIceCandidateInit[];
  outgoing: IceCandidateData[];
  flush: ReturnType<typeof setTimeout> | undefined;
}

const SPEAKING_LEVEL = 0.035;
const SPEAKING_HOLD_MS = 450;

const EMPTY: CallState = {
  joined: false,
  busy: false,
  mic: true,
  cam: false,
  local: null,
  peers: [],
  speaking: new Set(),
  error: null,
};

export class CallManager {
  private state: CallState = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly peers = new Map<string, Peer>();
  private myKey: string | null = null;
  private iceServers: RTCIceServer[] = [];
  private inCall = new Set<string>();
  private audioCtx: AudioContext | null = null;
  private readonly meters = new Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode; lastLoud: number }>();
  private meterTimer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly signaling: CallSignaling) {}

  getState = (): CallState => this.state;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** Wie er (volgens de server) meedoet. Opent of sluit verbindingen als dat verandert. */
  setRoom(myKey: string | null, inCall: string[], iceServers: IceServerConfig[]) {
    this.myKey = myKey;
    this.iceServers = iceServers as RTCIceServer[];
    this.inCall = new Set(inCall);
    this.syncPeers();
  }

  async join() {
    if (this.state.joined || this.state.busy) return;
    this.update({ busy: true, error: null });
    try {
      const local = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      this.audioCtx ??= new AudioContext();
      void this.audioCtx.resume();
      this.update({ joined: true, busy: false, mic: true, cam: false, local });
      this.meter(this.myKey ?? 'me', local);
      this.meterTimer ??= setInterval(() => this.measure(), 150);
      this.signaling.setCall(true, true, false);
      this.syncPeers();
    } catch (err) {
      this.update({ busy: false, error: mediaError(err, 'microfoon') });
    }
  }

  leave() {
    for (const key of [...this.peers.keys()]) this.closePeer(key);
    this.state.local?.getTracks().forEach((t) => t.stop());
    for (const m of this.meters.values()) m.source.disconnect();
    this.meters.clear();
    clearInterval(this.meterTimer);
    this.meterTimer = undefined;
    if (this.state.joined) this.signaling.setCall(false, false, false);
    this.update({ ...EMPTY, speaking: new Set() });
  }

  /** Opnieuw doorgeven dat we meedoen (bijv. na een weggevallen verbinding met de server). */
  announce() {
    if (this.state.joined) this.signaling.setCall(true, this.state.mic, this.state.cam);
  }

  toggleMic() {
    const local = this.state.local;
    if (!local) return;
    const mic = !this.state.mic;
    local.getAudioTracks().forEach((t) => (t.enabled = mic));
    this.update({ mic });
    this.signaling.setCall(true, mic, this.state.cam);
  }

  async toggleCam() {
    const local = this.state.local;
    if (!local || this.state.busy) return;
    if (this.state.cam) {
      for (const t of local.getVideoTracks()) {
        t.stop();
        local.removeTrack(t);
      }
      for (const peer of this.peers.values()) void peer.video?.replaceTrack(null);
      this.update({ cam: false, local: new MediaStream(local.getTracks()) });
      this.signaling.setCall(true, this.state.mic, false);
      return;
    }
    this.update({ busy: true, error: null });
    try {
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 } },
      });
      const track = camera.getVideoTracks()[0]!;
      local.addTrack(track);
      for (const peer of this.peers.values()) void peer.video?.replaceTrack(track);
      this.update({ busy: false, cam: true, local: new MediaStream(local.getTracks()) });
      this.signaling.setCall(true, this.state.mic, true);
    } catch (err) {
      this.update({ busy: false, error: mediaError(err, 'camera') });
    }
  }

  async handleSignal(from: string, data: SignalData) {
    if (!this.state.joined || from === this.myKey) return;
    let peer = this.peers.get(from);
    if (data.kind === 'description') {
      if (data.description.type === 'offer') {
        // Een aanbod komt altijd van de beller; wij nemen op.
        peer ??= this.createPeer(from, false);
        if (peer.caller) return;
        try {
          await peer.pc.setRemoteDescription(data.description);
          this.attachLocalTracks(peer);
          await peer.pc.setLocalDescription();
          this.signaling.sendSignal(from, { kind: 'description', description: toDescription(peer.pc.localDescription!) });
          await this.flushRemoteCandidates(peer);
        } catch {
          this.closePeer(from);
        }
      } else if (peer?.caller) {
        try {
          await peer.pc.setRemoteDescription(data.description);
          await this.flushRemoteCandidates(peer);
        } catch {
          // Verouderd antwoord (bijv. na een herstart): negeren.
        }
      }
      return;
    }
    if (!peer) return;
    for (const c of data.candidates) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(c).catch(() => undefined);
      else peer.remoteCandidates.push(c);
    }
  }

  dispose() {
    this.leave();
    void this.audioCtx?.close();
    this.audioCtx = null;
    this.listeners.clear();
  }

  // -------------------------------------------------------------------------

  private syncPeers() {
    if (!this.state.joined || !this.myKey) return;
    for (const key of this.inCall) {
      // De speler met de laagste sleutel belt; de ander wacht op het aanbod.
      if (key !== this.myKey && !this.peers.has(key) && this.myKey < key) this.createPeer(key, true);
    }
    for (const key of [...this.peers.keys()]) if (!this.inCall.has(key)) this.closePeer(key);
  }

  private createPeer(key: string, caller: boolean): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer: Peer = {
      key,
      pc,
      caller,
      stream: new MediaStream(),
      audio: null,
      video: null,
      remoteCandidates: [],
      outgoing: [],
      flush: undefined,
    };
    this.peers.set(key, peer);

    pc.ontrack = (e) => {
      peer.stream.addTrack(e.track);
      if (e.track.kind === 'audio') this.meter(key, peer.stream);
      this.publishPeers();
    };
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      const c = e.candidate.toJSON();
      peer.outgoing.push({
        candidate: c.candidate ?? '',
        sdpMid: c.sdpMid ?? null,
        sdpMLineIndex: c.sdpMLineIndex ?? null,
        ...(c.usernameFragment ? { usernameFragment: c.usernameFragment } : {}),
      });
      // Kandidaten bundelen: minder berichten naar de server.
      peer.flush ??= setTimeout(() => {
        peer.flush = undefined;
        while (peer.outgoing.length > 0) {
          this.signaling.sendSignal(key, { kind: 'candidates', candidates: peer.outgoing.splice(0, 30) });
        }
      }, 120);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && peer.caller) pc.restartIce();
      this.publishPeers();
    };

    if (caller) {
      const audio = pc.addTransceiver('audio', { direction: 'sendrecv' });
      const video = pc.addTransceiver('video', { direction: 'sendrecv' });
      peer.audio = audio.sender;
      peer.video = video.sender;
      this.attachLocalTracks(peer);
      pc.onnegotiationneeded = async () => {
        try {
          await pc.setLocalDescription();
          this.signaling.sendSignal(key, { kind: 'description', description: toDescription(pc.localDescription!) });
        } catch {
          // wordt bij de volgende wijziging opnieuw geprobeerd
        }
      };
    }
    this.publishPeers();
    return peer;
  }

  /** Onze microfoon en camera aan de kanalen van deze verbinding hangen. */
  private attachLocalTracks(peer: Peer) {
    const local = this.state.local;
    if (!peer.caller) {
      for (const t of peer.pc.getTransceivers()) {
        if (t.receiver.track.kind === 'audio') peer.audio ??= t.sender;
        if (t.receiver.track.kind === 'video') peer.video ??= t.sender;
        t.direction = 'sendrecv';
      }
    }
    void peer.audio?.replaceTrack(local?.getAudioTracks()[0] ?? null);
    void peer.video?.replaceTrack(this.state.cam ? (local?.getVideoTracks()[0] ?? null) : null);
  }

  private async flushRemoteCandidates(peer: Peer) {
    for (const c of peer.remoteCandidates.splice(0)) await peer.pc.addIceCandidate(c).catch(() => undefined);
  }

  private closePeer(key: string) {
    const peer = this.peers.get(key);
    if (!peer) return;
    clearTimeout(peer.flush);
    peer.pc.close();
    peer.stream.getTracks().forEach((t) => t.stop());
    this.meters.get(key)?.source.disconnect();
    this.meters.delete(key);
    this.peers.delete(key);
    this.publishPeers();
  }

  private publishPeers() {
    this.update({
      peers: [...this.peers.values()].map((p) => ({ key: p.key, stream: p.stream, state: p.pc.connectionState })),
    });
  }

  /** Volume meten om te zien wie er praat. */
  private meter(key: string, stream: MediaStream) {
    if (!this.audioCtx || this.meters.has(key) || stream.getAudioTracks().length === 0) return;
    try {
      const source = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      this.meters.set(key, { analyser, source, lastLoud: 0 });
    } catch {
      // geen meting mogelijk: dan geen praat-indicator
    }
  }

  private measure() {
    const now = Date.now();
    const buffer = new Float32Array(512);
    const speaking = new Set<string>();
    for (const [key, m] of this.meters) {
      m.analyser.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (const v of buffer) sum += v * v;
      if (Math.sqrt(sum / buffer.length) > SPEAKING_LEVEL) m.lastLoud = now;
      const mine = key === (this.myKey ?? 'me');
      if (now - m.lastLoud < SPEAKING_HOLD_MS && (!mine || this.state.mic)) speaking.add(key);
    }
    const old = this.state.speaking;
    if (speaking.size !== old.size || [...speaking].some((k) => !old.has(k))) this.update({ speaking });
  }

  private update(patch: Partial<CallState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
}

function toDescription(d: RTCSessionDescription): { type: 'offer' | 'answer'; sdp: string } {
  return { type: d.type === 'answer' ? 'answer' : 'offer', sdp: d.sdp };
}

function mediaError(err: unknown, device: 'microfoon' | 'camera'): string {
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return `Geen toegang tot je ${device}. Sta het toe via het slotje naast het adres en probeer het opnieuw.`;
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `Geen ${device} gevonden.`;
  if (typeof navigator === 'undefined' || !navigator.mediaDevices) return 'Je browser ondersteunt geen spraak of video (alleen via https).';
  return `Je ${device} kon niet worden gestart.`;
}
