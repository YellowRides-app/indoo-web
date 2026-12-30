"use client";

/**
 * Peer-to-peer WebRTC for calls that run without an SFU (`join.provider ==
 * "webrtc"`, i.e. the backend has no realtime provider, as in local dev).
 * One RTCPeerConnection per other person: a 1:1 call is a mesh of two, a group
 * call a full mesh. Signalling goes over the socket as `call.signal` frames
 * that the gateway relays between members of the call.
 *
 * Uses the "perfect negotiation" pattern, so either side may (re)negotiate at
 * any time — e.g. turning the camera on in a voice call adds a video track and
 * simply triggers a new offer.
 */
import { wsClient } from "@/services/wsClient";
import { applySenderVideoQuality, type CallQuality } from "@/components/calls/livekitOptions";

export type MeshSignal =
  | { kind: "description"; description: RTCSessionDescriptionInit }
  | { kind: "candidate"; candidate: RTCIceCandidateInit | null }
  | { kind: "media"; micOn: boolean; cameraOn: boolean }
  | { kind: "bye" };

export interface MeshPeer {
  userId: string;
  pc: RTCPeerConnection;
  stream: MediaStream;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  tracksAdded: boolean;
  /** What the other side says about its mic / camera (`media` signal). */
  micOn: boolean;
  cameraOn: boolean;
  state: RTCPeerConnectionState;
}

const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

export class MeshSession {
  readonly callId: string;
  readonly selfId: string;
  readonly peers = new Map<string, MeshPeer>();
  private localStream: MediaStream;
  private media = { micOn: true, cameraOn: false };
  private closed = false;
  private unsub: () => void;
  private onChange: () => void;

  constructor(opts: { callId: string; selfId: string; localStream: MediaStream; onChange: () => void }) {
    this.callId = opts.callId;
    this.selfId = opts.selfId;
    this.localStream = opts.localStream;
    this.onChange = opts.onChange;
    this.media.cameraOn = opts.localStream.getVideoTracks().some((t) => t.enabled);
    this.unsub = wsClient.onCallSignal((callId, from, signal) => {
      if (callId !== this.callId || this.closed) return;
      void this.handleSignal(from, signal as MeshSignal);
    });
  }

  get stream() {
    return this.localStream;
  }

  private send(to: string, signal: MeshSignal) {
    wsClient.send({ type: "call.signal", callId: this.callId, toUserId: to, signal });
  }

  private createPeer(userId: string, addTracks: boolean): MeshPeer {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer: MeshPeer = {
      userId,
      pc,
      stream: new MediaStream(),
      // Exactly one side of each pair is polite, so offer collisions resolve.
      polite: this.selfId < userId,
      makingOffer: false,
      ignoreOffer: false,
      tracksAdded: false,
      micOn: true,
      cameraOn: false,
      state: "new",
    };
    this.peers.set(userId, peer);

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.send(userId, { kind: "description", description: pc.localDescription.toJSON() });
      } catch {
        // Retried on the next negotiationneeded.
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onicecandidate = ({ candidate }) => this.send(userId, { kind: "candidate", candidate: candidate?.toJSON() ?? null });
    pc.ontrack = ({ track }) => {
      peer.stream.getTracks()
        .filter((t) => t.kind === track.kind && t.id !== track.id)
        .forEach((t) => peer.stream.removeTrack(t));
      if (!peer.stream.getTrackById(track.id)) peer.stream.addTrack(track);
      track.onunmute = () => this.onChange();
      track.onmute = () => this.onChange();
      track.onended = () => {
        peer.stream.removeTrack(track);
        this.onChange();
      };
      this.onChange();
    };
    pc.onconnectionstatechange = () => {
      peer.state = pc.connectionState;
      if (pc.connectionState === "connected") this.send(userId, { kind: "media", ...this.media });
      if (pc.connectionState === "failed") pc.restartIce();
      this.onChange();
    };
    if (addTracks) this.addLocalTracks(peer);
    return peer;
  }

  private addLocalTracks(peer: MeshPeer) {
    if (peer.tracksAdded) return;
    peer.tracksAdded = true;
    this.localStream.getTracks().forEach((t) => peer.pc.addTrack(t, this.localStream));
  }

  /** We dial [userId]: adding our tracks fires negotiationneeded → offer. */
  connect(userId: string) {
    if (this.closed || userId === this.selfId || this.peers.has(userId)) return;
    const peer = this.createPeer(userId, true);
    // No mic (denied / no device): still offer to receive their audio.
    if (this.localStream.getAudioTracks().length === 0) peer.pc.addTransceiver("audio", { direction: "recvonly" });
    this.onChange();
  }

  private async handleSignal(from: string, signal: MeshSignal) {
    if (from === this.selfId) return;
    if (signal.kind === "bye") {
      this.drop(from);
      return;
    }
    let peer = this.peers.get(from);
    if (signal.kind === "media") {
      if (peer) {
        peer.micOn = signal.micOn;
        peer.cameraOn = signal.cameraOn;
        this.onChange();
      }
      return;
    }
    if (signal.kind === "candidate") {
      if (!peer) return;
      try {
        await peer.pc.addIceCandidate(signal.candidate ?? undefined);
      } catch {
        // Candidates for an offer we ignored.
      }
      return;
    }
    const description = signal.description;
    if (!peer) {
      if (description.type !== "offer") return;
      // They dialled us: answer first, then attach our tracks to their transceivers.
      peer = this.createPeer(from, false);
    }
    const pc = peer.pc;
    const collision = description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
    peer.ignoreOffer = !peer.polite && collision;
    if (peer.ignoreOffer) return;
    try {
      await pc.setRemoteDescription(description);
      if (description.type === "offer") {
        this.addLocalTracks(peer);
        await pc.setLocalDescription();
        if (pc.localDescription) this.send(from, { kind: "description", description: pc.localDescription.toJSON() });
      }
    } catch {
      // Glare we lost or a stale description; the next negotiation fixes it.
    }
    this.onChange();
  }

  /** Mic / camera state, told to everyone (shown as badges / "Camera off"). */
  setMedia(media: { micOn: boolean; cameraOn: boolean }) {
    this.media = media;
    this.peers.forEach((p) => this.send(p.userId, { kind: "media", ...media }));
  }

  /** Camera turned on mid-call: add the track everywhere (renegotiates). */
  addTrack(track: MediaStreamTrack) {
    if (!this.localStream.getTrackById(track.id)) this.localStream.addTrack(track);
    this.peers.forEach((p) => {
      if (!p.tracksAdded) return;
      const sender = p.pc.getSenders().find((s) => s.track?.kind === track.kind);
      if (sender) void sender.replaceTrack(track);
      // A new kind (e.g. video in a voice call): addTrack reuses a free transceiver
      // or adds one, and negotiationneeded sends the new offer.
      else p.pc.addTrack(track, this.localStream);
    });
  }

  /** Flip camera / new quality: swap the outgoing track without renegotiating. */
  replaceTrack(kind: "audio" | "video", track: MediaStreamTrack) {
    this.localStream.getTracks()
      .filter((t) => t.kind === kind && t.id !== track.id)
      .forEach((t) => {
        t.stop();
        this.localStream.removeTrack(t);
      });
    if (!this.localStream.getTrackById(track.id)) this.localStream.addTrack(track);
    this.peers.forEach((p) => {
      const sender = p.pc.getSenders().find((s) => s.track?.kind === kind);
      if (sender) void sender.replaceTrack(track);
      else if (p.tracksAdded) p.pc.addTrack(track, this.localStream);
    });
  }

  /** Apply video quality bitrate parameters across every connected peer sender. */
  async applyVideoQuality(q: CallQuality) {
    const tasks: Array<Promise<void>> = [];
    this.peers.forEach((p) => {
      p.pc.getSenders().forEach((s) => {
        if (s.track?.kind === "video") tasks.push(applySenderVideoQuality(s, q));
      });
    });
    await Promise.all(tasks);
  }

  drop(userId: string) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    peer.pc.close();
    this.peers.delete(userId);
    this.onChange();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.unsub();
    this.peers.forEach((p) => {
      this.send(p.userId, { kind: "bye" });
      p.pc.close();
    });
    this.peers.clear();
  }
}
