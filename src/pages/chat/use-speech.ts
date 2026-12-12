import { useCallback, useEffect, useRef, useState } from "react";

import { t } from "@/i18n";
import { api, fileUrl, toBackendError, type ChatMessage, type TalkPart } from "@/lib/api";
import { setOrbSource } from "@/brain/live";

export type SpeechPhase = "voice" | "face" | "play";
type Speech = { messageId: string; phase: SpeechPhase } | null;
type Prep = { start: number; chars: number; done: number; total: number; rate: keyof typeof DEFAULT_RATES };
type Talk = { id: number; message: ChatMessage; messageId: string; parts: Map<number, TalkPart>; next: number; total: number | null; playing: boolean; started: boolean };

const RATE_KEY = "bs.speech.rates";
const DEFAULT_RATES = { voiceMsPerChar: 70, talkMsPerChar: 180 };
const PART_CHARS = 240;

function loadRates(): typeof DEFAULT_RATES {
  try {
    const raw = localStorage.getItem(RATE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<typeof DEFAULT_RATES>) : {};
    return {
      voiceMsPerChar: Number(parsed.voiceMsPerChar) > 0 ? Number(parsed.voiceMsPerChar) : DEFAULT_RATES.voiceMsPerChar,
      talkMsPerChar: Number(parsed.talkMsPerChar) > 0 ? Number(parsed.talkMsPerChar) : DEFAULT_RATES.talkMsPerChar,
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

export function useSpeech({ talkReady, onAudio }: { talkReady: boolean; onAudio: (messageId: string, path: string) => void }) {
  const [speech, setSpeech] = useState<Speech>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [talking, setTalking] = useState(false);
  const request = useRef(0);
  const prep = useRef<Prep | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const talk = useRef<Talk | null>(null);
  const fallback = useRef<(q: Talk, detail: string) => void>(() => undefined);
  const speechRef = useRef<Speech>(speech);
  speechRef.current = speech;
  const latest = useRef({ talkReady, onAudio });
  latest.current = { talkReady, onAudio };

  useEffect(() => {
    setOrbSource("speech", speech === null ? 0 : speech.phase === "play" ? 2 : 1);
  }, [speech]);

  useEffect(() => {
    const audio = new Audio();
    audioRef.current = audio;
    const ended = () => setSpeech((s) => (s?.phase === "play" && talk.current === null ? null : s));
    audio.addEventListener("ended", ended);
    audio.addEventListener("pause", ended);
    return () => {
      request.current += 1;
      audio.pause();
      audio.removeAttribute("src");
      audio.removeEventListener("ended", ended);
      audio.removeEventListener("pause", ended);
      audioRef.current = null;
      if (talk.current) void api.cancelChatTalk().catch(() => undefined);
      talk.current = null;
      setOrbSource("speech", 0);
    };
  }, []);

  const playNext = useCallback(() => {
    const q = talk.current;
    const video = videoRef.current;
    if (!q || q.playing || q.id !== request.current) return;
    const part = q.parts.get(q.next);
    if (!part) {
      if (q.total !== null && q.next > q.total) {
        talk.current = null;
        prep.current = null;
        setTalking(false);
        setSpeech(null);
      } else if (q.started) {
        setSpeech({ messageId: q.messageId, phase: "face" });
      }
      return;
    }
    if (!video) return;
    q.playing = true;
    if (!q.started) {
      q.started = true;
      const p = prep.current;
      if (p) learnRate("talkMsPerChar", (performance.now() - p.start) / p.chars);
      prep.current = null;
    }
    video.src = fileUrl(part.path);
    setTalking(true);
    setSpeech({ messageId: q.messageId, phase: "play" });
    void video.play().catch((err: unknown) => {
      if (talk.current !== q) return;
      fallback.current(q, err instanceof Error ? err.message : String(err));
    });
  }, []);

  const attachVideo = useCallback(
    (video: HTMLVideoElement | null) => {
      if (videoRef.current === video) return;
      videoRef.current = video;
      if (!video) return;
      video.addEventListener("error", () => {
        const q = talk.current;
        if (q && videoRef.current === video) fallback.current(q, video.error?.message || t.chat.page.videoUnsupported);
      });
      video.addEventListener("ended", () => {
        const q = talk.current;
        if (!q || videoRef.current !== video) return;
        q.playing = false;
        q.next += 1;
        playNext();
      });
    },
    [playNext],
  );

  const stop = useCallback(() => {
    request.current += 1;
    prep.current = null;
    audioRef.current?.pause();
    videoRef.current?.pause();
    if (talk.current) void api.cancelChatTalk().catch(() => undefined);
    talk.current = null;
    setTalking(false);
    setSpeech(null);
  }, []);

  const speakAudio = useCallback(async (message: ChatMessage, id: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const current = () => request.current === id;
    prep.current = { start: performance.now(), chars: spokenChars(message), done: 0, total: 1, rate: "voiceMsPerChar" };
    setSpeech({ messageId: message.id, phase: "voice" });
    try {
      const { path } = await api.chatSpeak(message.id);
      if (!current()) return;
      const p = prep.current;
      if (p) {
        const elapsed = performance.now() - p.start;
        if (elapsed > 1500) learnRate("voiceMsPerChar", elapsed / p.chars);
      }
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
  }, []);

  fallback.current = (q, detail) => {
    talk.current = null;
    setTalking(false);
    videoRef.current?.pause();
    setError(t.chat.page.faceFallback(detail));
    void api.cancelChatTalk().catch(() => undefined);
    void speakAudio(q.message, q.id);
  };

  const speakFace = useCallback(
    async (message: ChatMessage, id: number) => {
      const q: Talk = { id, message, messageId: message.id, parts: new Map(), next: 1, total: null, playing: false, started: false };
      talk.current = q;
      prep.current = { start: performance.now(), chars: Math.min(PART_CHARS, spokenChars(message)), done: 0, total: 1, rate: "talkMsPerChar" };
      setSpeech({ messageId: message.id, phase: "face" });
      try {
        const result = await api.chatTalk(message.id);
        if (talk.current !== q) return;
        if (result.parts.length === 0) {
          talk.current = null;
          setTalking(false);
          await speakAudio(message, id);
          return;
        }
        for (const part of result.parts) q.parts.set(part.index, part);
        q.total = result.parts.length;
        if (result.audioPath) latest.current.onAudio(message.id, result.audioPath);
        playNext();
      } catch (err) {
        if (talk.current !== q) return;
        if (q.started) {
          q.total = Math.max(q.next - 1, ...q.parts.keys());
          playNext();
          return;
        }
        fallback.current(q, toBackendError(err).message);
      }
    },
    [playNext, speakAudio],
  );

  const speak = useCallback(
    async (message: ChatMessage) => {
      if (speechRef.current?.messageId === message.id) {
        stop();
        return;
      }
      if (speechRef.current) stop();
      const id = ++request.current;
      audioRef.current?.pause();
      setError(null);
      if (latest.current.talkReady && videoRef.current) await speakFace(message, id);
      else await speakAudio(message, id);
    },
    [stop, speakAudio, speakFace],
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
      const share = Math.max(p.done / Math.max(1, p.total), eased((now - p.start) / (p.chars * rates[p.rate])));
      setProgress((cur) => Math.max(cur ?? 0, Math.min(99, Math.floor(share * 100))));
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
        if (current && current.rate === "voiceMsPerChar") {
          current.total = Math.max(1, p.total);
          current.done = Math.max(current.done, p.index + 1);
        }
      })
      .then(keep)
      .catch(() => undefined);
    void api
      .onChatTalkPart((part) => {
        const q = talk.current;
        if (!q || q.messageId !== part.messageId || q.parts.has(part.index)) return;
        q.parts.set(part.index, part);
        playNext();
      })
      .then(keep)
      .catch(() => undefined);
    return () => {
      cancelled = true;
      offs.forEach((f) => f());
    };
  }, [playNext]);

  const clearError = useCallback(() => setError(null), []);
  return { speech, progress, error, clearError, speak, stop, attachVideo, talking };
}
