"use client";

import { create } from "zustand";

/**
 * Group call state (phone: features/calls/controller/group_call_controller.dart
 * `GroupCallState` + live_group_calls.dart). Logic lives in
 * components/calls/groupCallController.ts.
 */
export type GroupCallPhase = "idle" | "incoming" | "connecting" | "connected";
export type GroupCallMediaType = "audio" | "video";

/** A call running in a group, as sent by the backend (`/group-calls`, `group_call.*` frames). */
export interface GroupCallInfo {
  id: string;
  conversationId: string;
  groupName: string;
  type: GroupCallMediaType;
  startedBy: string;
  startedByName: string;
  participantIds: string[];
  /** Started by adding people to a 1:1 call (no group behind it). */
  adhoc: boolean;
  /** On the ring to the other side of that 1:1 call: move over silently. */
  upgradeFrom: string | null;
}

type Raw = Record<string, unknown>;

export function parseGroupCallInfo(raw: unknown): GroupCallInfo | null {
  let j = raw;
  if (typeof j === "string") {
    try {
      j = JSON.parse(j);
    } catch {
      return null;
    }
  }
  if (!j || typeof j !== "object") return null;
  const o = j as Raw;
  if (typeof o.id !== "string" || typeof o.conversationId !== "string") return null;
  return {
    id: o.id,
    conversationId: o.conversationId,
    groupName: typeof o.groupName === "string" ? o.groupName : "",
    type: String(o.callType ?? "").toLowerCase() === "video" ? "video" : "audio",
    startedBy: typeof o.startedBy === "string" ? o.startedBy : "",
    startedByName: typeof o.startedByName === "string" ? o.startedByName : "",
    participantIds: Array.isArray(o.participantIds) ? o.participantIds.map(String) : [],
    adhoc: o.adhoc === true,
    upgradeFrom: typeof o.upgradeFrom === "string" ? o.upgradeFrom : null,
  };
}

interface GroupCallStoreState {
  /** Calls running right now, by conversation id (the chat's "Join" bar). */
  live: Record<string, GroupCallInfo>;
  phase: GroupCallPhase;
  call: GroupCallInfo | null;
  micOn: boolean;
  cameraOn: boolean;
  speakerOn: boolean;
  frontCamera: boolean;
  minimized: boolean;
  connectedAt: number | null;
  /** Bumped on every media change so the stage re-renders. */
  revision: number;
  /** The 1:1 call we just left because it became a group call (phone: upgradedFrom). */
  handedOff: { callId: string; cameraOn: boolean } | null;
  patch: (p: Partial<GroupCallStoreState>) => void;
  setLive: (conversationId: string, call: GroupCallInfo | null) => void;
  bump: () => void;
}

export const IDLE_GROUP_CALL = {
  phase: "idle" as GroupCallPhase,
  call: null,
  micOn: true,
  cameraOn: false,
  speakerOn: true,
  frontCamera: true,
  minimized: false,
  connectedAt: null,
};

export const useGroupCallStore = create<GroupCallStoreState>((set) => ({
  live: {},
  ...IDLE_GROUP_CALL,
  revision: 0,
  handedOff: null,
  patch: (p) => set(p),
  setLive: (conversationId, call) =>
    set((s) => {
      if (!call) {
        if (!(conversationId in s.live)) return s;
        const next = { ...s.live };
        delete next[conversationId];
        return { live: next };
      }
      return { live: { ...s.live, [conversationId]: call } };
    }),
  bump: () => set((s) => ({ revision: s.revision + 1 })),
}));

/** The 1:1 call ended as "upgraded": its group call ring will pick us up. */
export function markCallHandedOff(callId: string, cameraOn: boolean) {
  useGroupCallStore.getState().patch({ handedOff: { callId, cameraOn } });
}
