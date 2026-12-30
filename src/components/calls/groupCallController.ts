"use client";

/**
 * Group calls (phone: group_call_controller.dart + live_group_calls.dart).
 * Members just join and leave; the call ends when the last one leaves.
 *
 * REST: POST /group-calls, POST /group-calls/{id}/join|invite|leave,
 * GET /group-calls/active, POST /calls/{id}/add (1:1 → ad-hoc group call).
 * Socket: group_call.ringing | group_call.updated | group_call.ended.
 * Media: the LiveKit room from `join` (same as the phone: room.connect(
 * join.livekitUrl, join.token), H.264), or — when the backend has no realtime
 * provider (`join.provider == "webrtc"`) — a WebRTC mesh over `call.signal`.
 */
import {
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type TrackPublication,
} from "livekit-client";
import { apiRequest, GATEWAY_BASE_URL, isDevLocalSession } from "@/services/apiClient";
import { MeshSession, type MeshPeer } from "@/services/rtcMesh";
import { livekitUrlOf, recordDevCallHistory } from "./callApi";
import {
  LK_AUDIO_OPTIONS,
  LK_ROOM_OPTIONS,
  applySenderVideoQuality,
  livekitVideoQuality,
  lkVideoOptions,
  qualityConstraints,
  type CallQuality,
} from "./livekitOptions";
import { soundService } from "@/services/soundService";
import { userService } from "@/services/userService";
import { wsClient } from "@/services/wsClient";
import { indooDb } from "@/db/indooDb";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import {
  IDLE_GROUP_CALL,
  parseGroupCallInfo,
  useGroupCallStore,
  type GroupCallInfo,
  type GroupCallMediaType,
} from "@/store/useGroupCallStore";

type Raw = Record<string, unknown>;
interface JoinInfo {
  provider: string;
  token: string;
  livekitUrl: string;
}

const RING_TIMEOUT_MS = 45_000;

let mesh: MeshSession | null = null;
/** LiveKit room for SFU-backed group calls (phones always use LiveKit). */
let lkRoom: Room | null = null;

/** What a call tile needs about one remote member (mesh peer or LiveKit participant). */
export type RemotePeer = Pick<MeshPeer, "userId" | "stream" | "micOn" | "cameraOn" | "state">;
const lkPeers = new Map<string, RemotePeer>();
let localStream: MediaStream | null = null;
let ringTimer: number | null = null;
let listening = false;
let connecting = false;

const store = () => useGroupCallStore.getState();
const selfId = () => useAuthStore.getState().user?.userId ?? "";

/* ---------------- people (names / avatars for tiles) ---------------- */

export interface CallPerson {
  name: string;
  avatarUrl: string | null;
}
const people = new Map<string, CallPerson>();
const loading = new Set<string>();

export function personFor(userId: string): CallPerson | null {
  const known = people.get(userId);
  if (known) return known;
  if (!loading.has(userId)) {
    loading.add(userId);
    void (async () => {
      try {
        const contact = await indooDb.contacts.get(userId).catch(() => undefined);
        if (contact?.displayName) {
          people.set(userId, { name: contact.displayName, avatarUrl: contact.avatarUrl ?? null });
        } else {
          const u = await userService.getUserById(userId);
          people.set(userId, { name: u.displayName || "", avatarUrl: u.avatarUrl ?? null });
        }
        store().bump();
      } catch {
        // Unknown user: tile falls back to "?".
      }
    })();
  }
  return null;
}

/* ---------------- media ---------------- */

export function getLocalStream() {
  return localStream;
}

/** Everyone else in the call, as the mesh sees them. */
export function getRemotePeers(): RemotePeer[] {
  if (lkRoom) return [...lkPeers.values()];
  return mesh ? [...mesh.peers.values()] : [];
}

async function openLocalMedia(video: boolean): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: "user" } : false });
  } catch {
    if (video) {
      // No camera: join with the mic only.
      store().patch({ cameraOn: false });
      return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    throw new Error("NO_MIC");
  }
}

function releaseMedia() {
  mesh?.close();
  mesh = null;
  void lkRoom?.disconnect(false);
  lkRoom = null;
  lkPeers.clear();
  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;
}

function stopRing() {
  if (ringTimer !== null) window.clearTimeout(ringTimer);
  ringTimer = null;
  soundService.stopAllLoops();
}

/* ---------------- REST ---------------- */

function payloadOf(res: unknown): { call: GroupCallInfo; join: JoinInfo | null } {
  const o = (res ?? {}) as Raw;
  const call = parseGroupCallInfo(o.call);
  if (!call) throw new Error("BAD_PAYLOAD");
  const j = o.join as Raw | null | undefined;
  return {
    call,
    join: j
      ? { provider: String(j.provider ?? ""), token: String(j.token ?? ""), livekitUrl: String(j.livekitUrl ?? "") }
      : null,
  };
}

/** GET /group-calls/active — is a call running in this chat (e.g. started while we were offline)? */
export async function refreshLiveGroupCall(conversationId: string): Promise<GroupCallInfo | null> {
  if (isDevLocalSession()) return null;
  try {
    const res = await apiRequest<{ call?: unknown }>(
      `/group-calls/active?conversationId=${encodeURIComponent(conversationId)}`,
      { method: "GET" }
    );
    const parsed = parseGroupCallInfo(res?.call ?? null);
    store().setLive(conversationId, parsed);
    return parsed;
  } catch {
    // Keep what we have; frames will correct it.
    return null;
  }
}

/* ---------------- lifecycle ---------------- */

async function connect(payload: unknown) {
  const { call, join } = payloadOf(payload);
  store().patch({ call });
  store().setLive(call.conversationId, call);
  localStream = await openLocalMedia(store().cameraOn);
  const lkUrl = join && join.provider !== "webrtc" && join.token ? livekitUrlOf(join) : "";
  if (join && join.provider !== "webrtc") {
    if (!lkUrl) throw new Error("NO_LIVEKIT_URL"); // provider token without a LiveKit URL: can't join
    await connectLiveKit(lkUrl, join.token, localStream);
    store().patch({ phase: "connected", connectedAt: Date.now() });
    store().bump();
    return;
  }
  const me = selfId();
  mesh = new MeshSession({ callId: call.id, selfId: me, localStream, onChange: () => store().bump() });
  mesh.setMedia({ micOn: store().micOn, cameraOn: store().cameraOn });
  // We are the newcomer: dial everyone already in the call; they answer.
  call.participantIds.filter((id) => id !== me).forEach((id) => mesh?.connect(id));
  store().patch({ phase: "connected", connectedAt: Date.now() });
  store().bump();
}

function lkPeer(identity: string): RemotePeer {
  let p = lkPeers.get(identity);
  if (!p) {
    p = { userId: identity, stream: new MediaStream(), micOn: true, cameraOn: false, state: "connected" };
    lkPeers.set(identity, p);
  }
  return p;
}

/** Joins the LiveKit room (identity = user id, set by the backend token) and publishes mic/camera as H.264. */
async function connectLiveKit(url: string, token: string, stream: MediaStream) {
  const room = new Room(LK_ROOM_OPTIONS);
  lkRoom = room;
  const bump = () => store().bump();
  const remoteOnly = (p: Participant) => p !== room.localParticipant;
  room.on(RoomEvent.ParticipantConnected, (p) => {
    lkPeer(p.identity);
    bump();
  });
  room.on(RoomEvent.ParticipantDisconnected, (p) => {
    lkPeers.delete(p.identity);
    bump();
  });
  room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub, p) => {
    const peer = lkPeer(p.identity);
    peer.stream.addTrack(track.mediaStreamTrack);
    if (track.kind === Track.Kind.Video) peer.cameraOn = !pub.isMuted;
    if (track.kind === Track.Kind.Audio) peer.micOn = !pub.isMuted;
    bump();
  });
  room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub, p) => {
    const peer = lkPeers.get(p.identity);
    peer?.stream.removeTrack(track.mediaStreamTrack);
    if (peer && track.kind === Track.Kind.Video) peer.cameraOn = false;
    bump();
  });
  const onMute = (muted: boolean) => (pub: TrackPublication, p: Participant) => {
    if (!remoteOnly(p)) return;
    const peer = lkPeer(p.identity);
    if (pub.kind === Track.Kind.Audio) peer.micOn = !muted;
    if (pub.kind === Track.Kind.Video) peer.cameraOn = !muted;
    bump();
  };
  room.on(RoomEvent.TrackMuted, onMute(true));
  room.on(RoomEvent.TrackUnmuted, onMute(false));
  room.on(RoomEvent.Reconnecting, () => lkPeers.forEach((p) => (p.state = "disconnected")));
  room.on(RoomEvent.Reconnected, () => {
    lkPeers.forEach((p) => (p.state = "connected"));
    bump();
  });
  await room.connect(url, token);
  if (lkRoom !== room) {
    void room.disconnect(false);
    return;
  }
  room.remoteParticipants.forEach((p) => lkPeer(p.identity));
  const audio = stream.getAudioTracks()[0];
  const cam = stream.getVideoTracks()[0];
  if (audio) await room.localParticipant.publishTrack(audio, LK_AUDIO_OPTIONS).catch(() => undefined);
  if (cam) await room.localParticipant.publishTrack(cam, lkVideoOptions()).catch(() => undefined);
  if (!store().micOn) await room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
  bump();
}

/** Start a call in the group, or join the one already running there (phone: start). */
export async function startGroupCall(conversationId: string, type: GroupCallMediaType) {
  if (store().phase !== "idle" || connecting) {
    if (store().call?.conversationId === conversationId) store().patch({ minimized: false });
    return;
  }
  if (useChatStore.getState().activeCall) return; // already in a 1:1 call
  if (isDevLocalSession()) {
    const devCall: GroupCallInfo = {
      id: `dev-gcall-${Date.now()}`,
      conversationId,
      groupName: "IndooChat Group",
      type,
      startedBy: selfId() || "me",
      startedByName: "You",
      participantIds: [selfId() || "me"],
      adhoc: false,
      upgradeFrom: null,
    };
    localStream = await openLocalMedia(type === "video").catch(() => new MediaStream());
    store().patch({
      ...IDLE_GROUP_CALL,
      phase: "connected",
      call: devCall,
      cameraOn: type === "video" && Boolean(localStream?.getVideoTracks().length),
      connectedAt: Date.now(),
    });
    persistGroupCallState();
    store().bump();
    return;
  }
  connecting = true;
  store().patch({ ...IDLE_GROUP_CALL, phase: "connecting", cameraOn: type === "video" });
  persistGroupCallState();
  try {
    const res = await apiRequest("/group-calls", { method: "POST", body: { conversationId, callType: type } });
    await connect(res);
    persistGroupCallState();
  } catch (e) {
    console.warn("[group-call] start failed", e);
    finish(false);
  } finally {
    connecting = false;
  }
}

/** Answer a ringing call (or "Join" a running one). */
export async function joinGroupCall(cameraOn?: boolean) {
  const call = store().call;
  if (!call || connecting) return;
  stopRing();
  connecting = true;
  store().patch({ phase: "connecting", minimized: false, cameraOn: cameraOn ?? call.type === "video" });
  persistGroupCallState();
  try {
    const res = await apiRequest(`/group-calls/${encodeURIComponent(call.id)}/join`, { method: "POST" });
    await connect(res);
    persistGroupCallState();
  } catch (e) {
    console.warn("[group-call] join failed", e);
    finish(false);
  } finally {
    connecting = false;
  }
}

/** Ignore an incoming ring. Nothing to tell the server: we never joined. */
export function declineGroupCall() {
  stopRing();
  finish(false);
}

/** Continue in the ad-hoc group call we just created from a 1:1 (`/calls/{id}/add` response). */
export async function continueGroupCallFrom(payload: unknown, cameraOn: boolean) {
  store().patch({ ...IDLE_GROUP_CALL, phase: "connecting", cameraOn });
  try {
    await connect(payload);
  } catch (e) {
    console.warn("[group-call] continue failed", e);
    finish(false);
  }
}

/** "Add people" in a 1:1 call: the server turns it into a group call (phone: addPeople). */
export async function addPeopleToOneToOne(callId: string, userIds: string[], cameraOn: boolean): Promise<boolean> {
  if (!userIds.length) return false;
  let payload: unknown;
  try {
    payload = await apiRequest(`/calls/${encodeURIComponent(callId)}/add`, { method: "POST", body: { userIds } });
  } catch {
    return false;
  }
  useGroupCallStore.getState().patch({ handedOff: { callId, cameraOn } });
  useChatStore.getState().setActiveCall(null);
  useChatStore.getState().setCallMinimized(false);
  await continueGroupCallFrom(payload, cameraOn);
  return true;
}

/** Ring more people into the running call. False if it failed. */
export async function inviteToGroupCall(userIds: string[]): Promise<boolean> {
  const call = store().call;
  if (!call || !userIds.length) return false;
  try {
    await apiRequest(`/group-calls/${encodeURIComponent(call.id)}/invite`, { method: "POST", body: { userIds } });
    return true;
  } catch {
    return false;
  }
}

export function leaveGroupCall() {
  const s = store();
  const call = s.call;
  if (call && (isDevLocalSession() || call.id.startsWith("dev-gcall-"))) {
    const selfId = useAuthStore.getState().user?.userId || "me";
    const secs = s.connectedAt ? Math.floor((Date.now() - s.connectedAt) / 1000) : null;
    recordDevCallHistory({
      id: call.id,
      callerId: call.startedBy || selfId,
      calleeId: call.conversationId,
      type: call.type,
      status: "ENDED",
      direction: call.startedBy && call.startedBy !== selfId ? "incoming" : "outgoing",
      otherParty: {
        userId: call.conversationId,
        name: call.groupName || "IndooChat Group",
        avatarUrl: null,
      },
      createdAt: s.connectedAt ?? Date.now(),
      durationSeconds: secs,
      isGroup: true,
      conversationId: call.conversationId,
      participantCount: Math.max(1, call.participantIds.length),
    });
  } else if (call && !isDevLocalSession() && !call.id.startsWith("dev-gcall-")) {
    void apiRequest(`/group-calls/${encodeURIComponent(call.id)}/leave`, { method: "POST" })
      .catch(() => undefined)
      .finally(() => refreshLiveGroupCall(call.conversationId));
  }
  finish(true);
}

const GROUP_CALL_STORAGE_KEY = "indoochat-active-group-call";
const MAX_GROUP_RESTORE_MS = 4 * 60 * 60 * 1000;

function persistGroupCallState() {
  if (typeof window === "undefined") return;
  try {
    const s = store();
    if (!s.call || s.phase === "idle") {
      sessionStorage.removeItem(GROUP_CALL_STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(
      GROUP_CALL_STORAGE_KEY,
      JSON.stringify({
        call: s.call,
        phase: s.phase,
        micOn: s.micOn,
        cameraOn: s.cameraOn,
        speakerOn: s.speakerOn,
        minimized: s.minimized,
        connectedAt: s.connectedAt,
        savedAt: Date.now(),
      })
    );
  } catch {}
}

function finish(withTone: boolean) {
  stopRing();
  const hadMedia = Boolean(mesh || localStream);
  releaseMedia();
  if (withTone || hadMedia) soundService.play("call_end", 0.6);
  store().patch({ ...IDLE_GROUP_CALL });
  persistGroupCallState();
  store().bump();
  window.dispatchEvent(new Event("indoo:calls-changed"));
}

/* ---------------- controls ---------------- */

export function toggleGroupMic() {
  const on = !store().micOn;
  localStream?.getAudioTracks().forEach((t) => (t.enabled = on));
  store().patch({ micOn: on });
  persistGroupCallState();
  mesh?.setMedia({ micOn: on, cameraOn: store().cameraOn });
  void lkRoom?.localParticipant.setMicrophoneEnabled(on).catch(() => undefined);
}

export async function toggleGroupCamera() {
  const on = !store().cameraOn;
  if (!localStream) localStream = new MediaStream();
  const stream = localStream;
  if (on && stream.getVideoTracks().length === 0) {
    try {
      const cam = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: store().frontCamera ? "user" : "environment" }, ...qualityConstraints("auto") },
      });
      const track = cam.getVideoTracks()[0];
      if (!track) return;
      // Adds the track to every peer → renegotiation.
      mesh?.addTrack(track);
      if (!mesh) stream.addTrack(track);
      if (lkRoom) await lkRoom.localParticipant.publishTrack(track, lkVideoOptions()).catch(() => undefined);
    } catch {
      useChatStore.getState().showToast("Camera unavailable or permission denied");
      return; // no camera
    }
  }
  stream.getVideoTracks().forEach((t) => (t.enabled = on));
  const camPub = lkRoom?.localParticipant.getTrackPublication(Track.Source.Camera) as LocalTrackPublication | undefined;
  if (camPub?.track) await (on ? camPub.unmute() : camPub.mute()).catch(() => undefined);
  else if (lkRoom) await lkRoom.localParticipant.setCameraEnabled(on).catch(() => undefined);
  store().patch({ cameraOn: on });
  persistGroupCallState();
  mesh?.setMedia({ micOn: store().micOn, cameraOn: on });
  store().bump();
}

export async function setGroupCallQuality(q: CallQuality) {
  const track = localStream?.getVideoTracks()[0];
  await track?.applyConstraints(qualityConstraints(q)).catch(() => undefined);
  await mesh?.applyVideoQuality(q);
  if (lkRoom) {
    const camPub = lkRoom.localParticipant.getTrackPublication(Track.Source.Camera) as LocalTrackPublication | undefined;
    const sender = (camPub?.track as { sender?: RTCRtpSender } | undefined)?.sender;
    if (sender) await applySenderVideoQuality(sender, q);
    const rk = livekitVideoQuality(q);
    lkRoom.remoteParticipants.forEach((rp) => {
      rp.trackPublications.forEach((tp) => {
        if (tp.kind === Track.Kind.Video) {
          (tp as RemoteTrackPublication).setVideoQuality?.(rk);
        }
      });
    });
  }
}

export async function switchGroupCamera() {
  if (!store().cameraOn || !localStream) return;
  const front = !store().frontCamera;
  try {
    const cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: front ? "user" : "environment" } });
    const track = cam.getVideoTracks()[0];
    if (!track) return;
    mesh?.replaceTrack("video", track);
    const camPub = lkRoom?.localParticipant.getTrackPublication(Track.Source.Camera) as LocalTrackPublication | undefined;
    if (camPub?.track && localStream) {
      const old = localStream.getVideoTracks();
      await camPub.track.replaceTrack(track, true);
      old.forEach((t) => {
        t.stop();
        localStream?.removeTrack(t);
      });
      localStream.addTrack(track);
    }
    store().patch({ frontCamera: front });
    store().bump();
  } catch {
    // Single camera.
  }
}

export function toggleGroupSpeaker() {
  store().patch({ speakerOn: !store().speakerOn });
  persistGroupCallState();
}

export function setGroupCallMinimized(minimized: boolean) {
  store().patch({ minimized });
  persistGroupCallState();
}

/* ---------------- socket frames ---------------- */

function onFrame(type: string, frame: Raw) {
  if (!type.startsWith("group_call.")) return;
  const call = parseGroupCallInfo(frame.payload);
  if (!call) return;
  const s = store();
  switch (type) {
    case "group_call.ringing": {
      s.setLive(call.conversationId, call);
      const oneToOne = useChatStore.getState().activeCall;
      const handed = s.handedOff;
      if (call.upgradeFrom && ((oneToOne && oneToOne.callId === call.upgradeFrom) || handed?.callId === call.upgradeFrom)) {
        // The other side added people: follow them into the group call.
        const camera =
          handed?.callId === call.upgradeFrom
            ? handed.cameraOn
            : (oneToOne?.cameraOn ?? oneToOne?.callType === "VIDEO");
        if (oneToOne) {
          s.patch({ handedOff: { callId: oneToOne.callId, cameraOn: camera } });
          useChatStore.getState().setActiveCall(null);
          useChatStore.getState().setCallMinimized(false);
        }
        s.patch({ ...IDLE_GROUP_CALL, phase: "incoming", call });
        void joinGroupCall(camera);
        return;
      }
      if (s.call?.id === call.id) return;
      if (s.phase !== "idle" || oneToOne) return; // already in a call: don't interrupt
      s.patch({ ...IDLE_GROUP_CALL, phase: "incoming", call });
      soundService.startLoop("ringtone", 0.55);
      ringTimer = window.setTimeout(() => {
        if (store().phase === "incoming" && store().call?.id === call.id) declineGroupCall();
      }, RING_TIMEOUT_MS);
      return;
    }
    case "group_call.updated":
      s.setLive(call.conversationId, call);
      if (s.call?.id === call.id) {
        s.patch({ call });
        // Someone left: drop their connection (they also say "bye").
        if (mesh) {
          const ids = new Set(call.participantIds);
          getRemotePeers()
            .filter((p) => !ids.has(p.userId) && p.state !== "new" && p.state !== "connecting")
            .forEach((p) => mesh?.drop(p.userId));
        }
      }
      return;
    case "group_call.ended":
      s.setLive(call.conversationId, null);
      if (s.call?.id === call.id) finish(true);
      window.dispatchEvent(new Event("indoo:calls-changed"));
      return;
  }
}

let restoringGroup = false;

async function restoreGroupCallIfAny() {
  if (restoringGroup || typeof window === "undefined") return;
  if (store().phase !== "idle") return;
  restoringGroup = true;
  try {
    const raw = sessionStorage.getItem(GROUP_CALL_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as {
      call?: GroupCallInfo;
      phase?: string;
      micOn?: boolean;
      cameraOn?: boolean;
      speakerOn?: boolean;
      minimized?: boolean;
      connectedAt?: number | null;
      savedAt?: number;
    };
    if (!saved?.call?.id || !saved.call.conversationId) {
      sessionStorage.removeItem(GROUP_CALL_STORAGE_KEY);
      return;
    }
    if (saved.savedAt && Date.now() - saved.savedAt > MAX_GROUP_RESTORE_MS) {
      sessionStorage.removeItem(GROUP_CALL_STORAGE_KEY);
      return;
    }
    if (isDevLocalSession() || saved.call.id.startsWith("dev-gcall-")) {
      localStream = await openLocalMedia(Boolean(saved.cameraOn)).catch(() => new MediaStream());
      if (saved.micOn === false) localStream.getAudioTracks().forEach((t) => (t.enabled = false));
      store().patch({
        ...IDLE_GROUP_CALL,
        phase: "connected",
        call: saved.call,
        micOn: saved.micOn ?? true,
        cameraOn: Boolean(saved.cameraOn) && Boolean(localStream?.getVideoTracks().length),
        speakerOn: saved.speakerOn ?? true,
        minimized: Boolean(saved.minimized),
        connectedAt: saved.connectedAt ?? Date.now(),
      });
      store().bump();
      return;
    }
    const active = await refreshLiveGroupCall(saved.call.conversationId);
    if (active && active.id === saved.call.id) {
      store().patch({
        call: active,
        micOn: saved.micOn ?? true,
        speakerOn: saved.speakerOn ?? true,
        minimized: Boolean(saved.minimized),
        connectedAt: saved.connectedAt ?? Date.now(),
      });
      await joinGroupCall(Boolean(saved.cameraOn));
    } else {
      sessionStorage.removeItem(GROUP_CALL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  } finally {
    restoringGroup = false;
  }
}

/** Subscribe once to the socket (called by GroupCallScreen on mount). */
export function ensureGroupCallListener() {
  if (typeof window === "undefined") return;
  if (!listening) {
    listening = true;
    wsClient.onFrame(onFrame);
  }
  void restoreGroupCallIfAny();
}
