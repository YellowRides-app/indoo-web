"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** voice_note_session.dart VoiceNotePhase */
export type VoicePhase = "idle" | "starting" | "recording" | "paused" | "stopping" | "ready";

export interface VoiceDraft {
  blob: Blob;
  url: string;
  mimeType: string;
  durationMs: number;
  waveform: number[];
}

const MIN_MS = 700;
const MAX_LEVELS = 36;

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return undefined;
  for (const t of ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return undefined;
}

/**
 * Web port of the phone's VoiceNoteSession: start (hold or hands-free), lock,
 * pause/resume, finish (send or cancel), review draft. A release while the
 * microphone is still starting is remembered and applied once it starts, so a
 * gesture can never leave the microphone running.
 */
export function useVoiceRecorder(onError: (message: string) => void) {
  const [phase, setPhaseState] = useState<VoicePhase>("idle");
  const [locked, setLockedState] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [draft, setDraft] = useState<VoiceDraft | null>(null);

  const phaseRef = useRef<VoicePhase>("idle");
  const lockedRef = useRef(false);
  const pendingCancelRef = useRef<boolean | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const levelsRef = useRef<number[]>([]);
  const clockRef = useRef({ acc: 0, since: 0 as number | null });
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const meterRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const draftRef = useRef<VoiceDraft | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const setPhase = (p: VoicePhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const setLocked = (v: boolean) => {
    lockedRef.current = v;
    setLockedState(v);
  };
  const elapsed = () => {
    const c = clockRef.current;
    return c.acc + (c.since != null ? performance.now() - c.since : 0);
  };

  const releaseDevices = useCallback(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (meterRef.current) clearInterval(meterRef.current);
    tickRef.current = null;
    meterRef.current = null;
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    void ctxRef.current?.close().catch(() => undefined);
    ctxRef.current = null;
  }, []);

  const setDraftBoth = (d: VoiceDraft | null) => {
    if (draftRef.current && draftRef.current !== d) URL.revokeObjectURL(draftRef.current.url);
    draftRef.current = d;
    setDraft(d);
  };

  const finish = useCallback(
    async (cancel = false): Promise<VoiceDraft | null> => {
      if (phaseRef.current === "starting") {
        pendingCancelRef.current = cancel;
        return null;
      }
      if (phaseRef.current !== "recording" && phaseRef.current !== "paused") return null;
      const recorder = recorderRef.current;
      const c = clockRef.current;
      if (c.since != null) {
        c.acc += performance.now() - c.since;
        c.since = null;
      }
      const durationMs = c.acc;
      setElapsedMs(durationMs);
      setPhase("stopping");
      if (tickRef.current) clearInterval(tickRef.current);
      if (meterRef.current) clearInterval(meterRef.current);

      const blob = await new Promise<Blob | null>((resolve) => {
        if (!recorder || recorder.state === "inactive") return resolve(null);
        recorder.onstop = () => resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
        try {
          recorder.stop();
        } catch {
          resolve(null);
        }
      });
      releaseDevices();
      recorderRef.current = null;

      if (cancel) {
        setPhase("idle");
        setLocked(false);
        return null;
      }
      if (!blob || blob.size === 0) {
        setPhase("idle");
        onErrorRef.current("Recording could not be saved. Please try again.");
        return null;
      }
      if (durationMs < MIN_MS) {
        setPhase("idle");
        onErrorRef.current("Recording too short. Hold the mic a little longer.");
        return null;
      }
      const d: VoiceDraft = {
        blob,
        url: URL.createObjectURL(blob),
        mimeType: blob.type || "audio/webm",
        durationMs,
        waveform: [...levelsRef.current],
      };
      setDraftBoth(d);
      setPhase("ready");
      return d;
    },
    [releaseDevices]
  );

  const start = useCallback(
    async (handsFree = false): Promise<VoiceDraft | null> => {
      if (phaseRef.current !== "idle") return null;
      setPhase("starting");
      setLocked(handsFree);
      pendingCancelRef.current = null;
      clockRef.current = { acc: 0, since: null };
      levelsRef.current = [];
      setWaveform([]);
      setElapsedMs(0);
      try {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
          throw new Error("unsupported");
        }
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch {
          throw new Error("Microphone permission is required. Enable it in Settings.");
        }
        streamRef.current = stream;
        const mimeType = pickMimeType();
        const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        recorderRef.current = recorder;
        chunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };

        try {
          const ctx = new AudioContext();
          ctxRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          ctx.createMediaStreamSource(stream).connect(analyser);
          const buf = new Float32Array(analyser.fftSize);
          meterRef.current = setInterval(() => {
            if (phaseRef.current !== "recording") return;
            analyser.getFloatTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
            const rms = Math.sqrt(sum / buf.length);
            const db = rms > 0 ? 20 * Math.log10(rms) : -160;
            // voice_note_session.dart: ((dBFS + 55) / 55).clamp(0.05, 1)
            const level = Math.min(1, Math.max(0.05, (db + 55) / 55));
            const next = [...levelsRef.current, level];
            if (next.length > MAX_LEVELS) next.shift();
            levelsRef.current = next;
            setWaveform(next);
          }, 100);
        } catch {
          // Metering is optional.
        }

        recorder.start(250);
        clockRef.current = { acc: 0, since: performance.now() };
        setPhase("recording");
        tickRef.current = setInterval(() => setElapsedMs(elapsed()), 200);
        const pending = pendingCancelRef.current;
        if (pending != null) return await finish(pending);
        return null;
      } catch (e) {
        releaseDevices();
        recorderRef.current = null;
        setPhase("idle");
        setLocked(false);
        onErrorRef.current(
          e instanceof Error && e.message !== "unsupported"
            ? e.message
            : "Could not start recording. Please try again."
        );
        return null;
      }
    },
    [finish, releaseDevices]
  );

  const lock = useCallback(() => {
    if (phaseRef.current === "recording" || phaseRef.current === "paused") setLocked(true);
  }, []);

  const togglePause = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    try {
      const c = clockRef.current;
      if (phaseRef.current === "recording") {
        recorder.pause();
        if (c.since != null) {
          c.acc += performance.now() - c.since;
          c.since = null;
        }
        setElapsedMs(c.acc);
        setPhase("paused");
      } else if (phaseRef.current === "paused") {
        recorder.resume();
        c.since = performance.now();
        setPhase("recording");
      }
    } catch {
      onErrorRef.current("Could not pause or resume. Stop to review your recording.");
    }
  }, []);

  const discard = useCallback(async () => {
    if (phaseRef.current === "recording" || phaseRef.current === "paused" || phaseRef.current === "starting") {
      await finish(true);
      return;
    }
    setDraftBoth(null);
    setPhase("idle");
    setLocked(false);
  }, [finish]);

  /** Sending owns the draft until the upload completes. */
  const sent = useCallback(() => {
    setDraftBoth(null);
    setPhase("idle");
    setLocked(false);
  }, []);

  useEffect(
    () => () => {
      const r = recorderRef.current;
      if (r && r.state !== "inactive") {
        r.onstop = null;
        try {
          r.stop();
        } catch {
          // already stopped
        }
      }
      releaseDevices();
      if (draftRef.current) URL.revokeObjectURL(draftRef.current.url);
    },
    [releaseDevices]
  );

  const capturing = phase === "recording" || phase === "paused";
  return {
    phase,
    phaseRef,
    locked,
    lockedRef,
    capturing,
    isRecording: capturing || phase === "starting" || phase === "stopping",
    elapsedMs,
    waveform,
    draft,
    start,
    lock,
    togglePause,
    finish,
    discard,
    sent,
  };
}
