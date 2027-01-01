"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "motion/react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { authService, ensureCacheOwner } from "@/services/authService";
import { getDevMeProfile, syncDevProfileFromServer } from "@/services/devLocalData";
import { indooDb } from "@/db/indooDb";
import { useAuthStore } from "@/store/useAuthStore";
import { ApiError } from "@/services/apiClient";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { AppLoading } from "@/components/common/AppLoading";
import { useT } from "@/lib/i18n";
import { APP_LOCALES } from "@/services/i18nService";
import { COUNTRIES, dialOf, flagOf } from "@/lib/countries";
import { TargetLanguageSheet, resolveTargetLanguageLabel, useTargetLanguages } from "@/components/settings/IntelligenceScreen";
import { useChatStore } from "@/store/useChatStore";

/** English fallbacks for the zod messages below (they store i18n keys). */
const VALIDATION_FALLBACKS: Record<string, string> = {
  web_phone_too_long: "Phone number too long",
  web_phone_digits_only: "Digits only (no spaces or dashes)",
  web_otp_enter_4_digit: "Enter the 4-digit SMS OTP",
  web_otp_exactly_4_digits: "OTP must be exactly 4 digits",
};

/** Renders `template` with `{name}` placeholders replaced by bold `values`. */
function withBold(template: string, values: Record<string, string>) {
  return template.split(/(\{\w+\})/g).map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    return m && values[m[1]] !== undefined ? (
      <strong key={i} className="text-[var(--text-primary)]">{values[m[1]]}</strong>
    ) : (
      part
    );
  });
}


const phoneSchema = z.object({
  countryCode: z.string().min(2),
  phoneNumber: z
    .string()
    .trim()
    .min(7, "auth_invalid_phone")
    .max(15, "web_phone_too_long")
    .regex(/^\d+$/, "web_phone_digits_only"),
});

const otpSchema = z.object({
  otp: z
    .string()
    .trim()
    .length(4, "web_otp_enter_4_digit")
    .regex(/^\d{4}$/, "web_otp_exactly_4_digits"),
});

const profileSetupSchema = z.object({
  displayName: z.string().trim().min(2, "profile_setup_invalid_name").max(60),
  preferredLang: z.string().min(2),
});

type PhoneFormValues = z.infer<typeof phoneSchema>;
type OtpFormValues = z.infer<typeof otpSchema>;
type ProfileSetupValues = z.infer<typeof profileSetupSchema>;

export default function LoginPage() {
  const t = useT();
  const appLang = useChatStore((s) => s.appLang);
  const setAppLang = useChatStore((s) => s.setAppLang);
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const keepSignedIn = useAuthStore((s) => s.keepSignedIn);
  const setKeepSignedIn = useAuthStore((s) => s.setKeepSignedIn);

  const [mode, setMode] = useState<"qr" | "phone">("qr");
  const [step, setStep] = useState<"phone" | "otp" | "profile">("phone");
  const [fullPhone, setFullPhone] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // QR state
  const [qrValue, setQrValue] = useState<string>("");
  const [qrSupportedByBackend, setQrSupportedByBackend] = useState<boolean>(true);
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number>(120);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<"loading" | "ready" | "scanned" | "expired">("loading");
  // Short welcome after the phone approved the link, before the dashboard opens.
  const [linkWelcome, setLinkWelcome] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profileLangOpen, setProfileLangOpen] = useState(false);
  const targetLanguages = useTargetLanguages();

  const phoneForm = useForm<PhoneFormValues>({
    resolver: zodResolver(phoneSchema),
    defaultValues: { countryCode: "IN", phoneNumber: "" },
  });

  const otpForm = useForm<OtpFormValues>({
    resolver: zodResolver(otpSchema),
    defaultValues: { otp: "" },
  });

  const profileForm = useForm<ProfileSetupValues>({
    resolver: zodResolver(profileSetupSchema),
    defaultValues: { displayName: "", preferredLang: "en" },
  });

  useEffect(() => {
    if (!isHydrated || !accessToken || step === "profile") return;
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
      const dev = new URLSearchParams(window.location.search).get("dev");
      if (dev === "dummy" || dev === "mahi") return;
    }
    router.replace("/chat");
  }, [isHydrated, accessToken, router, step]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPageShow = () => {
      const st = useAuthStore.getState();
      if (st.isHydrated && st.accessToken && step !== "profile") {
        router.replace("/chat");
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [router, step]);

  // One QR at a time: dev mode runs effects twice, which made several link sessions at once.
  const qrLoading = useRef(false);
  const loadQrCode = useCallback(async () => {
    if (qrLoading.current) return;
    qrLoading.current = true;
    try {
      await loadQrCodeOnce();
    } finally {
      qrLoading.current = false;
    }
  }, []);

  const loadQrCodeOnce = async () => {
    setQrStatus("loading");
    setErrorMsg(null);
    // Spec §3 flow first: /devices/link/start + WS /link/{id}.
    const link = await authService.startDeviceLink();
    if (link) {
      setLinkId(link.linkId);
      setQrSupportedByBackend(false); // the legacy poller stays off
      setQrValue(link.qrPayload);
      setQrSecondsLeft(link.ttlSeconds);
      setQrStatus("ready");
      return;
    }
    setLinkId(null);
    const res = await authService.generateQrSession();
    if (res.supported && res.data?.qrToken) {
      setQrSupportedByBackend(true);
      setQrValue(res.data.qrToken);
      setQrSecondsLeft(60);
      setQrStatus("ready");
    } else {
      setQrSupportedByBackend(false);
      setQrValue(res.fallbackToken || "indoochat://link-pending");
      setQrSecondsLeft(60);
      setQrStatus("ready");
    }
  };

  useEffect(() => {
    if (!isHydrated || (accessToken && step !== "profile") || mode !== "qr") return;
    loadQrCode();
  }, [isHydrated, accessToken, step, mode, loadQrCode]);

  // QR Countdown & Auto-refresh
  useEffect(() => {
    if (mode !== "qr" || qrStatus === "loading" || qrStatus === "scanned" || linkWelcome) return;
    const timer = setInterval(() => {
      setQrSecondsLeft((prev) => {
        if (prev <= 1) {
          setQrStatus("expired");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [mode, qrStatus, linkWelcome]);

  // Wait for the phone to approve this link (WS /link/{linkId}).
  // t is read through a ref so a late /i18n load doesn't reopen the socket.
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    if (mode !== "qr" || !linkId) return;
    return authService.waitForDeviceLink(linkId, (e) => {
      if (e.type === "scanned") setQrStatus("scanned");
      else if (e.type === "approved") {
        setLinkWelcome(true);
        window.setTimeout(() => router.replace("/chat"), 1800);
      }
      else if (e.type === "expired") setQrStatus("expired");
      else if (e.type === "rejected") {
        setInfoMsg(tRef.current("web_link_declined", undefined, "Link request was declined on your phone."));
        setQrStatus("expired");
      }
    });
  }, [mode, linkId, router]);

  // Poll QR status when backend supports QR endpoints
  useEffect(() => {
    if (mode !== "qr" || !qrSupportedByBackend || !qrValue || qrStatus !== "ready") return;
    const poll = setInterval(async () => {
      const status = await authService.pollQrStatus(qrValue);
      if (!status) return;
      if (status.status === "scanned") {
        setQrStatus("scanned");
      } else if (status.status === "approved") {
        setLinkWelcome(true);
        window.setTimeout(() => router.replace("/chat"), 1800);
      } else if (status.status === "expired") {
        setQrStatus("expired");
      }
    }, 2500);
    return () => clearInterval(poll);
  }, [mode, qrSupportedByBackend, qrValue, qrStatus, router]);

  // OTP cooldown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const onSendOtp = async (values: PhoneFormValues) => {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const normalized = `${dialOf(values.countryCode)}${values.phoneNumber}`;
    try {
      const res = await authService.sendOtp(normalized);
      setFullPhone(normalized);
      setCooldown(res.resendAfterSeconds ?? 60);
      if (res.devOtp) {
        setInfoMsg(`Development OTP: ${res.devOtp}`);
      } else {
        setInfoMsg(t("auth_otp_subtitle", { phone: normalized }));
      }
      setStep("otp");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : t("web_could_not_send_otp", undefined, "Could not send OTP. Check gateway connection."));
    } finally {
      setBusy(false);
    }
  };

  const onVerifyOtp = async (values: OtpFormValues) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await authService.verifyOtp(fullPhone, values.otp);
      const user = useAuthStore.getState().user;
      if (res.isNewUser || !user?.isProfileComplete) {
        setStep("profile");
      } else {
        router.replace("/chat");
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : t("auth_otp_incorrect"));
    } finally {
      setBusy(false);
    }
  };

  const onResendOtp = async () => {
    if (cooldown > 0 || !fullPhone) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await authService.resendOtp(fullPhone);
      otpForm.reset({ otp: "" });
      setCooldown(res.resendAfterSeconds ?? 60);
      setInfoMsg(res.devOtp ? `Development OTP: ${res.devOtp}` : t("web_otp_resent", undefined, "A new 4-digit OTP has been sent."));
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : t("web_otp_resend_failed", undefined, "Failed to resend OTP."));
    } finally {
      setBusy(false);
    }
  };

  const onDevQuickLogin = async (overridePhone?: string, presetDisplayName?: string) => {
    const rawNumber = phoneForm.getValues("phoneNumber") || "9999999999";
    const code = dialOf(phoneForm.getValues("countryCode") || "IN");
    const target = overridePhone || `${code}${rawNumber}`;
    setBusy(true);
    setErrorMsg(null);
    try {
      await authService.devTokenLogin(target);
      const user = useAuthStore.getState().user;
      if (presetDisplayName && (!user?.displayName || !user?.isProfileComplete)) {
        await authService.setupProfile(presetDisplayName, "en");
        router.replace("/chat");
        return;
      }
      if (!user || !user.isProfileComplete) {
        setStep("profile");
        setMode("phone");
      } else {
        router.replace("/chat");
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : "Dev token login failed. Ensure gateway is running on localhost:8080 in development mode."
      );
    } finally {
      setBusy(false);
    }
  };

  const onProfileSubmit = async (values: ProfileSetupValues) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await authService.setupProfile(values.displayName, values.preferredLang);
      router.replace("/chat");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : t("profile_could_not_save_check_your"));
    } finally {
      setBusy(false);
    }
  };

  const onDevMahiLogin = useCallback(async () => {
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined" && window.location.hostname === "127.0.0.1") {
      const target = `${window.location.protocol}//localhost${window.location.port ? `:${window.location.port}` : ""}/login?dev=mahi`;
      window.location.replace(target);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const now = Date.now();
      const auth = useAuthStore.getState();
      auth.setKeepSignedIn(true);
      auth.setTokens("dev-mahi-token", "");
      const syncedProfile = await syncDevProfileFromServer({
        userId: "dev-mahi",
        displayName: "Mahi",
        phone: "+91 99999 99999",
        about: "Building IndooChat",
        preferredLang: "en",
        avatarUrl: null,
        avatarThumbnailUrl: null,
        isProfileComplete: true,
        lastSeenPrivacy: "contacts",
        onlinePrivacy: "contacts",
        aboutPrivacy: "everyone",
        profilePhotoPrivacy: "everyone",
        readReceiptsEnabled: true,
      });
      auth.setUser(syncedProfile);
      await ensureCacheOwner("dev-mahi");
      await indooDb.chats.bulkPut([
        {
          id: "dev-chat-dummy",
          kind: "direct",
          title: "Dummy User",
          peerUserId: "peer-dummy",
          lastMessagePreview: "Hi Mahi! Ready for two-way test.",
          lastMessageAt: now - 15_000,
          lastMessageSenderId: "peer-dummy",
          unreadCount: 0,
          isPinned: true,
          isMuted: false,
          isArchived: false,
          updatedAt: now,
        },
        {
          id: "dev-chat-1",
          kind: "direct",
          title: "Aarav",
          peerUserId: "peer-aarav",
          lastMessagePreview: "Check the new compact delete menu UI!",
          lastMessageAt: now - 30_000,
          lastMessageSenderId: "dev-mahi",
          unreadCount: 0,
          isPinned: true,
          isMuted: false,
          isArchived: false,
          updatedAt: now,
        },
        {
          id: "dev-chat-2",
          kind: "group",
          title: "IndooChat Team",
          memberCount: 4,
          lastMessagePreview: "Let's test message actions & delete flow",
          lastMessageAt: now - 180_000,
          lastMessageSenderId: "peer-riya",
          unreadCount: 1,
          isPinned: false,
          isMuted: false,
          isArchived: false,
          updatedAt: now - 180_000,
        },
      ]);
      await indooDb.messages.bulkPut([
        {
          id: "dev-msg-1",
          clientMessageId: "dev-msg-1",
          conversationId: "dev-chat-1",
          senderId: "peer-aarav",
          senderName: "Aarav",
          ciphertext: "",
          decodedText: "Hello Mahi! How are you doing today? Let's test live chat translation.",
          contentType: "text",
          messageType: 1,
          status: 2,
          bucket: 0,
          createdAt: now - 150_000,
        },
        {
          id: "dev-msg-1b",
          clientMessageId: "dev-msg-1b",
          conversationId: "dev-chat-1",
          senderId: "peer-aarav",
          senderName: "Aarav",
          ciphertext: "",
          decodedText: "नमस्ते माही! आज मौसम बहुत अच्छा है।",
          contentType: "text",
          messageType: 1,
          status: 2,
          bucket: 0,
          createdAt: now - 120_000,
        },
        {
          id: "dev-msg-2",
          clientMessageId: "dev-msg-2",
          conversationId: "dev-chat-1",
          senderId: "dev-mahi",
          senderName: "Mahi",
          ciphertext: "",
          decodedText: "Haan, ab side mein chhota menu aur line-wise delete options aate hain!",
          contentType: "text",
          messageType: 1,
          status: 2,
          bucket: 0,
          createdAt: now - 60_000,
        },
        {
          id: "dev-msg-3",
          clientMessageId: "dev-msg-3",
          conversationId: "dev-chat-1",
          senderId: "dev-mahi",
          senderName: "Mahi",
          ciphertext: "",
          decodedText: "Check the new compact delete menu UI!",
          contentType: "text",
          messageType: 1,
          status: 2,
          bucket: 0,
          createdAt: now - 30_000,
        },
        {
          id: "dev-msg-4",
          clientMessageId: "dev-msg-4",
          conversationId: "dev-chat-2",
          senderId: "peer-riya",
          senderName: "Riya",
          ciphertext: "",
          decodedText: "Let's test message actions & delete flow",
          contentType: "text",
          messageType: 1,
          status: 2,
          bucket: 0,
          createdAt: now - 180_000,
        },
      ]);
      useChatStore.getState().setActiveChatId("dev-chat-1");
      router.replace("/chat");
    } finally {
      setBusy(false);
    }
  }, [router]);

  const onDevDummyLogin = useCallback(async () => {
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined" && window.location.hostname === "localhost") {
      const target = `${window.location.protocol}//127.0.0.1${window.location.port ? `:${window.location.port}` : ""}/login?dev=dummy`;
      window.location.replace(target);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const now = Date.now();
      const auth = useAuthStore.getState();
      auth.setKeepSignedIn(true);
      auth.setTokens("dev-dummy-token", "");
      const dummyProfile = getDevMeProfile({
        userId: "peer-dummy",
        displayName: "Dummy User",
        phone: "+91 98000 12345",
        about: "Testing IndooChat",
        preferredLang: "en",
        avatarUrl: null,
        avatarThumbnailUrl: null,
        isProfileComplete: true,
        lastSeenPrivacy: "contacts",
        onlinePrivacy: "contacts",
        aboutPrivacy: "everyone",
        profilePhotoPrivacy: "everyone",
        readReceiptsEnabled: true,
      });
      auth.setUser(dummyProfile);
      await ensureCacheOwner("peer-dummy");
      await indooDb.chats.bulkPut([
        {
          id: "dev-chat-mahi",
          kind: "direct",
          title: "Mahi",
          peerUserId: "dev-mahi",
          lastMessagePreview: "Testing live chat & calls with Dummy User",
          lastMessageAt: now - 20_000,
          lastMessageSenderId: "dev-mahi",
          unreadCount: 0,
          isPinned: true,
          isMuted: false,
          isArchived: false,
          updatedAt: now,
        },
      ]);
      useChatStore.getState().setActiveChatId("dev-chat-mahi");
      router.replace("/chat");
    } finally {
      setBusy(false);
    }
  }, [router]);

  const autoDevTriggered = useRef(false);
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    if (!isHydrated || autoDevTriggered.current) return;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const dev = params.get("dev");
      if (dev === "dummy") {
        autoDevTriggered.current = true;
        void onDevDummyLogin();
      } else if (dev === "mahi") {
        autoDevTriggered.current = true;
        void onDevMahiLogin();
      }
    }
  }, [isHydrated, onDevDummyLogin, onDevMahiLogin]);

  if (!isHydrated || (accessToken && step !== "profile")) {
    return <AppLoading />;
  }

  return (
    <div className="chat-canvas relative flex min-h-dvh flex-col items-center px-3 pb-6 sm:px-4 sm:pb-8 text-[var(--text-primary)] transition-colors">
      <header className="relative z-10 flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 py-3 sm:py-5">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <img src="/logo.png" alt="IndooChat" className="h-8 w-8 sm:h-9 sm:w-9 rounded-[10px] object-cover" />
          <span className="text-[18px] sm:text-[20px] font-semibold tracking-tight text-[var(--primary)]">IndooChat</span>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <label className="indoo-pressable relative inline-flex h-[36px] sm:h-[40px] items-center gap-1.5 sm:gap-2 rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] pl-2.5 pr-7 sm:pl-3.5 sm:pr-8 text-[12px] sm:text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]">
            <Globe className="h-[18px] w-[18px] text-[var(--primary)]" />
            <select
              aria-label={t("web_choose_language", undefined, "Choose language")}
              value={(appLang || "en").split(/[-_]/)[0]}
              onChange={(e) => void setAppLang(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            >
              {APP_LOCALES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeName}{l.nativeName !== l.name ? ` (${l.name})` : ""}
                </option>
              ))}
            </select>
            <span>{APP_LOCALES.find((l) => l.code === (appLang || "en").split(/[-_]/)[0])?.nativeName ?? "English"}</span>
            <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-[var(--text-secondary)]" />
          </label>
          <ThemeToggle variant="pill" />
        </div>
      </header>

      <motion.main
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className={`relative z-10 mt-3 sm:mt-6 w-full ${mode === "qr" ? "max-w-[1000px]" : "max-w-[560px]"} rounded-[24px] sm:rounded-[32px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-4 py-6 sm:px-8 sm:py-10 shadow-[var(--shadow-card)] md:px-14 md:py-12`}
      >
        <div className={mode === "qr" ? "flex flex-col gap-7 sm:gap-10 md:flex-row md:items-start md:justify-between" : "flex flex-col gap-6 sm:gap-8"}>
          <div className="min-w-0 flex-1">
            <h1 className="text-[24px] sm:text-[32px] font-normal tracking-tight text-[var(--text-primary)] md:text-[36px]">
              {mode === "qr"
                ? t("web_login_scan_title", undefined, "Scan to log in")
                : t("web_login_phone_title", undefined, "Log in with phone number")}
            </h1>

            {mode === "qr" ? (
              <ol className="mt-8 text-[17px] text-[var(--text-primary)]">
                  <li className="relative flex items-start gap-4 pb-7">
                    <span aria-hidden className="absolute left-[13px] top-7 h-[calc(100%-28px)] w-px bg-[var(--text-secondary)]/40" />
                    <span className="flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full border border-[var(--text-primary)] text-[13px] font-medium text-[var(--text-primary)]">
                      1
                    </span>
                    <span className="pt-0.5">
                      {withBold(t("web_login_step_open", undefined, "Open {app} on your phone"), { app: "IndooChat" })}
                    </span>
                  </li>
                  <li className="relative flex items-start gap-4 pb-7">
                    <span aria-hidden className="absolute left-[13px] top-7 h-[calc(100%-28px)] w-px bg-[var(--text-secondary)]/40" />
                    <span className="flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full border border-[var(--text-primary)] text-[13px] font-medium text-[var(--text-primary)]">
                      2
                    </span>
                    <span className="pt-0.5">
                      {withBold(t("web_login_step_tap_path", undefined, "Tap {you} → {linked}"), {
                        you: t("profile_tab_title"),
                        linked: t("web_login_linked_devices", undefined, "Linked devices"),
                      })}
                    </span>
                  </li>
                  <li className="relative flex items-start gap-4">
                    <span className="flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full border border-[var(--text-primary)] text-[13px] font-medium text-[var(--text-primary)]">
                      3
                    </span>
                    <span className="pt-0.5">
                      {withBold(t("web_login_step_point", undefined, "Tap {link} and point your phone at this screen"), {
                        link: t("web_link_a_device", undefined, "Link a device"),
                      })}
                    </span>
                  </li>
              </ol>
            ) : (
              <p className="mt-3 text-[15px] leading-relaxed text-[var(--text-secondary)]">
                {t("auth_phone_subtitle")}
              </p>
            )}
          </div>

          {/* Right Panel: Live QR or Phone+OTP Form */}
          <div className={mode === "qr" ? "flex shrink-0 flex-col items-center md:w-[300px]" : "flex w-full flex-col"}>
            {errorMsg && (
              <div className="mb-4 w-full max-w-sm rounded-[16px] border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-4 py-2.5 text-[13px] text-[#FF3B30]">
                {errorMsg}
              </div>
            )}
            {infoMsg && (
              <div className="mb-4 w-full max-w-sm rounded-[16px] border border-[var(--pill-border)] bg-[var(--pill-bg)] px-4 py-2.5 text-[13px] text-[var(--pill-text)]">
                {infoMsg}
              </div>
            )}

            {mode === "qr" ? (
              <div key="qr-panel" className="flex w-full max-w-xs flex-col items-center text-center">
                  <div className="relative rounded-[4px] bg-white p-1.5">
                    {qrStatus === "loading" ? (
                      <div className="flex h-56 w-56 items-center justify-center">
                        <Loader2 className="h-8 w-8 animate-spin text-[var(--primary)]" />
                      </div>
                    ) : (
                      <div className="relative">
                        <QRCodeSVG
                          value={qrValue || "indoochat://loading"}
                          size={224}
                          level="M"
                          bgColor="#ffffff"
                          fgColor="#17243B"
                        />
                        {qrStatus === "expired" && (
                          <div className="absolute -inset-px flex flex-col items-center justify-center bg-white/85">
                            <button
                              type="button"
                              onClick={loadQrCode}
                              className="indoo-pressable flex h-[104px] w-[104px] flex-col items-center justify-center gap-1.5 rounded-full bg-[#073B4C] px-3 text-center text-[11px] font-medium leading-tight text-white shadow-md"
                            >
                              <RefreshCw className="h-6 w-6" />
                              {t("web_qr_reload", undefined, "Click to reload QR code")}
                            </button>
                          </div>
                        )}
                        {linkWelcome && (
                          <div className="absolute -inset-px flex flex-col items-center justify-center bg-[#0E161A]/90 text-white backdrop-blur-sm">
                            <CheckCircle2 className="h-10 w-10 text-[var(--online)]" />
                            <p className="mt-3 text-sm font-semibold">{t("web_link_welcome", undefined, "Welcome to IndooChat")}</p>
                            <p className="mt-1 text-xs opacity-80">{t("web_link_e2ee", undefined, "End-to-end encrypted")}</p>
                          </div>
                        )}
                        {qrStatus === "scanned" && !linkWelcome && (
                          <div className="absolute -inset-px flex flex-col items-center justify-center bg-[#0E161A]/85 text-[var(--online)] backdrop-blur-sm">
                            <CheckCircle2 className="h-10 w-10 animate-bounce" />
                            <p className="mt-2 text-xs font-medium">{t("web_qr_scanned", undefined, "Scanned! Confirming...")}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex items-center gap-3 text-[12px] text-[var(--text-secondary)]">
                    <span>
                      {qrStatus === "expired"
                        ? t("web_qr_expired", undefined, "QR code expired")
                        : t("web_qr_auto_refresh", { seconds: qrSecondsLeft }, "Auto-refreshes in {seconds}s")}
                    </span>
                    <button
                      type="button"
                      onClick={loadQrCode}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--primary)] hover:opacity-80"
                    >
                      <RefreshCw className="h-3 w-3" />
                      {t("web_refresh", undefined, "Refresh")}
                    </button>
                  </div>

              </div>
            ) : (
              <div key={`phone-panel-${step}`} className="w-full">
                  {step === "phone" && (
                    <form onSubmit={phoneForm.handleSubmit(onSendOtp)} className="space-y-4">
                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("auth_phone_select_country")}
                        </label>
                        <div className="relative">
                        <select
                          {...phoneForm.register("countryCode")}
                          className="w-full cursor-pointer appearance-none rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] py-3 pl-4 pr-11 text-[15px] text-[var(--text-primary)] outline-none transition focus:border-2 focus:border-[var(--primary)]"
                        >
                          {COUNTRIES.map((c) => (
                            <option key={c.iso} value={c.iso}>
                              {flagOf(c.iso)} {c.name} (+{c.dial})
                            </option>
                          ))}
                        </select>
                          <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("auth_phone_hint")}
                        </label>
                        <div className="flex items-center overflow-hidden rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] focus-within:border-2 focus-within:border-[var(--primary)]">
                          <span className="border-r border-[var(--appbar-border)] px-4 py-3 text-[15px] font-medium text-[var(--text-secondary)]">
                            {dialOf(phoneForm.watch("countryCode"))}
                          </span>
                          <input
                            type="tel"
                            placeholder="9876543210"
                            {...phoneForm.register("phoneNumber")}
                            className="w-full bg-transparent px-4 py-3 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--input-placeholder)] outline-none"
                          />
                        </div>
                        {phoneForm.formState.errors.phoneNumber && (
                          <p className="mt-1 text-[12px] text-[#FF3B30]">
                            {(() => {
                              const k = phoneForm.formState.errors.phoneNumber.message ?? "";
                              return t(k, undefined, VALIDATION_FALLBACKS[k]);
                            })()}
                          </p>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="indoo-pressable flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[24px] bg-[var(--primary)] px-6 text-[15px] font-semibold text-[var(--on-primary)] shadow-sm hover:opacity-95 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />}
                        {t("auth_phone_next")}
                      </button>
                    </form>
                  )}

                  {step === "otp" && (
                    <form onSubmit={otpForm.handleSubmit(onVerifyOtp)} className="space-y-4">
                      <button
                        type="button"
                        onClick={() => {
                          setStep("phone");
                          setErrorMsg(null);
                        }}
                        className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        {t("web_change_phone", { phone: fullPhone }, "Change {phone}")}
                      </button>

                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("web_otp_label", undefined, "Verification Code (4-digit SMS OTP)")}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          placeholder="••••"
                          {...otpForm.register("otp")}
                          className="w-full rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-3.5 text-center text-xl font-semibold tracking-[0.5em] text-[var(--text-primary)] placeholder:tracking-normal placeholder:text-[var(--input-placeholder)] outline-none focus:border-2 focus:border-[var(--primary)]"
                        />
                        {otpForm.formState.errors.otp && (
                          <p className="mt-1 text-[12px] text-[#FF3B30]">
                            {(() => {
                            const k = otpForm.formState.errors.otp.message ?? "";
                            return t(k, undefined, VALIDATION_FALLBACKS[k]);
                          })()}
                          </p>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="indoo-pressable flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[24px] bg-[var(--primary)] px-6 text-[15px] font-semibold text-[var(--on-primary)] shadow-sm hover:opacity-95 disabled:opacity-50"
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t("auth_otp_verify")}
                      </button>

                      <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)]">
                        <span>{t("web_didnt_receive_code", undefined, "Didn't receive code?")}</span>
                        <button
                          type="button"
                          disabled={cooldown > 0 || busy}
                          onClick={onResendOtp}
                          className="font-semibold text-[var(--primary)] hover:opacity-80 disabled:text-[var(--text-tertiary)]"
                        >
                          {cooldown > 0 ? t("web_otp_resend_in", { time: `${Math.floor(cooldown / 60)}:${String(cooldown % 60).padStart(2, "0")}` }, "Resend code in {time}") : t("auth_otp_resend")}
                        </button>
                      </div>
                    </form>
                  )}

                  {step === "profile" && (
                    <form onSubmit={profileForm.handleSubmit(onProfileSubmit)} className="space-y-4">
                      <div>
                        <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">{t("profile_setup_title")}</h2>
                        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                          {t("web_profile_setup_subtitle", undefined, "Choose your display name and preferred language for live translation.")}
                        </p>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("web_display_name", undefined, "Display Name")}
                        </label>
                        <input
                          type="text"
                          placeholder={t("profile_setup_name_hint")}
                          {...profileForm.register("displayName")}
                          className="w-full rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-3 text-[15px] text-[var(--text-primary)] outline-none focus:border-2 focus:border-[var(--primary)]"
                        />
                        {profileForm.formState.errors.displayName && (
                          <p className="mt-1 text-[12px] text-[#FF3B30]">
                            {t(profileForm.formState.errors.displayName.message ?? "")}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("web_preferred_language", undefined, "Preferred Language")}
                        </label>
                        {(() => {
                          const code = profileForm.watch("preferredLang") || "en";
                          return (
                            <>
                              <button
                                type="button"
                                onClick={() => setProfileLangOpen(true)}
                                className="flex w-full items-center justify-between rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-3 text-left text-[15px] text-[var(--text-primary)] outline-none transition hover:bg-[var(--chatlist-active)] focus:border-2 focus:border-[var(--primary)]"
                              >
                                <span className="truncate font-medium">
                                  {resolveTargetLanguageLabel(code, targetLanguages)}
                                </span>
                                <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" />
                              </button>
                              <TargetLanguageSheet
                                open={profileLangOpen}
                                onClose={() => setProfileLangOpen(false)}
                                current={code}
                                onSelected={(next) => profileForm.setValue("preferredLang", next, { shouldDirty: true, shouldValidate: true })}
                              />
                            </>
                          );
                        })()}
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="indoo-pressable flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[24px] bg-[var(--primary)] px-6 text-[15px] font-semibold text-[var(--on-primary)] hover:opacity-95 disabled:opacity-50"
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t("web_start_messaging", undefined, "Start Messaging")}
                      </button>
                    </form>
                  )}
              </div>
            )}
          </div>
        </div>

        <div className="mt-10 flex flex-col-reverse items-start gap-5 md:flex-row md:items-center md:justify-between">
          {mode === "qr" ? (
            <label className="flex cursor-pointer items-center gap-3 text-[15px] font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={keepSignedIn}
                onChange={(e) => setKeepSignedIn(e.target.checked)}
                className="h-[18px] w-[18px] rounded accent-[var(--primary)]"
              />
              {t("web_keep_signed_in", undefined, "Stay logged in on this browser")}
            </label>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center gap-4">
            {process.env.NODE_ENV !== "production" && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDevMahiLogin()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-4 py-1.5 text-[14px] font-semibold text-[var(--primary)] transition hover:bg-[var(--chatlist-active)] disabled:opacity-50"
                >
                  Dev Mahi
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDevDummyLogin()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-4 py-1.5 text-[14px] font-semibold text-[var(--primary)] transition hover:bg-[var(--chatlist-active)] disabled:opacity-50"
                >
                  Dev Dummy
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setInfoMsg(null);
                setMode(mode === "qr" ? "phone" : "qr");
                setStep("phone");
              }}
              className="inline-flex items-center gap-1 border-b-2 border-[var(--primary)] pb-0.5 text-[15px] font-semibold text-[var(--primary)] transition hover:opacity-80"
            >
              {mode === "qr"
                ? t("web_link_with_phone", undefined, "Log in with phone number")
                : t("web_link_with_qr", undefined, "Log in with QR code")}
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </motion.main>

      <footer className="relative z-10 mt-10 flex flex-col items-center gap-4 text-center">
        <p className="flex items-center gap-2 text-[15px] text-[var(--text-secondary)]">
          <Lock className="h-4 w-4" />
          {t("web_login_e2ee_note", undefined, "Your personal messages are end-to-end encrypted")}
        </p>
        <a
          href="https://www.indoochat.com/terms"
          target="_blank"
          rel="noreferrer"
          className="text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {t("web_terms_privacy", undefined, "Terms & Privacy Policy")}
        </a>
      </footer>
    </div>
  );
}

