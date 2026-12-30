"use client";

import { create } from "zustand";
import type { LocalMessage } from "@/db/indooDb";
import { DEFAULT_EN_STRINGS, i18nService } from "@/services/i18nService";

export type ChatFilterTab = "all" | "unread" | "favourites" | "groups";
export type WsConnectionStatus = "disconnected" | "connecting" | "reconnecting" | "connected";
export type PrivacyMode = "private" | "smart";
export type EnginePriority = "auto" | "indictrans2" | "google";
export interface CustomChatList {
  id: string;
  name: string;
  chatIds: string[];
}
export type SettingsTab =
  | "profile"
  | "intelligence"
  | "language"
  | "alerts"
  | "privacy"
  | "security"
  | "backup"
  | "devices"
  | "theme"
  | "support"
  /** Translation plan (phone: /subscription). */
  | "subscription";
export type NavTab = "chats" | "status" | "community" | "calls" | "settings";

export type WallpaperPreset =
  | "dots"
  | "midnight"
  | "ocean"
  | "rose_dusk"
  | "minimal"
  | "clean"
  | "aurora"
  | "warm";

export interface ActiveCallSession {
  callId: string;
  peerId: string;
  peerName: string;
  peerAvatarUrl?: string | null;
  callType: "VOICE" | "VIDEO";
  direction: "outgoing" | "incoming";
  status: "ringing" | "connecting" | "active" | "ended";
  authToken?: string;
  startedAt?: number;
  remoteSdp?: string;
  /** "mesh" = no SFU, media peer to peer over `call.signal` (services/rtcMesh). */
  transport?: "mesh" | "livekit";
  /** LiveKit server URL from the backend's `join.livekitUrl` (transport "livekit", same as the phone). */
  livekitUrl?: string;
  /** Camera currently on (a voice call can turn it on; carried into a group call on "Add people"). */
  cameraOn?: boolean;
  localStream?: MediaStream | null;
  remoteStream?: MediaStream | null;
}

const ACTIVE_CALL_STORAGE_KEY = "indoochat-active-call";
const CALL_PREFS_STORAGE_KEY = "indoochat-call-prefs";

function persistActiveCall(call: ActiveCallSession | null, minimized: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (!call || call.status === "ended") {
      sessionStorage.removeItem(ACTIVE_CALL_STORAGE_KEY);
      sessionStorage.removeItem(CALL_PREFS_STORAGE_KEY);
      return;
    }
    const { localStream: _l, remoteStream: _r, ...serializable } = call;
    void _l;
    void _r;
    sessionStorage.setItem(
      ACTIVE_CALL_STORAGE_KEY,
      JSON.stringify({ ...serializable, minimized, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota/security errors.
  }
}

interface ChatUiState {
  activeChatId: string | null;
  activeNavTab: NavTab;
  filterTab: ChatFilterTab;
  searchQuery: string;
  wsStatus: WsConnectionStatus;
  onlineUsers: Record<string, boolean>;
  typingUsers: Record<string, Record<string, boolean>>; // conversationId -> { userId: true }
  replyingTo: LocalMessage | null;
  editingMessage: LocalMessage | null;
  forwardingMessage: LocalMessage | null;
  liveLocationViewer: LocalMessage | null;
  infoPanelOpen: boolean;
  settingsDrawerOpen: boolean;
  /** A You-tab section is open (full screen below 600px). */
  settingsPaneOpen: boolean;
  /** App-wide toast (bottom centre). */
  toast: string | null;
  /** Community open in the right pane (Communities tab). */
  activeCommunityId: string | null;
  setActiveCommunityId: (id: string | null) => void;
  /** Bumped after a community change so lists refetch. */
  communitiesVersion: number;
  bumpCommunities: () => void;
  showToast: (msg: string) => void;
  settingsTab: SettingsTab;
  activeCall: ActiveCallSession | null;
  newChatModalOpen: boolean;
  /** Which sheet the "Select contact" screen opens on ("New group" menu item). */
  newChatInitialSheet: "none" | "group";
  broadcastModalOpen: boolean;
  starredModalOpen: boolean;
  globalSearchModalOpen: boolean;
  preferredTranslateLang: string;
  autoTranslate: boolean;
  inAppSounds: boolean;
  deliveryPulse: boolean;
  wallpaperPreset: WallpaperPreset;
  wallpaperDimming: number;
  appLockPin: string | null;
  appLocked: boolean;
  pollVersions: Record<string, number>;
  privacyMode: PrivacyMode;
  showOriginalDefault: boolean;
  smartToneMatching: boolean;
  enginePriority: EnginePriority;
  voiceDubbing: boolean;
  voicePreset: string;
  sendInHd: boolean;
  lowDataMode: boolean;
  appLang: string;
  i18nStrings: Record<string, string>;
  customLists: CustomChatList[];
  activeCustomListId: string | null;
  lockedChatIds: string[];
  chatLockPasscode: string | null;
  lockedInboxUnlocked: boolean;
  pendingJumpMessageId: string | null;
  selectedMessageIds: string[];
  callMinimized: boolean;
  missedCallBadgeCount: number;
  unviewedStatusCount: number;
  sessionReplacedNotice: string | null;
  tosNotice: { version?: string; title?: string; message?: string } | null;

  setActiveChatId: (chatId: string | null) => void;
  setActiveNavTab: (tab: NavTab) => void;
  setFilterTab: (tab: ChatFilterTab) => void;
  setSearchQuery: (q: string) => void;
  setWsStatus: (status: WsConnectionStatus) => void;
  setUserPresence: (userId: string, isOnline: boolean, lastSeen?: string | null) => void;
  /** userId -> ISO lastSeen (from /users/{id}/presence or presence frames). */
  lastSeenAt: Record<string, string>;
  setTyping: (conversationId: string, userId: string, isTyping: boolean) => void;
  setReplyingTo: (msg: LocalMessage | null) => void;
  setEditingMessage: (msg: LocalMessage | null) => void;
  setForwardingMessage: (msg: LocalMessage | null) => void;
  setLiveLocationViewer: (msg: LocalMessage | null) => void;
  setInfoPanelOpen: (open: boolean) => void;
  openSettingsDrawer: (tab?: SettingsTab) => void;
  closeSettingsDrawer: () => void;
  setActiveCall: (call: ActiveCallSession | null) => void;
  updateActiveCall: (patch: Partial<ActiveCallSession>) => void;
  setNewChatModalOpen: (open: boolean) => void;
  openNewGroup: () => void;
  setBroadcastModalOpen: (open: boolean) => void;
  setStarredModalOpen: (open: boolean) => void;
  setGlobalSearchModalOpen: (open: boolean) => void;
  setPreferredTranslateLang: (lang: string) => void;
  setAutoTranslate: (enabled: boolean) => void;
  setInAppSounds: (enabled: boolean) => void;
  setDeliveryPulse: (enabled: boolean) => void;
  setWallpaperPreset: (preset: WallpaperPreset) => void;
  setWallpaperDimming: (dimming: number) => void;
  setAppLockPin: (pin: string | null) => void;
  setAppLocked: (locked: boolean) => void;
  bumpPollVersion: (pollId: string) => void;
  hydrateTranslationPrefs: () => void;
  setPrivacyMode: (mode: PrivacyMode) => void;
  setShowOriginalDefault: (v: boolean) => void;
  setSmartToneMatching: (v: boolean) => void;
  setEnginePriority: (p: EnginePriority) => void;
  setVoiceDubbing: (v: boolean) => void;
  setVoicePreset: (p: string) => void;
  setSendInHd: (v: boolean) => void;
  setLowDataMode: (v: boolean) => void;
  setAppLang: (lang: string) => Promise<void>;
  setActiveCustomListId: (id: string | null) => void;
  createCustomList: (name: string) => void;
  deleteCustomList: (id: string) => void;
  toggleChatInCustomList: (listId: string, chatId: string) => void;
  toggleChatLock: (chatId: string) => void;
  setChatLockPasscode: (pin: string | null) => void;
  setLockedInboxUnlocked: (unlocked: boolean) => void;
  setPendingJumpMessageId: (id: string | null) => void;
  toggleSelectMessage: (msgId: string) => void;
  clearSelectedMessages: () => void;
  setCallMinimized: (minimized: boolean) => void;
  setMissedCallBadgeCount: (n: number) => void;
  setUnviewedStatusCount: (n: number) => void;
  setSessionReplacedNotice: (msg: string | null) => void;
  setTosNotice: (tos: { version?: string; title?: string; message?: string } | null) => void;
}

export const useChatStore = create<ChatUiState>((set, get) => ({
  activeChatId: null,
  activeNavTab: "chats",
  filterTab: "all",
  searchQuery: "",
  wsStatus: "disconnected",
  onlineUsers: {},
  typingUsers: {},
  replyingTo: null,
  editingMessage: null,
  forwardingMessage: null,
  liveLocationViewer: null,
  infoPanelOpen: false,
  settingsDrawerOpen: false,
  settingsPaneOpen: false,
  toast: null,
  activeCommunityId: null,
  setActiveCommunityId: (activeCommunityId) => set({ activeCommunityId }),
  communitiesVersion: 0,
  bumpCommunities: () => set((st) => ({ communitiesVersion: st.communitiesVersion + 1 })),
  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 3000);
  },
  settingsTab: "profile",
  activeCall: null,
  newChatModalOpen: false,
  newChatInitialSheet: "none",
  broadcastModalOpen: false,
  starredModalOpen: false,
  globalSearchModalOpen: false,
  preferredTranslateLang: "hi",
  autoTranslate: false,
  inAppSounds: true,
  deliveryPulse: true,
  wallpaperPreset: "dots",
  wallpaperDimming: 0,
  appLockPin: null,
  appLocked: false,
  pollVersions: {},
  privacyMode: "private",
  showOriginalDefault: false,
  smartToneMatching: false,
  enginePriority: "auto",
  voiceDubbing: false,
  voicePreset: "natural",
  sendInHd: false,
  lowDataMode: false,
  appLang: "en",
  i18nStrings: DEFAULT_EN_STRINGS,
  customLists: [],
  activeCustomListId: null,
  lockedChatIds: [],
  chatLockPasscode: null,
  lockedInboxUnlocked: false,
  pendingJumpMessageId: null,
  selectedMessageIds: [],
  callMinimized: false,
  missedCallBadgeCount: 0,
  unviewedStatusCount: 0,
  sessionReplacedNotice: null,
  tosNotice: null,

  setActiveChatId: (activeChatId) =>
    set({
      activeChatId,
      replyingTo: null,
      editingMessage: null,
      infoPanelOpen: false,
      selectedMessageIds: [],
    }),
  setActiveNavTab: (activeNavTab) =>
    set((state) => {
      if (activeNavTab === "chats") return { activeNavTab };
      const closingLocked = state.activeChatId ? state.lockedChatIds.includes(state.activeChatId) : false;
      return {
        activeNavTab,
        lockedInboxUnlocked: false,
        ...(closingLocked
          ? { activeChatId: null, infoPanelOpen: false, replyingTo: null, editingMessage: null, selectedMessageIds: [] }
          : {}),
      };
    }),
  setFilterTab: (filterTab) => set({ filterTab }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setWsStatus: (wsStatus) => set({ wsStatus }),
  lastSeenAt: {},
  setUserPresence: (userId, isOnline, lastSeen) =>
    set((state) => ({
      onlineUsers: { ...state.onlineUsers, [userId]: isOnline },
      lastSeenAt: isOnline
        ? state.lastSeenAt
        : { ...state.lastSeenAt, [userId]: lastSeen || state.lastSeenAt[userId] || new Date().toISOString() },
    })),
  setTyping: (conversationId, userId, isTyping) =>
    set((state) => {
      const currentConv = state.typingUsers[conversationId] ?? {};
      const nextConv = { ...currentConv };
      if (isTyping) {
        nextConv[userId] = true;
      } else {
        delete nextConv[userId];
      }
      return {
        typingUsers: { ...state.typingUsers, [conversationId]: nextConv },
      };
    }),
  setReplyingTo: (replyingTo) => set({ replyingTo, editingMessage: null }),
  setEditingMessage: (editingMessage) => set({ editingMessage, replyingTo: null }),
  setForwardingMessage: (forwardingMessage) => set({ forwardingMessage }),
  setLiveLocationViewer: (liveLocationViewer) => set({ liveLocationViewer }),
  setInfoPanelOpen: (infoPanelOpen) => set({ infoPanelOpen }),
  // The You tab shows its sections in the right-hand pane, like the phone.
  openSettingsDrawer: (tab = "profile") =>
    set((state) => {
      const closingLocked = state.activeChatId ? state.lockedChatIds.includes(state.activeChatId) : false;
      return {
        activeNavTab: "settings",
        settingsTab: tab,
        settingsDrawerOpen: false,
        settingsPaneOpen: true,
        lockedInboxUnlocked: false,
        ...(closingLocked
          ? { activeChatId: null, infoPanelOpen: false, replyingTo: null, editingMessage: null, selectedMessageIds: [] }
          : {}),
      };
    }),
  closeSettingsDrawer: () => set({ settingsDrawerOpen: false, settingsPaneOpen: false }),
  setActiveCall: (activeCall) => {
    persistActiveCall(activeCall, activeCall ? get().callMinimized : false);
    set({ activeCall });
  },
  updateActiveCall: (patch) =>
    set((state) => {
      const next = state.activeCall ? { ...state.activeCall, ...patch } : null;
      persistActiveCall(next, state.callMinimized);
      return { activeCall: next };
    }),
  setNewChatModalOpen: (newChatModalOpen) => set({ newChatModalOpen, newChatInitialSheet: "none" }),
  openNewGroup: () => set({ newChatModalOpen: true, newChatInitialSheet: "none" }),
  setBroadcastModalOpen: (broadcastModalOpen) => set({ broadcastModalOpen }),
  setStarredModalOpen: (starredModalOpen) => set({ starredModalOpen }),
  setGlobalSearchModalOpen: (globalSearchModalOpen) => set({ globalSearchModalOpen }),
  setPreferredTranslateLang: (preferredTranslateLang) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("indoochat-translate-lang", preferredTranslateLang);
      } catch {}
    }
    set({ preferredTranslateLang });
  },
  setAutoTranslate: (autoTranslate) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("indoochat-auto-translate", autoTranslate ? "1" : "0");
      } catch {}
    }
    set({ autoTranslate });
  },
  setInAppSounds: (inAppSounds) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("indoochat-inapp-sounds", inAppSounds ? "1" : "0");
      } catch {}
    }
    set({ inAppSounds });
  },
  setDeliveryPulse: (deliveryPulse) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("indoochat-delivery-pulse", deliveryPulse ? "1" : "0");
      } catch {}
    }
    set({ deliveryPulse });
  },
  setWallpaperPreset: (wallpaperPreset) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("indoochat-wallpaper-preset", wallpaperPreset);
      } catch {}
    }
    set({ wallpaperPreset });
  },
  setWallpaperDimming: (wallpaperDimming) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("indoochat-wallpaper-dimming", String(wallpaperDimming));
      } catch {}
    }
    set({ wallpaperDimming });
  },
  setAppLockPin: (appLockPin) => {
    if (typeof window !== "undefined") {
      try {
        if (appLockPin) {
          localStorage.setItem("indoochat-app-lock-pin", appLockPin);
        } else {
          localStorage.removeItem("indoochat-app-lock-pin");
        }
      } catch {}
    }
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("indoochat-app-locked");
        localStorage.removeItem("indoochat-app-away-since");
      } catch {}
    }
    set({ appLockPin, appLocked: false });
  },
  setAppLocked: (appLocked) => {
    if (typeof window !== "undefined") {
      try {
        // Kept across reloads so a reload can't skip the lock screen.
        if (appLocked) localStorage.setItem("indoochat-app-locked", "1");
        else localStorage.removeItem("indoochat-app-locked");
      } catch {}
    }
    set({ appLocked });
  },
  bumpPollVersion: (pollId) =>
    set((state) => ({
      pollVersions: { ...state.pollVersions, [pollId]: (state.pollVersions[pollId] ?? 0) + 1 },
    })),
  hydrateTranslationPrefs: () => {
    if (typeof window === "undefined") return;
    try {
      const lang = localStorage.getItem("indoochat-translate-lang");
      const auto = localStorage.getItem("indoochat-auto-translate");
      const sounds = localStorage.getItem("indoochat-inapp-sounds");
      const pulse = localStorage.getItem("indoochat-delivery-pulse");
      const wp = localStorage.getItem("indoochat-wallpaper-preset") as WallpaperPreset | null;
      const wpDim = localStorage.getItem("indoochat-wallpaper-dimming");
      const pin = localStorage.getItem("indoochat-app-lock-pin");
      const pMode = localStorage.getItem("indoochat-privacy-mode") as PrivacyMode | null;
      const showOrig = localStorage.getItem("indoochat-show-original");
      const tone = localStorage.getItem("indoochat-smart-tone");
      const eng = localStorage.getItem("indoochat-engine-priority") as EnginePriority | null;
      const dub = localStorage.getItem("indoochat-voice-dubbing");
      const vPre = localStorage.getItem("indoochat-voice-preset");
      const hd = localStorage.getItem("indoochat-send-hd");
      const lowD = localStorage.getItem("indoochat-low-data");
      const aLang = localStorage.getItem("indoochat-app-lang");
      const cLists = localStorage.getItem("indoochat-custom-lists");
      const lockedC = localStorage.getItem("indoochat-locked-chats");
      const lockPass = localStorage.getItem("indoochat-chat-lock-pin");

      const safeJson = <T>(raw: string | null, fallback: T): T => {
        if (!raw) return fallback;
        try {
          return JSON.parse(raw) as T;
        } catch {
          return fallback;
        }
      };

      const resolvedMode: PrivacyMode =
        // "on_demand" from older versions worked like Private.
        pMode
          ? pMode === "smart"
            ? "smart"
            : "private"
          : auto === "1"
            ? "smart"
            : "private";

      set({
        ...(lang ? { preferredTranslateLang: lang } : {}),
        autoTranslate: resolvedMode === "smart",
        privacyMode: resolvedMode,
        ...(sounds !== null ? { inAppSounds: sounds === "1" } : {}),
        ...(pulse !== null ? { deliveryPulse: pulse === "1" } : {}),
        ...(wp ? { wallpaperPreset: wp } : {}),
        ...(wpDim !== null ? { wallpaperDimming: Number(wpDim) || 0 } : {}),
        appLockPin: pin || null,
        ...(showOrig !== null ? { showOriginalDefault: showOrig === "1" } : {}),
        ...(tone !== null ? { smartToneMatching: tone === "1" } : {}),
        ...(eng ? { enginePriority: eng } : {}),
        ...(dub !== null ? { voiceDubbing: dub === "1" } : {}),
        ...(vPre ? { voicePreset: vPre } : {}),
        ...(hd !== null ? { sendInHd: hd === "1" } : {}),
        ...(lowD !== null ? { lowDataMode: lowD === "1" } : {}),
        ...(aLang ? { appLang: aLang } : {}),
        customLists: safeJson(cLists, []),
        lockedChatIds: safeJson(lockedC, []),
        ...(lockPass ? { chatLockPasscode: lockPass } : {}),
      });
      const targetLang = aLang || "en";
      void i18nService.loadQuickBundle(targetLang).then((quick) => {
        if (get().appLang === targetLang) set({ i18nStrings: quick });
      });
      void i18nService.fetchRemoteOverrides(targetLang).then((remote) => {
        if (remote && get().appLang === targetLang) set({ i18nStrings: remote });
      });
    } catch {}
  },

  setPrivacyMode: (privacyMode) => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("indoochat-privacy-mode", privacyMode);
        localStorage.setItem("indoochat-auto-translate", privacyMode === "smart" ? "1" : "0");
      } catch {}
    }
    set({ privacyMode, autoTranslate: privacyMode === "smart" });
  },
  setShowOriginalDefault: (showOriginalDefault) => {
    try { localStorage.setItem("indoochat-show-original", showOriginalDefault ? "1" : "0"); } catch {}
    set({ showOriginalDefault });
  },
  setSmartToneMatching: (smartToneMatching) => {
    try { localStorage.setItem("indoochat-smart-tone", smartToneMatching ? "1" : "0"); } catch {}
    set({ smartToneMatching });
  },
  setEnginePriority: (enginePriority) => {
    try { localStorage.setItem("indoochat-engine-priority", enginePriority); } catch {}
    set({ enginePriority });
  },
  setVoiceDubbing: (voiceDubbing) => {
    try { localStorage.setItem("indoochat-voice-dubbing", voiceDubbing ? "1" : "0"); } catch {}
    set({ voiceDubbing });
  },
  setVoicePreset: (voicePreset) => {
    try { localStorage.setItem("indoochat-voice-preset", voicePreset); } catch {}
    set({ voicePreset });
  },
  setSendInHd: (sendInHd) => {
    try { localStorage.setItem("indoochat-send-hd", sendInHd ? "1" : "0"); } catch {}
    set({ sendInHd });
  },
  setLowDataMode: (lowDataMode) => {
    try { localStorage.setItem("indoochat-low-data", lowDataMode ? "1" : "0"); } catch {}
    set({ lowDataMode });
  },
  setAppLang: async (appLang) => {
    try { localStorage.setItem("indoochat-app-lang", appLang); } catch {}
    i18nService.applyDocumentDirection(appLang);
    set({ appLang });
    const quick = await i18nService.loadQuickBundle(appLang);
    if (get().appLang !== appLang) return;
    set({ i18nStrings: quick });
    const remote = await i18nService.fetchRemoteOverrides(appLang);
    if (remote && get().appLang === appLang) {
      set({ i18nStrings: remote });
    }
  },
  setActiveCustomListId: (activeCustomListId) => set({ activeCustomListId }),
  createCustomList: (name) =>
    set((state) => {
      const clean = name.trim();
      if (!clean) return state;
      const next = [...state.customLists, { id: `list-${Date.now()}`, name: clean, chatIds: [] }];
      try { localStorage.setItem("indoochat-custom-lists", JSON.stringify(next)); } catch {}
      return { customLists: next };
    }),
  deleteCustomList: (id) =>
    set((state) => {
      const next = state.customLists.filter((l) => l.id !== id);
      try { localStorage.setItem("indoochat-custom-lists", JSON.stringify(next)); } catch {}
      return {
        customLists: next,
        activeCustomListId: state.activeCustomListId === id ? null : state.activeCustomListId,
      };
    }),
  toggleChatInCustomList: (listId, chatId) =>
    set((state) => {
      const next = state.customLists.map((l) => {
        if (l.id !== listId) return l;
        const exists = l.chatIds.includes(chatId);
        return {
          ...l,
          chatIds: exists ? l.chatIds.filter((id) => id !== chatId) : [...l.chatIds, chatId],
        };
      });
      try { localStorage.setItem("indoochat-custom-lists", JSON.stringify(next)); } catch {}
      return { customLists: next };
    }),
  toggleChatLock: (chatId) =>
    set((state) => {
      const exists = state.lockedChatIds.includes(chatId);
      const lockingNow = !exists;
      const next = exists ? state.lockedChatIds.filter((id) => id !== chatId) : [...state.lockedChatIds, chatId];
      try { localStorage.setItem("indoochat-locked-chats", JSON.stringify(next)); } catch {}
      return {
        lockedChatIds: next,
        ...(lockingNow && state.activeChatId === chatId
          ? { activeChatId: null, infoPanelOpen: false, lockedInboxUnlocked: false }
          : {}),
        ...(lockingNow && state.lockedChatIds.length === 0 ? {} : {}),
      };
    }),
  setChatLockPasscode: (chatLockPasscode) => {
    try {
      if (chatLockPasscode) localStorage.setItem("indoochat-chat-lock-pin", chatLockPasscode);
      else localStorage.removeItem("indoochat-chat-lock-pin");
    } catch {}
    set({ chatLockPasscode });
  },
  setPendingJumpMessageId: (pendingJumpMessageId) => set({ pendingJumpMessageId }),
  setLockedInboxUnlocked: (lockedInboxUnlocked) =>
    set((state) => {
      if (lockedInboxUnlocked) return { lockedInboxUnlocked: true };
      const closingLocked = state.activeChatId ? state.lockedChatIds.includes(state.activeChatId) : false;
      return {
        lockedInboxUnlocked: false,
        ...(closingLocked
          ? { activeChatId: null, infoPanelOpen: false, replyingTo: null, editingMessage: null, selectedMessageIds: [] }
          : {}),
      };
    }),
  toggleSelectMessage: (msgId) =>
    set((state) => ({
      selectedMessageIds: state.selectedMessageIds.includes(msgId)
        ? state.selectedMessageIds.filter((id) => id !== msgId)
        : [...state.selectedMessageIds, msgId],
    })),
  clearSelectedMessages: () => set({ selectedMessageIds: [] }),
  setCallMinimized: (callMinimized) => {
    const active = get().activeCall;
    if (active) persistActiveCall(active, callMinimized);
    set({ callMinimized });
  },
  setMissedCallBadgeCount: (missedCallBadgeCount) => set({ missedCallBadgeCount }),
  setUnviewedStatusCount: (unviewedStatusCount) => set({ unviewedStatusCount }),
  setSessionReplacedNotice: (sessionReplacedNotice) => set({ sessionReplacedNotice }),
  setTosNotice: (tosNotice) => set({ tosNotice }),
}));
