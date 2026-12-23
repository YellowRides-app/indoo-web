"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { authService } from "@/services/authService";
import { useAuthStore } from "@/store/useAuthStore";
import { ApiError } from "@/services/apiClient";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { useT } from "@/lib/i18n";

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

const COUNTRY_CODES = [
  { code: "+91", label: "India (+91)", flag: "🇮🇳" },
  { code: "+1", label: "USA / Canada (+1)", flag: "🇺🇸" },
  { code: "+44", label: "UK (+44)", flag: "🇬🇧" },
  { code: "+971", label: "UAE (+971)", flag: "🇦🇪" },
  { code: "+65", label: "Singapore (+65)", flag: "🇸🇬" },
  { code: "+61", label: "Australia (+61)", flag: "🇦🇺" },
  { code: "+49", label: "Germany (+49)", flag: "🇩🇪" },
];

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

  const phoneForm = useForm<PhoneFormValues>({
    resolver: zodResolver(phoneSchema),
    defaultValues: { countryCode: "+91", phoneNumber: "" },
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
    if (isHydrated && accessToken && step !== "profile") {
      router.replace("/chat");
    }
  }, [isHydrated, accessToken, router, step]);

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
    if (mode !== "qr") return;
    loadQrCode();
  }, [mode, loadQrCode]);

  // QR Countdown & Auto-refresh
  useEffect(() => {
    if (mode !== "qr" || qrStatus === "loading") return;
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
  }, [mode, qrStatus]);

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
    const normalized = `${values.countryCode}${values.phoneNumber}`;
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
    const code = phoneForm.getValues("countryCode") || "+91";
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

  return (
    <div className="chat-canvas relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-8 text-[var(--text-primary)] transition-colors">
      {/* Top brand bar */}
      <header className="relative z-10 mb-6 flex w-full max-w-4xl items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="IndooChat Logo"
            className="h-10 w-auto object-contain"
          />
          <div>
            <span className="text-[18px] font-bold tracking-tight text-[var(--text-primary)]">IndooChat</span>
            <span className="ml-2 rounded-[10px] border border-[var(--badge-primary-border)] bg-[var(--badge-primary-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--badge-primary-text)]">
              {t("web_badge_web", undefined, "Web")}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 text-[12px] text-[var(--text-secondary)] sm:flex">
            <Lock className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span>{t("calls_incoming_e2e")}</span>
          </div>
          <ThemeToggle variant="pill" />
        </div>
      </header>

      {/* Main Split-Screen Card */}
      <motion.main
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative z-10 w-full max-w-4xl overflow-hidden rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] shadow-[var(--shadow-modal)]"
      >
        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Left Panel: Instructions & Branding */}
          <div className="flex flex-col justify-between border-b border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-8 md:col-span-6 md:border-b-0 md:border-r">
            <div>
              <div className="mb-6 flex items-center gap-3">
                <img
                  src="/logo.png"
                  alt="IndooChat"
                  className="h-9 w-auto object-contain"
                />
              </div>

              <h1 className="text-[24px] font-semibold tracking-tight text-[var(--text-primary)]">
                {mode === "qr"
                  ? t("web_login_qr_title", undefined, "Use IndooChat on your computer")
                  : t("web_login_phone_title", undefined, "Sign in with Phone Number")}
              </h1>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                {mode === "qr"
                  ? `${t("onboarding_welcome_tagline")} ${t("web_login_qr_subtitle", undefined, "Your chats, translation and calls, now on a bigger screen.")}`
                  : t("auth_phone_subtitle")}
              </p>

              {mode === "qr" ? (
                <ol className="mt-7 space-y-4 text-[14px] text-[var(--text-secondary)]">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--badge-primary-bg)] text-[12px] font-semibold text-[var(--badge-primary-text)]">
                      1
                    </span>
                    <span>
                      {withBold(t("web_login_step_open", undefined, "Open {app} on your phone"), { app: "IndooChat" })}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--badge-primary-bg)] text-[12px] font-semibold text-[var(--badge-primary-text)]">
                      2
                    </span>
                    <span>
                      {withBold(t("web_login_step_tap_path", undefined, "Tap {you} → {linked}"), {
                        you: t("profile_tab_title"),
                        linked: t("web_login_linked_devices", undefined, "Linked devices"),
                      })}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--badge-primary-bg)] text-[12px] font-semibold text-[var(--badge-primary-text)]">
                      3
                    </span>
                    <span>
                      {withBold(t("web_login_step_point", undefined, "Tap {link} and point your phone at this screen"), {
                        link: t("web_link_a_device", undefined, "Link a device"),
                      })}
                    </span>
                  </li>
                </ol>
              ) : (
                <div className="mt-7 space-y-3 rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] p-4 text-[13px] text-[var(--text-secondary)]">
                  <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--primary)]" />
                    <span>{t("web_login_secured_by", undefined, "Secured by IndooChat JWE + Signal PreKeys")}</span>
                  </div>
                  <p>
                    {t(
                      "web_login_offline_note",
                      undefined,
                      "Your messages, media, and calls are synchronized locally via IndexedDB for instant offline-first loading."
                    )}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-[var(--appbar-border)] pt-4">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setInfoMsg(null);
                  setMode(mode === "qr" ? "phone" : "qr");
                  setStep("phone");
                }}
                className="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--primary)] transition hover:opacity-80"
              >
                {mode === "qr" ? (
                  <>
                    <Phone className="h-4 w-4" />
                    {t("web_link_with_phone", undefined, "Link with phone number")}
                  </>
                ) : (
                  <>
                    <QrCode className="h-4 w-4" />
                    {t("web_link_with_qr", undefined, "Link with QR code")}
                  </>
                )}
              </button>

            </div>
          </div>

          {/* Right Panel: Live QR or Phone+OTP Form */}
          <div className="flex flex-col items-center justify-center p-8 md:col-span-6">
            {errorMsg && (
              <div className="mb-4 w-full max-w-sm rounded-[16px] border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-4 py-2.5 text-[13px] text-[var(--error)]">
                {errorMsg}
              </div>
            )}
            {infoMsg && (
              <div className="mb-4 w-full max-w-sm rounded-[16px] border border-[var(--pill-border)] bg-[var(--pill-bg)] px-4 py-2.5 text-[13px] text-[var(--pill-text)]">
                {infoMsg}
              </div>
            )}

            <AnimatePresence mode="wait">
              {mode === "qr" ? (
                <motion.div
                  key="qr-panel"
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  className="flex w-full max-w-xs flex-col items-center text-center"
                >
                  <div className="relative rounded-[20px] border border-[var(--appbar-border)] bg-white p-4 shadow-[var(--shadow-card)]">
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
                          imageSettings={{
                            src: "/logo.png",
                            height: 36,
                            width: 68,
                            excavate: true,
                          }}
                        />
                        {qrStatus === "expired" && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-[#101923]/90 backdrop-blur-sm">
                            <button
                              type="button"
                              onClick={loadQrCode}
                              className="indoo-pressable flex flex-col items-center gap-2 rounded-[24px] bg-[var(--primary)] px-5 py-3 text-[13px] font-semibold text-[var(--on-primary)] shadow-lg"
                            >
                              <RefreshCw className="h-5 w-5" />
                              {t("web_qr_reload", undefined, "Click to reload QR code")}
                            </button>
                          </div>
                        )}
                        {linkWelcome && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-[#101923]/90 text-white backdrop-blur-sm">
                            <CheckCircle2 className="h-10 w-10 text-[var(--online)]" />
                            <p className="mt-3 text-sm font-semibold">{t("web_link_welcome", undefined, "Welcome to IndooChat")}</p>
                            <p className="mt-1 text-xs opacity-80">{t("web_link_e2ee", undefined, "End-to-end encrypted")}</p>
                          </div>
                        )}
                        {qrStatus === "scanned" && !linkWelcome && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-[#101923]/85 text-[var(--online)] backdrop-blur-sm">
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
                      className="inline-flex items-center gap-1 font-semibold text-[var(--primary)] hover:opacity-80 pointer-coarse:py-2"
                    >
                      <RefreshCw className="h-3 w-3" />
                      {t("web_refresh", undefined, "Refresh")}
                    </button>
                  </div>

                  <label className="mt-4 flex cursor-pointer items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--primary)]"
                    />
                    {t("web_keep_signed_in", undefined, "Keep me signed in")}
                  </label>
                </motion.div>
              ) : (
                <motion.div
                  key={`phone-panel-${step}`}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  className="w-full max-w-sm"
                >
                  {step === "phone" && (
                    <form onSubmit={phoneForm.handleSubmit(onSendOtp)} className="space-y-4">
                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("auth_phone_select_country")}
                        </label>
                        <select
                          aria-label={t("auth_phone_select_country")}
                          {...phoneForm.register("countryCode")}
                          className="w-full rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-3 text-[15px] text-[var(--text-primary)] outline-none transition focus:border-2 focus:border-[var(--primary)]"
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.flag} {c.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("auth_phone_hint")}
                        </label>
                        <div className="flex items-center overflow-hidden rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] focus-within:border-2 focus-within:border-[var(--primary)]">
                          <span className="border-r border-[var(--appbar-border)] px-4 py-3 text-[15px] font-medium text-[var(--text-secondary)]">
                            {phoneForm.watch("countryCode")}
                          </span>
                          <input
                            type="tel"
                            placeholder="9876543210"
                            {...phoneForm.register("phoneNumber")}
                            className="w-full bg-transparent px-4 py-3 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--input-placeholder)] outline-none"
                          />
                        </div>
                        {phoneForm.formState.errors.phoneNumber && (
                          <p className="mt-1 text-[12px] text-[var(--error)]">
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
                        className="inline-flex items-center gap-1.5 pointer-coarse:py-2.5 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                          <p className="mt-1 text-[12px] text-[var(--error)]">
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
                          {cooldown > 0 ? t("auth_otp_resend_in", { seconds: cooldown }) : t("auth_otp_resend")}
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
                          <p className="mt-1 text-[12px] text-[var(--error)]">
                            {t(profileForm.formState.errors.displayName.message ?? "")}
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-[var(--text-secondary)]">
                          {t("web_preferred_language", undefined, "Preferred Language")}
                        </label>
                        <select
                          {...profileForm.register("preferredLang")}
                          className="w-full rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 py-3 text-[15px] text-[var(--text-primary)] outline-none focus:border-2 focus:border-[var(--primary)]"
                        >
                          <option value="en">English</option>
                          <option value="hi">Hindi (हिन्दी)</option>
                          <option value="es">Spanish (Español)</option>
                          <option value="ta">Tamil (தமிழ்)</option>
                          <option value="te">Telugu (తెలుగు)</option>
                          <option value="bn">Bengali (বাংলা)</option>
                          <option value="mr">Marathi (मराठी)</option>
                        </select>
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
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.main>

      <footer className="relative z-10 mt-6 text-center text-[12px] text-[var(--text-secondary)]">
        {t("web_login_footer", { url: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080" }, "IndooChat Web \u2022 Connected to {url}")}
      </footer>
    </div>
  );
}

