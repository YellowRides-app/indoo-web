"use client";
/* eslint-disable @next/next/no-img-element -- blob: and gateway media URLs, not optimisable by next/image */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  ConnectionQuality,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type LocalTrackPublication,
  type RemoteTrack,
  type RemoteTrackPublication,
  type TrackPublication,
} from "livekit-client";
import { ChevronDown, Circle, CircleDot } from "lucide-react";
import {
  Call,
  CallRemove,
  Lock1,
  Microphone,
  MicrophoneSlash,
  Refresh,
  Setting4,
  UserAdd,
  Video,
  VideoSlash,
  VolumeHigh,
  VolumeLow,
  WifiSquare,
} from "iconsax-react";
import { useChatStore, type ActiveCallSession } from "@/store/useChatStore";
import { isDevLocalSession } from "@/services/apiClient";
import { pushDevRelayCall } from "@/services/devRelaySync";
import { callService, ensureCallStateListener, noteCallEnd, takeCallEnd } from "@/services/callService";
import { soundService } from "@/services/soundService";
import { wsClient } from "@/services/wsClient";
import { MeshSession } from "@/services/rtcMesh";
import { useAuthStore } from "@/store/useAuthStore";
import { useGroupCallStore } from "@/store/useGroupCallStore";
import { BottomSheet } from "@/components/status/statusWidgets";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  formatCallDuration,
  livekitUrlOf,
  loadCallMediaPrefs,
  phoneCallApi,
  recordDevCallHistory,
  restoreActiveCallIfAny,
  saveCallMediaPrefs,
} from "./callApi";
import {
  LK_AUDIO_OPTIONS,
  LK_ROOM_OPTIONS,
  VOICE_CONSTRAINTS,
  applySenderVideoQuality,
  livekitVideoQuality,
  lkVideoOptions,
  qualityConstraints,
  type CallQuality,
} from "./livekitOptions";
import { AddPeopleSheet } from "./AddPeopleSheet";
import { addPeopleToOneToOne } from "./groupCallController";
import {
  AvatarBackdrop,
  CallAvatar,
  CallColors,
  CallControlPill,
  Glass,
  PulsingAvatar,
  useChromeAutoHide,
  useNow,
  type PillButtonSpec,
} from "./callUi";

type Phase = "outgoing" | "incoming" | "connecting" | "connected" | "ended";
type Quality = CallQuality;

/** How long "Call ended" stays up before the screen closes (phone: endedLinger). */
const ENDED_LINGER_MS = 2200;

interface EndedSnapshot {
  call: ActiveCallSession;
  talkSecs: number | null;
  reason: "ended" | "cancelled";
  /** Phone's CallSession.serverStatus: BUSY, REJECTED, MISSED, FAILED, ACCEPTED_ELSEWHERE, … */
  serverStatus?: string | null;
}

/** Phone: after the other side leaves the LiveKit room, hang up if they don't come back. */
const REMOTE_GONE_MS = 30_000;


/**
 * 1:1 call screens (phone: incoming_call_screen.dart, video_call_screen.dart —
 * voice uses the same layout): ringing screen with accept / decline, then a
 * FaceTime-style stage with a frosted header, state badges and control pill.
 * Minimizing shows the green "Tap to return to call" bar.
 * Media still runs on the web's WebRTC / LiveKit plumbing.
 */
export function CallModal() {
  const t = useT();
  const isAuthHydrated = useAuthStore((s) => s.isHydrated);
  const activeCall = useChatStore((s) => s.activeCall);
  const setActiveCall = useChatStore((s) => s.setActiveCall);
  const updateActiveCall = useChatStore((s) => s.updateActiveCall);
  const callMinimized = useChatStore((s) => s.callMinimized);
  const setCallMinimized = useChatStore((s) => s.setCallMinimized);

  const [micOn, setMicOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [quality, setQuality] = useState<Quality>("auto");
  const [qualityOpen, setQualityOpen] = useState(false);
  const [poorConnection, setPoorConnection] = useState(false);
  const [remoteMicMuted, setRemoteMicMuted] = useState(false);
  const [remoteVideo, setRemoteVideo] = useState(false);
  const [, setMediaRevision] = useState(0);
  const [ended, setEnded] = useState<EndedSnapshot | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [selfFocused, setSelfFocused] = useState(false);
  /** LiveKit: has the other side joined the room yet / did they drop out? */
  const [peerLink, setPeerLink] = useState<"waiting" | "joined" | "gone">("waiting");

  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoEls = useRef(new Set<HTMLVideoElement>());
  const remoteVideoEls = useRef(new Set<HTMLVideoElement>());
  const remoteAudioEl = useRef<HTMLAudioElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const livekitRoomRef = useRef<Room | null>(null);
  /** Peer-to-peer media for `transport: "mesh"` calls (no SFU), incl. renegotiation. */
  const meshRef = useRef<MeshSession | null>(null);
  const meshReadyRef = useRef<Promise<MeshSession | null> | null>(null);
  const lastCallRef = useRef<ActiveCallSession | null>(null);
  const endedByMeRef = useRef(false);
  /** Local mic/camera for LiveKit calls (published into the room once joined). */
  const lkLocalReadyRef = useRef<Promise<MediaStream | null> | null>(null);
  const qualityRef = useRef<Quality>("auto");
  const hangUpRef = useRef<(failed?: boolean) => Promise<void>>(async () => undefined);

  useEffect(() => {
    ensureCallStateListener();
    if (!isAuthHydrated) return;
    void restoreActiveCallIfAny();
  }, [isAuthHydrated]);

  const bump = useCallback(() => setMediaRevision((n) => n + 1), []);
  const localVideoRef = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    localVideoEls.current.add(el);
    if (el.srcObject !== localStreamRef.current) el.srcObject = localStreamRef.current;
  }, []);
  const dropLocalVideo = useCallback((el: HTMLVideoElement | null) => {
    if (el) localVideoEls.current.delete(el);
  }, []);
  const remoteVideoRef = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    remoteVideoEls.current.add(el);
    if (el.srcObject !== remoteStreamRef.current) el.srcObject = remoteStreamRef.current;
  }, []);
  const dropRemoteVideo = useCallback((el: HTMLVideoElement | null) => {
    if (el) remoteVideoEls.current.delete(el);
  }, []);

  // Keep a copy of the call so a remote hang-up can still show "Call ended".
  useEffect(() => {
    if (activeCall) {
      lastCallRef.current = activeCall;
      endedByMeRef.current = false;
      setEnded(null);
      return;
    }
    const last = lastCallRef.current;
    lastCallRef.current = null;
    if (!last || endedByMeRef.current) return;
    // Became a group call ("Add people"): no "Call ended" screen, the group call takes over.
    if (useGroupCallStore.getState().handedOff?.callId === last.callId) {
      setCallMinimized(false);
      return;
    }
    if (useChatStore.getState().callMinimized) {
      setCallMinimized(false);
      return;
    }
    const notice = takeCallEnd(last.callId);
    setEnded({
      call: last,
      talkSecs: last.status === "active" && last.startedAt ? Math.floor((Date.now() - last.startedAt) / 1000) : null,
      reason: "ended",
      serverStatus: notice?.status ?? null,
    });
  }, [activeCall, setCallMinimized]);

  useEffect(() => {
    if (!ended) return;
    const id = window.setTimeout(() => setEnded(null), ENDED_LINGER_MS);
    return () => window.clearTimeout(id);
  }, [ended]);

  // Ringtone / ringback while ringing.
  const ringing = activeCall?.status === "ringing" ? activeCall.direction : null;
  const ringingCallId = activeCall?.callId;
  useEffect(() => {
    if (!ringing) {
      soundService.stopAllLoops();
      return;
    }
    soundService.startLoop(ringing === "incoming" ? "ringtone" : "ringback", 0.55);
    return () => {
      soundService.stopAllLoops();
    };
  }, [ringingCallId, ringing]);

  // Browser notification for an incoming call (spec §18), closed once answered / ended.
  const ringingPeer = activeCall?.peerName;
  const ringingVideoCall = activeCall?.callType === "VIDEO";
  useEffect(() => {
    if (ringing !== "incoming" || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    let n: Notification | null = null;
    try {
      n = new Notification(ringingPeer || "IndooChat", {
        body: ringingVideoCall ? t("calls_status_incoming_video") : t("calls_status_incoming_voice"),
        tag: `call-${ringingCallId}`,
        icon: "/favicon.ico",
        requireInteraction: true,
      });
      n.onclick = () => {
        window.focus();
        useChatStore.getState().setCallMinimized(false);
        n?.close();
      };
    } catch {
      // Notifications unavailable (e.g. insecure origin)
    }
    return () => n?.close();
  }, [ringing, ringingCallId, ringingPeer, ringingVideoCall, t]);

  // Remote audio level: "speaker" loud, otherwise quieter (no earpiece on the web).
  useEffect(() => {
    if (remoteAudioEl.current) remoteAudioEl.current.volume = speakerOn ? 1 : 0.6;
  }, [speakerOn]);

  // Attach streams to whatever <video>/<audio> elements are mounted.
  useEffect(() => {
    localVideoEls.current.forEach((el) => {
      if (el.srcObject !== localStreamRef.current) el.srcObject = localStreamRef.current;
    });
    remoteVideoEls.current.forEach((el) => {
      if (el.srcObject !== remoteStreamRef.current) el.srcObject = remoteStreamRef.current;
    });
    if (remoteAudioEl.current && remoteAudioEl.current.srcObject !== remoteStreamRef.current) {
      remoteAudioEl.current.srcObject = remoteStreamRef.current;
      remoteAudioEl.current.volume = speakerOn ? 1 : 0.6;
    }
  });

  const callId = activeCall?.callId;
  const isVideoCall = activeCall?.callType === "VIDEO";

  // Local media & WebRTC signalling (unchanged plumbing).
  useEffect(() => {
    const call = useChatStore.getState().activeCall;
    if (!call) return;
    let cancelled = false;
    const savedPrefs = loadCallMediaPrefs(call.callId);
    const initialMic = savedPrefs?.micOn ?? true;
    const video = savedPrefs?.cameraOn ?? call.cameraOn ?? call.callType === "VIDEO";
    const initialSpeaker = savedPrefs?.speakerOn ?? video;
    const initialQuality: Quality = savedPrefs?.quality ?? "auto";
    setMicOn(initialMic);
    setCameraOn(video);
    setSpeakerOn(initialSpeaker);
    setRemoteVideo(false);
    setRemoteMicMuted(false);
    setPoorConnection(false);
    setQuality(initialQuality);
    qualityRef.current = initialQuality;
    setSelfFocused(false);
    setPeerLink("waiting");

    if (call.transport === "livekit") {
      // Same mic/camera the room will publish; shown as the self preview while ringing.
      lkLocalReadyRef.current = (async () => {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: VOICE_CONSTRAINTS,
            video: video ? { facingMode: "user", ...qualityConstraints(initialQuality) } : false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE_CONSTRAINTS });
            setCameraOn(false);
          } catch {
            stream = new MediaStream(); // no mic: still hear the other side
          }
        }
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return null;
        }
        stream.getAudioTracks().forEach((tr) => {
          tr.enabled = initialMic;
        });
        stream.getVideoTracks().forEach((tr) => {
          tr.enabled = video;
        });
        localStreamRef.current = stream;
        bump();
        return stream;
      })();
      return () => {
        cancelled = true;
        lkLocalReadyRef.current = null;
        livekitRoomRef.current?.disconnect();
        livekitRoomRef.current = null;
        localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        localStreamRef.current = null;
        remoteStreamRef.current = null;
      };
    }

    if (call.callId.startsWith("dev-call-")) {
      let devTimer: number | undefined;
      void (async () => {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: VOICE_CONSTRAINTS,
            video: video ? { facingMode: "user", ...qualityConstraints(initialQuality) } : false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE_CONSTRAINTS });
            if (!cancelled) setCameraOn(false);
          } catch {
            stream = new MediaStream();
          }
        }
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        stream.getAudioTracks().forEach((tr) => {
          tr.enabled = initialMic;
        });
        stream.getVideoTracks().forEach((tr) => {
          tr.enabled = video;
        });
        localStreamRef.current = stream;
        bump();
      })();
      const isRelayPeer =
        call.peerId === "peer-dummy" ||
        call.peerId === "dev-mahi" ||
        call.peerName === "Dummy User" ||
        call.peerName === "Mahi";
      if (call.status !== "active" && !isRelayPeer) {
        devTimer = window.setTimeout(() => {
          if (!cancelled && useChatStore.getState().activeCall?.callId === call.callId) {
            updateActiveCall({ status: "active", startedAt: call.startedAt ?? Date.now() });
          }
        }, 650);
      }
      return () => {
        cancelled = true;
        if (devTimer) window.clearTimeout(devTimer);
        localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        localStreamRef.current = null;
        remoteStreamRef.current = null;
      };
    }

    if (call.transport === "mesh") {
      meshReadyRef.current = (async () => {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: video ? { facingMode: "user", ...qualityConstraints(initialQuality) } : false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            setCameraOn(false);
          } catch {
            stream = new MediaStream(); // no mic: still hear the other side
          }
        }
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return null;
        }
        stream.getAudioTracks().forEach((tr) => {
          tr.enabled = initialMic;
        });
        stream.getVideoTracks().forEach((tr) => {
          tr.enabled = video;
        });
        localStreamRef.current = stream;
        const sync = () => {
          const peer = meshRef.current?.peers.get(call.peerId);
          remoteStreamRef.current = peer?.stream ?? null;
          const liveVideo = peer?.stream.getVideoTracks().some((tr) => tr.readyState === "live" && !tr.muted) ?? false;
          setRemoteVideo(Boolean(peer?.cameraOn) && liveVideo);
          setRemoteMicMuted(peer ? !peer.micOn : false);
          setPoorConnection(peer?.state === "disconnected");
          bump();
        };
        const mesh = new MeshSession({
          callId: call.callId,
          selfId: useAuthStore.getState().user?.userId ?? "",
          localStream: stream,
          onChange: sync,
        });
        mesh.setMedia({ micOn: initialMic, cameraOn: video && stream.getVideoTracks().length > 0 });
        if (call.status === "active") mesh.connect(call.peerId);
        meshRef.current = mesh;
        bump();
        return mesh;
      })();
      return () => {
        cancelled = true;
        meshRef.current?.close();
        meshRef.current = null;
        meshReadyRef.current = null;
        localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        localStreamRef.current = null;
        remoteStreamRef.current = null;
      };
    }

    const initMedia = async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        localStreamRef.current = stream;
        bump();

        const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            wsClient.send({ type: "CALL_ICE", callId: call.callId, candidate: JSON.stringify(event.candidate) });
          }
        };
        pc.ontrack = (event) => {
          const remote = event.streams[0];
          if (!remote) return;
          remoteStreamRef.current = remote;
          setRemoteVideo(remote.getVideoTracks().length > 0);
          bump();
        };
        pc.onconnectionstatechange = () => {
          setPoorConnection(pc.connectionState === "disconnected");
        };

        if (call.direction === "outgoing" && !call.authToken) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          wsClient.send({ type: "CALL_OFFER", calleeId: call.peerId, sdp: offer.sdp || "", callType: call.callType });
        }
      } catch {
        // Camera / mic unavailable
      }
    };
    void initMedia();

    const unsubIce = wsClient.onIceCandidate(async (id, candJson) => {
      if (id !== call.callId || !pcRef.current) return;
      try {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(JSON.parse(candJson)));
      } catch {
        // Ignore invalid ICE
      }
    });
    const unsubAns = wsClient.onCallAnswer(async (id, sdp) => {
      if (id !== call.callId || !pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription({ type: "answer", sdp });
      } catch {
        // Ignore
      }
    });

    return () => {
      cancelled = true;
      unsubIce();
      unsubAns();
      localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = null;
      remoteStreamRef.current = null;
      pcRef.current?.close();
      pcRef.current = null;
      livekitRoomRef.current?.disconnect();
      livekitRoomRef.current = null;
    };
  }, [callId, bump]);

  useEffect(() => {
    if (!callId) return;
    saveCallMediaPrefs({ callId, micOn, cameraOn, speakerOn, quality });
  }, [callId, micOn, cameraOn, speakerOn, quality]);

  // LiveKit room (phone: LiveKitService.connect). The caller joins while it
  // rings, so media flows the moment the callee picks up; the callee joins
  // with the token from POST /calls/{id}/accept. URL = backend join.livekitUrl.
  const status = activeCall?.status;
  const authToken = activeCall?.authToken;
  const transport = activeCall?.transport;
  const lkUrl = activeCall?.livekitUrl || (transport ? "" : process.env.NEXT_PUBLIC_LIVEKIT_URL || "");
  const canJoin = activeCall?.direction === "outgoing" || status === "active";
  const isLiveKit = transport === "livekit" || (!transport && Boolean(lkUrl));
  useEffect(() => {
    if (!callId || !isLiveKit || !canJoin || !authToken || authToken === "webrtc" || !lkUrl) return;
    let disposed = false;
    let goneTimer: number | undefined;
    const room = new Room(LK_ROOM_OPTIONS);
    livekitRoomRef.current = room;

    const remote = () => {
      if (!remoteStreamRef.current) remoteStreamRef.current = new MediaStream();
      return remoteStreamRef.current;
    };
    const peerJoined = () => {
      window.clearTimeout(goneTimer);
      setPeerLink("joined");
      // The callee only gets a token after accepting, so their arrival also means "accepted".
      const cur = useChatStore.getState().activeCall;
      if (cur?.callId === callId && cur.status !== "active") {
        useChatStore.getState().updateActiveCall({ status: "active", startedAt: cur.startedAt ?? Date.now() });
      }
    };
    room.on(RoomEvent.ConnectionQualityChanged, (q, participant) => {
      if (participant === room.localParticipant) setPoorConnection(q === ConnectionQuality.Poor || q === ConnectionQuality.Lost);
    });
    room.on(RoomEvent.ParticipantConnected, peerJoined);
    room.on(RoomEvent.ParticipantDisconnected, () => {
      if (room.remoteParticipants.size > 0) return;
      // The server ends the call when the other side leaves; this is the fallback.
      setPeerLink("gone");
      window.clearTimeout(goneTimer);
      goneTimer = window.setTimeout(() => void hangUpRef.current(), REMOTE_GONE_MS);
    });
    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
      remote().addTrack(track.mediaStreamTrack);
      if (track.kind === Track.Kind.Video) setRemoteVideo(true);
      peerJoined();
      bump();
    });
    room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      remoteStreamRef.current?.removeTrack(track.mediaStreamTrack);
      if (track.kind === Track.Kind.Video) setRemoteVideo(false);
      bump();
    });
    const onMute = (muted: boolean) => (pub: TrackPublication) => {
      if (pub.kind === Track.Kind.Audio) setRemoteMicMuted(muted);
      if (pub.kind === Track.Kind.Video) setRemoteVideo(!muted);
    };
    room.on(RoomEvent.TrackMuted, (pub, participant) => {
      if (participant !== room.localParticipant) onMute(true)(pub);
    });
    room.on(RoomEvent.TrackUnmuted, (pub, participant) => {
      if (participant !== room.localParticipant) onMute(false)(pub);
    });
    room.on(RoomEvent.Reconnecting, () => setPoorConnection(true));
    room.on(RoomEvent.Reconnected, () => setPoorConnection(false));

    void (async () => {
      const local = (await lkLocalReadyRef.current) ?? localStreamRef.current;
      if (disposed) return;
      try {
        await room.connect(lkUrl, authToken);
      } catch (e) {
        let reconnected = false;
        try {
          const join = await phoneCallApi.token(callId);
          const freshUrl = livekitUrlOf(join) || lkUrl;
          if (!disposed && join?.token && freshUrl) {
            await room.connect(freshUrl, join.token);
            useChatStore.getState().updateActiveCall({ authToken: join.token, livekitUrl: freshUrl });
            reconnected = true;
          }
        } catch {
          // Retry with fresh token failed too.
        }
        if (!reconnected) {
          console.warn("[call] LiveKit connect failed", lkUrl, e);
          if (!disposed) {
            noteCallEnd({ callId, status: "FAILED" });
            void hangUpRef.current(true);
          }
          return;
        }
      }
      if (disposed) return;
      if (room.remoteParticipants.size > 0) peerJoined();
      const audio = local?.getAudioTracks()[0];
      const cam = local?.getVideoTracks()[0];
      try {
        if (audio) await room.localParticipant.publishTrack(audio, LK_AUDIO_OPTIONS);
        else await room.localParticipant.setMicrophoneEnabled(true);
        if (cam) await room.localParticipant.publishTrack(cam, lkVideoOptions(qualityRef.current));
      } catch (e) {
        console.warn("[call] LiveKit publish failed", e);
      }
    })();

    return () => {
      disposed = true;
      window.clearTimeout(goneTimer);
      void room.disconnect(false);
      if (livekitRoomRef.current === room) livekitRoomRef.current = null;
    };
  }, [callId, isLiveKit, canJoin, authToken, lkUrl, bump]);

  /* ---------------- actions ---------------- */
  const toggleMute = () => {
    const next = !micOn;
    setMicOn(next);
    localStreamRef.current?.getAudioTracks().forEach((tr) => {
      tr.enabled = next;
    });
    livekitRoomRef.current?.localParticipant.setMicrophoneEnabled(next).catch(() => undefined);
    meshRef.current?.setMedia({ micOn: next, cameraOn });
  };

  const toggleSpeaker = () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    if (remoteAudioEl.current) {
      remoteAudioEl.current.volume = next ? 1 : 0.6;
      void remoteAudioEl.current.play().catch(() => undefined);
    }
  };

  const toggleCamera = async () => {
    const next = !cameraOn;
    if (!localStreamRef.current) localStreamRef.current = new MediaStream();
    const stream = localStreamRef.current;
    if (next && stream.getVideoTracks().length === 0) {
      // Voice call → turn the camera on.
      try {
        const cam = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, ...qualityConstraints(qualityRef.current) },
        });
        const track = cam.getVideoTracks()[0];
        const room = livekitRoomRef.current;
        if (track && room) {
          stream.addTrack(track);
          await room.localParticipant.publishTrack(track, lkVideoOptions(qualityRef.current)).catch(() => undefined);
        } else if (track) {
          if (meshRef.current) {
            // Adds the track to the peer connection → renegotiation (new offer over call.signal).
            meshRef.current.addTrack(track);
          } else {
            stream.addTrack(track);
            pcRef.current?.addTrack(track, stream);
          }
        }
      } catch {
        useChatStore.getState().showToast(t("web_call_camera_unavailable", undefined, "Camera unavailable or permission denied"));
        return;
      }
    }
    setCameraOn(next);
    stream.getVideoTracks().forEach((tr) => {
      tr.enabled = next;
    });
    // Mutes / unmutes our published camera (it never captures a second one).
    const room = livekitRoomRef.current;
    const camPub = room?.localParticipant.getTrackPublication(Track.Source.Camera) as
      | LocalTrackPublication
      | undefined;
    if (camPub?.track) {
      await (next ? camPub.unmute() : camPub.mute()).catch(() => undefined);
    } else if (room) {
      await room.localParticipant.setCameraEnabled(next).catch(() => undefined);
    }
    meshRef.current?.setMedia({ micOn, cameraOn: next });
    updateActiveCall({ cameraOn: next });
    bump();
  };

  const flipCamera = async () => {
    const nextMode = facingMode === "user" ? "environment" : "user";
    try {
      const currentDeviceId = localStreamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
      let constraints: MediaTrackConstraints = { facingMode: { ideal: nextMode }, ...qualityConstraints(qualityRef.current) };
      if (navigator.mediaDevices?.enumerateDevices) {
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
        if (cams.length > 1 && currentDeviceId) {
          const curIdx = cams.findIndex((d) => d.deviceId === currentDeviceId);
          const other = cams[(curIdx + 1) % cams.length];
          if (other?.deviceId) constraints = { deviceId: { exact: other.deviceId }, ...qualityConstraints(qualityRef.current) };
        } else if (cams.length <= 1) {
          useChatStore.getState().showToast(t("web_call_single_camera", undefined, "Only one camera detected on this device"));
          return;
        }
      }
      const next = await navigator.mediaDevices.getUserMedia({ video: constraints });
      const newTrack = next.getVideoTracks()[0];
      if (!newTrack) return;
      const stream = localStreamRef.current;
      const camPub = livekitRoomRef.current?.localParticipant.getTrackPublication(Track.Source.Camera) as
        | LocalTrackPublication
        | undefined;
      if (stream && camPub?.track) {
        const old = stream.getVideoTracks();
        await camPub.track.replaceTrack(newTrack, true);
        old.forEach((tr) => {
          tr.stop();
          stream.removeTrack(tr);
        });
        stream.addTrack(newTrack);
        setFacingMode(nextMode);
        bump();
      } else if (stream && meshRef.current) {
        meshRef.current.replaceTrack("video", newTrack);
        setFacingMode(nextMode);
        bump();
      } else if (stream) {
        stream.getVideoTracks().forEach((tr) => {
          tr.stop();
          stream.removeTrack(tr);
        });
        stream.addTrack(newTrack);
        const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === "video");
        if (sender) await sender.replaceTrack(newTrack);
        setFacingMode(nextMode);
        bump();
      }
    } catch {
      useChatStore.getState().showToast(t("web_call_single_camera", undefined, "Only one camera detected on this device"));
    }
  };

  const applyQuality = async (q: Quality) => {
    setQuality(q);
    qualityRef.current = q;
    setQualityOpen(false);
    const track = localStreamRef.current?.getVideoTracks()[0];
    await track?.applyConstraints(qualityConstraints(q)).catch(() => undefined);

    // Update outgoing WebRTC / Mesh / LiveKit sender bitrate smoothly without dropping the call.
    await meshRef.current?.applyVideoQuality(q);
    if (pcRef.current) {
      await Promise.all(
        pcRef.current
          .getSenders()
          .filter((s) => s.track?.kind === "video")
          .map((s) => applySenderVideoQuality(s, q))
      );
    }
    const room = livekitRoomRef.current;
    const pub = room?.localParticipant.getTrackPublication(Track.Source.Camera) as LocalTrackPublication | undefined;
    if (room && pub?.track) {
      const sender = (pub.track as { sender?: RTCRtpSender }).sender;
      if (sender) {
        await applySenderVideoQuality(sender, q);
      } else {
        const lkTrack = pub.track;
        const wasMuted = pub.isMuted;
        try {
          await room.localParticipant.unpublishTrack(lkTrack, false);
          const next = await room.localParticipant.publishTrack(lkTrack.mediaStreamTrack, lkVideoOptions(q));
          if (wasMuted) await next.mute();
        } catch {
          // keep the current publication
        }
      }
    }
    // Also adjust subscribed remote video quality on LiveKit SFU calls.
    if (room) {
      const rk = livekitVideoQuality(q);
      room.remoteParticipants.forEach((rp) => {
        rp.trackPublications.forEach((tp) => {
          if (tp.kind === Track.Kind.Video) {
            (tp as RemoteTrackPublication).setVideoQuality?.(rk);
          }
        });
      });
    }

    const qLabel =
      q === "fullHd"
        ? t("calls_quality_full_hd")
        : q === "hd"
          ? t("calls_quality_hd")
          : t("calls_quality_auto");
    useChatStore.getState().showToast(`${t("calls_quality_title")}: ${qLabel}`);
  };

  const handleAccept = async () => {
    const call = useChatStore.getState().activeCall;
    if (!call) return;
    updateActiveCall({ status: "connecting" });
    if (call.transport === "livekit") {
      try {
        const res = await phoneCallApi.accept(call.callId);
        const join = res?.join;
        updateActiveCall({
          status: "active",
          startedAt: Date.now(),
          authToken: join?.token || call.authToken,
          livekitUrl: livekitUrlOf(join),
        });
      } catch {
        // CALL_EXPIRED: the caller hung up, or another of our devices answered first.
        noteCallEnd({ callId: call.callId, status: "ENDED" });
        endedByMeRef.current = false;
        setActiveCall(null);
      }
      return;
    }
    if (call.transport === "mesh") {
      try {
        await phoneCallApi.accept(call.callId);
      } catch {
        endedByMeRef.current = true;
        setActiveCall(null);
        return;
      }
      // We dial the caller (they are already waiting); they answer our offer.
      const mesh = await meshReadyRef.current;
      mesh?.connect(call.peerId);
      updateActiveCall({ status: "active", startedAt: Date.now() });
      return;
    }
    try {
      await callService.acceptCall(call.callId);
    } catch {
      // Fallback to WebRTC WS answer
    }
    if (pcRef.current && call.remoteSdp) {
      try {
        await pcRef.current.setRemoteDescription({ type: "offer", sdp: call.remoteSdp });
        const answer = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(answer);
        wsClient.send({ type: "CALL_ANSWER", callId: call.callId, sdp: answer.sdp || "" });
      } catch {
        // Ignore
      }
    }
    updateActiveCall({ status: "active", startedAt: Date.now() });
  };

  const hangUp = async (failed = false) => {
    const call = useChatStore.getState().activeCall;
    if (!call) return;
    const id = call.callId;
    const incomingRinging = call.direction === "incoming" && call.status === "ringing";
    const outgoingRinging = call.direction === "outgoing" && call.status === "ringing";
    endedByMeRef.current = true;
    soundService.stopAllLoops();
    soundService.play("call_end", 0.6);
    const minimized = useChatStore.getState().callMinimized;
    setCallMinimized(false);
    const notice = takeCallEnd(id);
    if (!minimized) {
      setEnded({
        call,
        talkSecs: call.status === "active" && call.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : null,
        reason: outgoingRinging ? "cancelled" : "ended",
        serverStatus: failed ? "FAILED" : (notice?.status ?? null),
      });
    }
    setActiveCall(null);
    if (id.startsWith("dev-call-") || id.startsWith("call-link-") || isDevLocalSession()) {
      const selfId = useAuthStore.getState().user?.userId || "me";
      const secs = call.status === "active" && call.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : null;
      const endedStatus = failed
        ? "FAILED"
        : incomingRinging
          ? "REJECTED"
          : outgoingRinging
            ? "CANCELLED"
            : "ENDED";
      recordDevCallHistory({
        id,
        callerId: call.direction === "incoming" ? call.peerId : selfId,
        calleeId: call.direction === "incoming" ? selfId : call.peerId,
        type: call.callType === "VIDEO" ? "video" : "audio",
        status: endedStatus,
        direction: call.direction,
        otherParty: { userId: call.peerId, name: call.peerName, avatarUrl: call.peerAvatarUrl ?? null },
        createdAt: call.startedAt ?? Date.now(),
        durationSeconds: secs,
        isGroup: false,
        conversationId: null,
        participantCount: null,
      });
      if (
        call.peerId === "peer-dummy" ||
        call.peerId === "dev-mahi" ||
        call.peerName === "Dummy User" ||
        call.peerName === "Mahi"
      ) {
        void pushDevRelayCall({
          id,
          status: incomingRinging ? "rejected" : "ended",
        });
      }
      return;
    }
    if (call.transport === "mesh" || call.transport === "livekit") {
      const req = failed
        ? phoneCallApi.end(id, true)
        : incomingRinging
          ? phoneCallApi.reject(id)
          : outgoingRinging
            ? phoneCallApi.cancel(id)
            : phoneCallApi.end(id);
      await req.catch(() => phoneCallApi.end(id).catch(() => undefined));
      return;
    }
    wsClient.send({ type: "CALL_END", callId: id, reason: incomingRinging ? "DECLINED" : "NORMAL" });
    if (incomingRinging) await callService.rejectCall(id).catch(() => undefined);
    else await callService.endCall(id).catch(() => undefined);
  };

  useEffect(() => {
    hangUpRef.current = hangUp;
  });

  /* ---------------- derived ---------------- */
  const call = activeCall ?? ended?.call ?? null;
  const phase: Phase | null = !call
    ? null
    : !activeCall
      ? "ended"
      : activeCall.status === "active"
        ? "connected"
        : activeCall.status === "connecting"
          ? "connecting"
          : activeCall.direction === "incoming"
            ? "incoming"
            : "outgoing";

  const live = phase !== null && phase !== "ended";
  const connected = phase === "connected";
  const now = useNow(connected || Boolean(callMinimized && live));
  const elapsedSecs = connected && activeCall?.startedAt ? Math.floor((now - activeCall.startedAt) / 1000) : 0;

  const statusLabel = (() => {
    if (!call || !phase) return "";
    switch (phase) {
      case "outgoing":
        return t("calls_status_ringing");
      case "incoming":
        return call.callType === "VIDEO" ? t("calls_status_incoming_video") : t("calls_status_incoming_voice");
      case "connecting":
        return t("calls_status_connecting");
      case "connected":
        if (isLiveKit && peerLink === "gone") return t("calls_status_reconnecting");
        if (isLiveKit && peerLink === "waiting") return t("calls_status_connecting");
        return "";
      case "ended": {
        // Phone: call_widgets.dart callStatusText (CallPhase.ended).
        const st = ended?.serverStatus ?? null;
        const outgoing = call.direction === "outgoing";
        if (ended?.talkSecs && (!st || st === "ENDED"))
          return t("calls_ended_with_duration", { duration: formatCallDuration(ended.talkSecs) });
        switch (st) {
          case "BUSY":
            return t("calls_status_busy");
          case "REJECTED":
            return outgoing ? t("calls_status_declined") : t("calls_status_ended");
          case "MISSED":
            return outgoing ? t("calls_status_no_answer") : t("calls_status_ended");
          case "CANCELLED":
            return t("calls_status_cancelled");
          case "FAILED":
            return t("calls_status_failed");
          case "BLOCKED":
            return t("calls_status_blocked");
          case "ACCEPTED_ELSEWHERE":
            return t("calls_status_answered_elsewhere");
        }
        if (ended?.reason === "cancelled") return t("calls_status_cancelled");
        return t("calls_status_ended");
      }
    }
  })();
  const statusLine = connected && !statusLabel ? formatCallDuration(elapsedSecs) : statusLabel;

  // Escape = back, which minimizes (the call keeps running).
  useEffect(() => {
    if (!live || callMinimized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !qualityOpen && !addOpen) {
        // Defer one tick so Radix Dialog Escape handling doesn't close a sheet AND minimize the call on the same keydown.
        if (document.querySelector('[role="dialog"][data-state="open"]')) return;
        setCallMinimized(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, callMinimized, qualityOpen, addOpen, setCallMinimized]);

  const chrome = useChromeAutoHide(connected && remoteVideo);

  if (!call || !phase || typeof document === "undefined") return null;
  if (phase === "ended" && callMinimized) return null;

  const peerName = call.peerName;
  const hiddenWhenMinimized = callMinimized && live;

  const act = (f: () => void | Promise<void>) =>
    live
      ? () => {
          chrome.poke();
          void f();
        }
      : null;

  const localHasVideo = cameraOn && Boolean(localStreamRef.current?.getVideoTracks().length);
  const ringingVideo = !connected && localHasVideo && phase !== "incoming";
  const remoteStatus = connected ? (isVideoCall && !remoteVideo ? t("calls_status_camera_off") : null) : statusLabel;

  const buttons: PillButtonSpec[] = [
    {
      icon: speakerOn ? <VolumeHigh size={22} color="currentColor" /> : <VolumeLow size={22} color="currentColor" />,
      label: t("calls_control_speaker"),
      on: speakerOn,
      onTap: act(toggleSpeaker),
    },
    {
      icon: cameraOn ? <Video size={22} color="currentColor" /> : <VideoSlash size={22} color="currentColor" />,
      label: isVideoCall ? t("calls_control_camera") : t("calls_control_video"),
      on: !cameraOn && isVideoCall,
      onTap: act(toggleCamera),
    },
    {
      icon: micOn ? <Microphone size={22} color="currentColor" /> : <MicrophoneSlash size={22} color="currentColor" />,
      label: micOn ? t("calls_control_mute") : t("calls_control_unmute"),
      on: !micOn,
      onTap: act(toggleMute),
    },
    ...(isVideoCall || cameraOn
      ? [
          {
            icon: <Setting4 size={22} color="currentColor" />,
            label: t("calls_control_quality"),
            on: quality !== "auto",
            onTap: act(() => setQualityOpen(true)),
          },
        ]
      : []),
    ...(cameraOn
      ? [{ icon: <Refresh size={22} color="currentColor" />, label: t("calls_control_flip"), onTap: act(flipCamera) }]
      : []),
    {
      icon: <CallRemove size={22} color="currentColor" />,
      label: t("calls_control_end"),
      danger: true,
      onTap: () => void hangUp(),
    },
  ];

  const badges = [
    ...(connected && remoteMicMuted
      ? [{ icon: <MicrophoneSlash size={14} color="#fff" />, text: t("calls_remote_muted", { name: peerName }) }]
      : []),
    ...(live && poorConnection ? [{ icon: <WifiSquare size={14} color="#fff" />, text: t("calls_poor_connection") }] : []),
  ];

  const selfAvatarUrl = useAuthStore.getState().user?.avatarUrl;
  const showingSelfMain = ringingVideo || selfFocused;
  const remoteHasVideo = remoteVideo && Boolean(remoteStreamRef.current);

  const screen = (
    <>
      <audio ref={remoteAudioEl} autoPlay className="hidden" />

      {/* Green "Tap to return to call" bar (phone: OngoingCallBar) */}
      {hiddenWhenMinimized && (
        <button
          type="button"
          onClick={() => setCallMinimized(false)}
          className="fixed inset-x-0 top-0 z-[85] flex items-center gap-2 px-4 py-2 text-left text-white"
          style={{ backgroundColor: phase === "incoming" ? "var(--primary)" : CallColors.ongoingBar }}
        >
          {isVideoCall || cameraOn ? <Video size={20} color="#fff" className="pointer-events-none" /> : <Call size={20} color="#fff" className="pointer-events-none" />}
          <span className="pointer-events-none min-w-0 flex-1 truncate text-[13px] font-semibold">
            {peerName} · {phase === "incoming" ? t("calls_incoming_bar") : t("calls_ongoing_bar")}
          </span>
          <span className="pointer-events-none text-[15px] tabular-nums">{statusLine}</span>
        </button>
      )}

      <div
        role="dialog"
        aria-label={peerName}
        className={cn("fixed inset-0 z-[80] select-none overflow-hidden bg-black text-white", hiddenWhenMinimized && "hidden")}
      >
        {phase === "incoming" ? (
          <IncomingScreen
            call={call}
            statusLine={statusLine}
            localVideoRef={localVideoRef}
            dropLocalVideo={dropLocalVideo}
            hasLocalVideo={localHasVideo}
            onDecline={() => void hangUp()}
            onAccept={() => void handleAccept()}
          />
        ) : (
          <>
            {/* Stage */}
            <div className="absolute inset-0" onClick={chrome.toggle}>
              {showingSelfMain ? (
                localHasVideo ? (
                  <video
                    ref={(el) => (el ? localVideoRef(el) : undefined)}
                    autoPlay
                    muted
                    playsInline
                    className={cn("absolute inset-0 h-full w-full object-cover", facingMode === "user" && "-scale-x-100")}
                  />
                ) : (
                  <AvatarBackdrop
                    name={t("common_you")}
                    src={selfAvatarUrl}
                    status={ringingVideo ? remoteStatus : cameraOn ? null : t("calls_status_camera_off")}
                  />
                )
              ) : remoteHasVideo ? (
                <video ref={remoteVideoRef} autoPlay muted playsInline className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <AvatarBackdrop name={peerName} src={call.peerAvatarUrl} status={remoteStatus} />
              )}

              {ringingVideo && (
                <div
                  className="pointer-events-none absolute inset-0 flex flex-col items-center"
                  style={{
                    background: "linear-gradient(to bottom, rgba(0,0,0,0.55), transparent, rgba(0,0,0,0.4))",
                    paddingTop: "28vh",
                  }}
                >
                  <CallAvatar name={peerName} src={call.peerAvatarUrl} size={112} />
                  <p className="mt-4 text-[16px] text-white/85">{remoteStatus}</p>
                </div>
              )}
            </div>

            {!ringingVideo && (
              <SelfPreview
                chromeVisible={chrome.visible}
                hasVideo={selfFocused ? remoteHasVideo : localHasVideo}
                mirror={!selfFocused && facingMode === "user"}
                muted={selfFocused ? remoteMicMuted : !micOn}
                youLabel={selfFocused ? peerName : t("common_you")}
                avatarUrl={selfFocused ? call.peerAvatarUrl : selfAvatarUrl}
                videoRef={selfFocused ? remoteVideoRef : localVideoRef}
                dropVideo={selfFocused ? dropRemoteVideo : dropLocalVideo}
                onTap={() => {
                  chrome.poke();
                  setSelfFocused((v) => !v);
                }}
              />
            )}

            {/* Chrome: header, badges, control pill */}
            <div
              className={cn(
                "pointer-events-none absolute inset-0 flex flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
              )}
            >
              <div
                className={cn(
                  "px-3 pt-1 transition-all duration-300",
                  chrome.visible ? "translate-y-0 opacity-100" : "-translate-y-6 opacity-0"
                )}
              >
                <div className={cn("flex h-10 items-center gap-2", chrome.visible && "pointer-events-auto")}>
                  <div className="flex w-11 sm:w-16 shrink-0 justify-start">
                    {live && (
                      <button
                        type="button"
                        title={t("calls_control_minimize")}
                        onClick={() => setCallMinimized(true)}
                      >
                        <Glass className="flex h-10 w-10 items-center justify-center">
                          <ChevronDown className="h-5 w-5" />
                        </Glass>
                      </button>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 justify-center">
                    <Glass className="flex h-11 min-w-0 items-center pl-3 pr-4">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-[var(--online)]"
                        style={{ boxShadow: "0 0 6px color-mix(in srgb, var(--online) 60%, transparent)" }}
                      />
                      <span className="ml-[10px] min-w-0">
                        <span className="block truncate text-[15px] font-semibold leading-[1.2] tracking-[-0.2px]">
                          {peerName}
                        </span>
                        <span className="block truncate text-[12px] font-medium leading-[1.2] tabular-nums text-white/70">
                          {statusLine}
                        </span>
                      </span>
                    </Glass>
                  </div>
                  <div className="flex w-11 sm:w-16 shrink-0 justify-end">
                    {connected && (
                      <button
                        type="button"
                        title={t("calls_add_people")}
                        onClick={() => {
                          chrome.poke();
                          setAddOpen(true);
                        }}
                      >
                        <Glass className="flex h-10 w-10 items-center justify-center">
                          <UserAdd size={20} color="#fff" />
                        </Glass>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {badges.length > 0 && (
                <div className="mt-2 flex flex-wrap justify-center gap-2 px-3">
                  {badges.map((b) => (
                    <span key={b.text} className="flex items-center gap-[6px] rounded-full bg-black/45 px-3 py-[6px] text-[12px]">
                      {b.icon}
                      {b.text}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex-1" />

              <div
                className={cn(
                  "flex justify-center pb-3 transition-all duration-300",
                  chrome.visible ? "pointer-events-auto translate-y-0 opacity-100" : "translate-y-6 opacity-0"
                )}
              >
                <CallControlPill buttons={buttons} />
              </div>
            </div>
          </>
        )}
      </div>

      <AddPeopleSheet
        open={addOpen}
        exclude={new Set([call.peerId, useAuthStore.getState().user?.userId ?? ""])}
        onClose={() => setAddOpen(false)}
        onRing={async (ids) => {
          setAddOpen(false);
          const id = activeCall?.callId;
          if (id?.startsWith("dev-call-") || isDevLocalSession()) {
            useChatStore.getState().showToast(t("calls_add_people_sent", { count: ids.length }));
            return;
          }
          const ok = id ? await addPeopleToOneToOne(id, ids, cameraOn) : false;
          useChatStore
            .getState()
            .showToast(ok ? t("calls_add_people_sent", { count: ids.length }) : t("calls_add_people_failed"));
        }}
      />

      <BottomSheet open={qualityOpen} onClose={() => setQualityOpen(false)} title={t("calls_quality_title")}>
        <div className="py-2">
          <p className="px-5 py-2 text-[15px] font-bold">{t("calls_quality_title")}</p>
          {(
            [
              ["auto", t("calls_quality_auto"), t("calls_quality_auto_desc")],
              ["hd", t("calls_quality_hd"), t("calls_quality_hd_desc")],
              ["fullHd", t("calls_quality_full_hd"), t("calls_quality_full_hd_desc")],
            ] as const
          ).map(([q, title, desc]) => (
            <button
              key={q}
              type="button"
              onClick={() => void applyQuality(q)}
              className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-[var(--chatlist-active)]"
            >
              {quality === q ? (
                <CircleDot className="h-5 w-5 text-[var(--primary)]" />
              ) : (
                <Circle className="h-5 w-5 text-[var(--text-secondary)]" />
              )}
              <span>
                <span className="block text-[15px]">{title}</span>
                <span className="block text-[12px] text-[var(--text-secondary)]">{desc}</span>
              </span>
            </button>
          ))}
        </div>
      </BottomSheet>
    </>
  );

  return createPortal(screen, document.body);
}

/** Full-screen ringing UI (phone: IncomingCallScreen). */
function IncomingScreen({
  call,
  statusLine,
  hasLocalVideo,
  localVideoRef,
  dropLocalVideo,
  onDecline,
  onAccept,
}: {
  call: ActiveCallSession;
  statusLine: string;
  hasLocalVideo: boolean;
  localVideoRef: (el: HTMLVideoElement | null) => void;
  dropLocalVideo: (el: HTMLVideoElement | null) => void;
  onDecline: () => void;
  onAccept: () => void;
}) {
  const t = useT();
  const video = call.callType === "VIDEO";
  const [busy, setBusy] = useState(false);
  const videoEl = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = videoEl.current;
    return () => dropLocalVideo(el);
  }, [dropLocalVideo]);

  return (
    <div className="absolute inset-0">
      {/* Backdrop: our camera for video calls, else the caller's photo blurred */}
      {video && hasLocalVideo ? (
        <video
          ref={(el) => {
            videoEl.current = el;
            localVideoRef(el);
          }}
          autoPlay
          muted
          playsInline
          className="absolute inset-0 h-full w-full -scale-x-100 object-cover"
        />
      ) : call.peerAvatarUrl ? (
        <img src={call.peerAvatarUrl} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover blur-[40px]" />
      ) : (
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(to bottom, color-mix(in srgb, var(--primary) 28%, #000), #000)" }}
        />
      )}
      <div
        className="absolute inset-0"
        style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0.55), rgba(0,0,0,0.35) 50%, rgba(0,0,0,0.75))" }}
      />

      <div className="absolute inset-0 flex flex-col items-center px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
        <div className="h-4" />
        <span className="flex items-center gap-[6px] rounded-full border-[0.6px] border-white/[0.18] bg-white/[0.12] px-4 py-2 text-[12px] font-medium text-white/85 backdrop-blur-[20px]">
          <Lock1 size={12} variant="Bold" color="rgba(255,255,255,0.85)" />
          {t("calls_incoming_e2e")}
        </span>
        <div className="flex-[2]" />
        <PulsingAvatar size={112}>
          <CallAvatar name={call.peerName} src={call.peerAvatarUrl} size={112} />
        </PulsingAvatar>
        <p className="mt-4 line-clamp-2 text-center text-[30px] font-semibold leading-[1.15] tracking-[-0.4px]">
          {call.peerName}
        </p>
        <p className="mt-2 flex items-center gap-[6px] text-[15px] text-white/70">
          {video ? (
            <Video size={14} variant="Bold" color="rgba(255,255,255,0.7)" />
          ) : (
            <Call size={14} variant="Bold" color="rgba(255,255,255,0.7)" />
          )}
          {statusLine}
        </p>
        <div className="flex-[3]" />
        <div className="flex w-full max-w-[420px] items-start justify-between px-6">
          <RingAction
            label={t("calls_action_decline")}
            color={CallColors.decline}
            icon={<CallRemove size={28} color="#fff" />}
            onTap={busy ? undefined : onDecline}
          />
          <RingAction
            label={t("calls_action_accept")}
            color={CallColors.accept}
            icon={video ? <Video size={28} color="#fff" /> : <Call size={28} color="#fff" />}
            onTap={
              busy
                ? undefined
                : () => {
                    setBusy(true);
                    onAccept();
                  }
            }
          />
        </div>
        <div className="h-10" />
      </div>
    </div>
  );
}

function RingAction({
  label,
  color,
  icon,
  onTap,
}: {
  label: string;
  color: string;
  icon: React.ReactNode;
  onTap?: () => void;
}) {
  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        aria-label={label}
        onClick={onTap}
        className="flex h-[68px] w-[68px] items-center justify-center rounded-full transition-transform active:scale-90"
        style={{ backgroundColor: color }}
      >
        {icon}
      </button>
      <span className="mt-3 text-[14px] font-medium text-white/85">{label}</span>
    </div>
  );
}

/** Draggable corner preview that swaps main/corner view when clicked (phone: _selfPreview). */
function SelfPreview({
  chromeVisible,
  hasVideo,
  mirror,
  muted,
  youLabel,
  avatarUrl,
  videoRef,
  dropVideo,
  onTap,
}: {
  chromeVisible: boolean;
  hasVideo: boolean;
  mirror: boolean;
  muted: boolean;
  youLabel: string;
  avatarUrl?: string | null;
  videoRef: (el: HTMLVideoElement | null) => void;
  dropVideo: (el: HTMLVideoElement | null) => void;
  onTap: () => void;
}) {
  const [corner, setCorner] = useState({ x: 1, y: -1 });
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const [vw, setVw] = useState(() => (typeof window === "undefined" ? 400 : window.innerWidth));
  const [vh, setVh] = useState(() => (typeof window === "undefined" ? 800 : window.innerHeight));

  useEffect(() => {
    const onResize = () => {
      setVw(window.innerWidth);
      setVh(window.innerHeight);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => {
    const el = videoEl.current;
    return () => dropVideo(el);
  }, [dropVideo, hasVideo]);

  const w = Math.max(76, Math.min(112, vw * 0.28));
  const h = Math.min(w * 1.45, Math.max(88, vh * 0.34));
  const m = 12;
  const top = chromeVisible ? 56 : m;
  const bottom = Math.max(top, vh - (chromeVisible ? 96 : m) - h);
  const at = (c: { x: number; y: number }) => ({ x: c.x < 0 ? m : vw - m - w, y: c.y < 0 ? top : bottom });
  const pos = drag ?? at(corner);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    movedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.px;
    const dy = e.clientY - s.py;
    if (!movedRef.current && Math.hypot(dx, dy) <= 6) return;
    movedRef.current = true;
    setDrag({
      x: Math.min(vw - w, Math.max(0, s.x + dx)),
      y: Math.min(vh - h, Math.max(0, s.y + dy)),
    });
  };
  const onUp = () => {
    const p = drag;
    const didMove = movedRef.current;
    start.current = null;
    movedRef.current = false;
    if (didMove && p) {
      setCorner({ x: p.x + w / 2 < vw / 2 ? -1 : 1, y: p.y + h / 2 < vh / 2 ? -1 : 1 });
    }
    setDrag(null);
    if (!didMove) {
      onTap();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Switch camera view (${youLabel})`}
      title="Click to switch view · Drag to move"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onTap();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "absolute cursor-pointer overflow-hidden rounded-[20px] border border-white/20 bg-black shadow-[0_6px_16px_rgba(0,0,0,0.3)] active:scale-[0.98]",
        !drag && "transition-all duration-[420ms] ease-[cubic-bezier(0.34,1.56,0.64,1)]"
      )}
      style={{ left: pos.x, top: pos.y, width: w, height: h }}
    >
      {hasVideo ? (
        <video
          ref={(el) => {
            videoEl.current = el;
            if (el) videoRef(el);
          }}
          autoPlay
          muted
          playsInline
          className={cn("h-full w-full object-cover", mirror && "-scale-x-100")}
        />
      ) : (
        <AvatarBackdrop name={youLabel} src={avatarUrl} compact />
      )}
      <span className="pointer-events-none absolute bottom-1.5 left-1.5 max-w-[calc(100%-12px)] truncate rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white">
        {youLabel}
      </span>
      {muted && (
        <Glass className="absolute right-[6px] top-[6px] p-1">
          <MicrophoneSlash size={14} color="#fff" />
        </Glass>
      )}
    </div>
  );
}
