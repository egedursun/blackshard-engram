import { useCallback, useEffect, useRef, useState } from "react";

import { t } from "@/i18n";
import { api, fileUrl, toBackendError, type ChatMessage } from "@/lib/api";
import type { AvatarDriver, ExpressionTrack } from "@/components/face-avatar";
import { setOrbSource } from "@/brain/live";

export type SpeechPhase = "voice" | "face" | "play";
type Speech = { messageId: string; phase: SpeechPhase } | null;
type Prep = { start: number; chars: number; done: number; total: number; withFace: boolean; faceStart: number; audioMs: number; face: number };

const RATE_KEY = "bs.speech.rates";
const DEFAULT_RATES = { voiceMsPerChar: 70, faceMsPerAudioMs: 0.35 };

function loadRates(): typeof DEFAULT_RATES {
  try {
    const raw = localStorage.getItem(RATE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<typeof DEFAULT_RATES>) : {};
    return {
      voiceMsPerChar: Number(parsed.voiceMsPerChar) > 0 ? Number(parsed.voiceMsPerChar) : DEFAULT_RATES.voiceMsPerChar,
      faceMsPerAudioMs: Number(parsed.faceMsPerAudioMs) > 0 ? Number(parsed.faceMsPerAudioMs) : DEFAULT_RATES.faceMsPerAudioMs,
    };
  } catch {
    return DEFAULT_RATES;
  }
}

function learnRate(key: keyof typeof DEFAULT_RATES, observed: number) {
  if (!Number.isFinite(observed) || observed <= 0) return;
  const rates = loadRates();
  rates[key] = rates[key] * 0.4 + observed * 0.6;
  try {
    localStorage.setItem(RATE_KEY, JSON.stringify(rates));
  } catch {
    return;
  }
}

function eased(x: number) {
  if (x <= 0) return 0;
  if (x < 0.85) return x;
  return Math.min(0.98, 0.85 + 0.13 * (1 - Math.exp(-(x - 0.85) * 3)));
}

function spokenChars(message: ChatMessage): number {
  const total = (message.content.blocks ?? []).reduce((sum, b) => sum + (b.type === "text" ? b.text.length : 0), 0);
  return Math.max(1, Math.min(20000, total));
}

export function useSpeech({ faceReady, onAudio }: { faceReady: boolean; onAudio: (messageId: string, path: string) => void }) {
  const [speech, setSpeech] = useState<Speech>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const request = useRef(0);
  const prep = useRef<Prep | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const driver = useRef<AvatarDriver>({ track: null, audio: null });
  const speechRef = useRef<Speech>(speech);
  speechRef.current = speech;
  const latest = useRef({ faceReady, onAudio });
  latest.current = { faceReady, onAudio };

  useEffect(() => {
    setOrbSource("speech", speech === null ? 0 : speech.phase === "play" ? 2 : 1);
  }, [speech]);

  useEffect(() => {
    const audio = new Audio();
    audioRef.current = audio;
    driver.current.audio = audio;
    const ended = () => setSpeech((s) => (s?.phase === "play" ? null : s));
    audio.addEventListener("ended", ended);
    audio.addEventListener("pause", ended);
    return () => {
      request.current += 1;
      audio.pause();
      audio.removeAttribute("src");
      audio.removeEventListener("ended", ended);
      audio.removeEventListener("pause", ended);
      driver.current.audio = null;
      driver.current.track = null;
      audioRef.current = null;
      setOrbSource("speech", 0);
    };
  }, []);

  const stop = useCallback(() => {
    request.current += 1;
    prep.current = null;
    audioRef.current?.pause();
    driver.current.track = null;
    setSpeech(null);
  }, []);

  const speak = useCallback(
    async (message: ChatMessage) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (speechRef.current?.messageId === message.id) {
        stop();
        return;
      }
      const id = ++request.current;
      const current = () => request.current === id;
      const withFace = latest.current.faceReady;
      audio.pause();
      setError(null);
      prep.current = { start: performance.now(), chars: spokenChars(message), done: 0, total: 1, withFace, faceStart: 0, audioMs: 0, face: 0 };
      setSpeech({ messageId: message.id, phase: "voice" });
      try {
        const { path, durationMs } = await api.chatSpeak(message.id);
        if (!current()) return;
        const p = prep.current;
        if (p) {
          const voiceElapsed = performance.now() - p.start;
          if (voiceElapsed > 1500) learnRate("voiceMsPerChar", voiceElapsed / p.chars);
        }
        driver.current.track = null;
        if (withFace) {
          if (p) {
            p.done = p.total;
            p.faceStart = performance.now();
            p.audioMs = Math.max(1, durationMs);
          }
          setSpeech({ messageId: message.id, phase: "face" });
          try {
            const trackPath = await api.chatFaceTrack(message.id);
            if (!current()) return;
            const response = await fetch(fileUrl(trackPath));
            if (!response.ok) throw new Error(t.chat.page.faceTrackFailed);
            const track = (await response.json()) as ExpressionTrack;
            if (!current()) return;
            driver.current.track = track;
            if (p) {
              const faceElapsed = performance.now() - p.faceStart;
              if (faceElapsed > 1500) learnRate("faceMsPerAudioMs", faceElapsed / p.audioMs);
            }
          } catch (err) {
            if (!current()) return;
            driver.current.track = null;
            setError(t.chat.page.faceFallback(toBackendError(err).message));
          }
        }
        if (!current()) return;
        audio.src = fileUrl(path);
        await audio.play();
        if (!current()) {
          audio.pause();
          return;
        }
        prep.current = null;
        setSpeech({ messageId: message.id, phase: "play" });
        latest.current.onAudio(message.id, path);
      } catch (err) {
        if (!current()) return;
        prep.current = null;
        setSpeech(null);
        setError(toBackendError(err).message);
      }
    },
    [stop],
  );

  const preparing = speech !== null && speech.phase !== "play";
  useEffect(() => {
    if (!preparing) {
      setProgress(null);
      return;
    }
    const rates = loadRates();
    const tick = () => {
      const p = prep.current;
      if (!p) return;
      const now = performance.now();
      const voiceShare = p.withFace ? 0.7 : 1;
      const voice = p.faceStart > 0 ? 1 : Math.max(p.done / Math.max(1, p.total), eased((now - p.start) / (p.chars * rates.voiceMsPerChar)));
      const face = p.faceStart > 0 ? Math.max(p.face, eased((now - p.faceStart) / (p.audioMs * rates.faceMsPerAudioMs))) : 0;
      const overall = Math.min(99, Math.floor((voice * voiceShare + face * (1 - voiceShare)) * 100));
      setProgress((cur) => Math.max(cur ?? 0, overall));
    };
    setProgress(0);
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [preparing, speech?.messageId]);

  useEffect(() => {
    const offs: (() => void)[] = [];
    let cancelled = false;
    const keep = (fn: () => void) => (cancelled ? fn() : offs.push(fn));
    void api
      .onVoiceSynthesisProgress((p) => {
        const current = prep.current;
        if (current && current.faceStart === 0) {
          current.total = Math.max(1, p.total);
          current.done = Math.max(current.done, p.index + 1);
        }
      })
      .then(keep)
      .catch(() => undefined);
    void api
      .onFaceProgress((p) => {
        const current = prep.current;
        if (p.job === "expressions" && current && current.faceStart > 0) current.face = Math.max(current.face, Math.min(1, p.progress));
      })
      .then(keep)
      .catch(() => undefined);
    return () => {
      cancelled = true;
      offs.forEach((f) => f());
    };
  }, []);

  const clearError = useCallback(() => setError(null), []);
  return { speech, progress, error, clearError, speak, stop, driver };
}
