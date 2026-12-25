import { useCallback, useEffect, useRef, useState } from "react";

import { t } from "@/i18n";
import { api, fileUrl, toBackendError, type ChatMessage, type TalkPart, type TalkStage } from "@/lib/api";
import { setOrbSource } from "@/brain/live";
import { announcePlaying, onOtherPlaying } from "@/components/media-player";

export type SpeechPhase = "voice" | "face" | "play";
type Speech = { messageId: string; phase: SpeechPhase; part?: number } | null;
type Prep = { start: number; chars: number; done: number; total: number };
type Stage = { stage: TalkStage["stage"]; start: number; chars: number; audioMs: number | null; voiceStart: number | null };
type Talk = {
  id: number;
  message: ChatMessage;
  messageId: string;
  parts: Map<number, TalkPart>;
  stages: Map<number, Stage>;
  next: number;
  total: number | null;
  playing: boolean;
  started: boolean;
};
type Slot = 0 | 1;

const RATE_KEY = "bs.speech.rates";
const DEFAULT_RATES = { voiceMsPerChar: 70, faceMsPerAudioMs: 1.5, audioMsPerChar: 1000 / 14 };
const VIDEO_MOUNT_WAIT_MS = 2000;

type Rates = typeof DEFAULT_RATES;

function loadRates(): Rates {
  try {
    const raw = localStorage.getItem(RATE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Rates>) : {};
    const pick = (key: keyof Rates) => (Number(parsed[key]) > 0 ? Number(parsed[key]) : DEFAULT_RATES[key]);
    return { voiceMsPerChar: pick("voiceMsPerChar"), faceMsPerAudioMs: pick("faceMsPerAudioMs"), audioMsPerChar: pick("audioMsPerChar") };
  } catch {
    return DEFAULT_RATES;
  }
}

function learnRate(key: keyof Rates, observed: number) {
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

export function useSpeech({ resolveTalk, onAudio }: { resolveTalk: () => Promise<boolean>; onAudio: (messageId: string, path: string) => void }) {
  const [speech, setSpeech] = useState<Speech>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [talking, setTalking] = useState(false);
  const [slot, setSlot] = useState<Slot>(0);
  const request = useRef(0);
  const prep = useRef<Prep | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videos = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const loaded = useRef<[number | null, number | null]>([null, null]);
  const active = useRef<Slot>(0);
  const talk = useRef<Talk | null>(null);
  const fallback = useRef<(q: Talk, detail: string) => void>(() => undefined);
  const speechRef = useRef<Speech>(speech);
  speechRef.current = speech;
  const latest = useRef({ resolveTalk, onAudio });
  latest.current = { resolveTalk, onAudio };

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

  const load = useCallback((target: Slot, part: TalkPart) => {
    const video = videos.current[target];
    if (!video || loaded.current[target] === part.index) return;
    loaded.current[target] = part.index;
    video.src = fileUrl(part.path);
    video.load();
  }, []);

  const preload = useCallback(
    (q: Talk) => {
      const upcoming = q.parts.get(q.next + 1);
      if (q.playing && upcoming) load(active.current === 0 ? 1 : 0, upcoming);
    },
    [load],
  );

  const pauseAll = useCallback(() => {
    for (const video of videos.current) video?.pause();
  }, []);

  const waitFor = useCallback((q: Talk) => {
    setSpeech((s) => (s && s.messageId === q.messageId && s.phase === "face" && s.part === q.next ? s : { messageId: q.messageId, phase: "face", part: q.next }));
  }, []);

  const playNext = useCallback(() => {
    const q = talk.current;
    if (!q || q.playing || q.id !== request.current) return;
    const part = q.parts.get(q.next);
    if (!part) {
      if (q.total !== null && q.next > q.total) {
        talk.current = null;
        prep.current = null;
        setTalking(false);
        setSpeech(null);
      } else {
        waitFor(q);
      }
      return;
    }
    const target: Slot = loaded.current[0] === part.index ? 0 : loaded.current[1] === part.index ? 1 : q.started ? (active.current === 0 ? 1 : 0) : active.current;
    const video = videos.current[target];
    if (!video) return;
    load(target, part);
    q.playing = true;
    q.started = true;
    video.currentTime = 0;
    void video
      .play()
      .then(() => {
        if (talk.current !== q) return;
        announcePlaying(video);
        const other = videos.current[target === 0 ? 1 : 0];
        other?.pause();
        active.current = target;
        setSlot(target);
        setTalking(true);
        setSpeech({ messageId: q.messageId, phase: "play", part: part.index });
        preload(q);
      })
      .catch((err: unknown) => {
        if (talk.current !== q) return;
        fallback.current(q, err instanceof Error ? err.message : String(err));
      });
  }, [load, preload, waitFor]);

  const attach = useCallback(
    (target: Slot) => (video: HTMLVideoElement | null) => {
      if (videos.current[target] === video) return;
      videos.current[target] = video;
      loaded.current[target] = null;
      if (!video) return;
      video.addEventListener("error", () => {
        const q = talk.current;
        if (!q || videos.current[target] !== video) return;
        if (target === active.current || loaded.current[target] === q.next) fallback.current(q, video.error?.message || t.chat.page.videoUnsupported);
      });
      video.addEventListener("ended", () => {
        const q = talk.current;
        if (!q || videos.current[target] !== video || target !== active.current || !q.playing) return;
        q.playing = false;
        q.next += 1;
        window.setTimeout(playNext, 0);
      });
    },
    [playNext],
  );
  const attachFirst = useCallback((video: HTMLVideoElement | null) => attach(0)(video), [attach]);
  const attachSecond = useCallback((video: HTMLVideoElement | null) => attach(1)(video), [attach]);

  const stop = useCallback((): Promise<void> => {
    request.current += 1;
    prep.current = null;
    audioRef.current?.pause();
    pauseAll();
    loaded.current = [null, null];
    const cancelled = talk.current ? api.cancelChatTalk().catch(() => undefined) : Promise.resolve();
    talk.current = null;
    setTalking(false);
    setSpeech(null);
    return cancelled;
  }, [pauseAll]);

  const speakAudio = useCallback(async (message: ChatMessage, id: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const current = () => request.current === id;
    prep.current = { start: performance.now(), chars: spokenChars(message), done: 0, total: 1 };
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
      announcePlaying(audio);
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
    pauseAll();
    setError(t.chat.page.faceFallback(detail));
    void api.cancelChatTalk().catch(() => undefined);
    void speakAudio(q.message, q.id);
  };

  const speakFace = useCallback(
    async (message: ChatMessage, id: number) => {
      const q: Talk = {
        id,
        message,
        messageId: message.id,
        parts: new Map(),
        stages: new Map(),
        next: 1,
        total: null,
        playing: false,
        started: false,
      };
      talk.current = q;
      loaded.current = [null, null];
      prep.current = null;
      setSpeech({ messageId: message.id, phase: "face", part: 1 });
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
        if (q.playing) preload(q);
        else playNext();
      } catch (err) {
        if (talk.current !== q) return;
        if (q.started) {
          q.total = Math.max(q.next - 1, ...q.parts.keys());
          if (!q.playing) playNext();
          return;
        }
        fallback.current(q, toBackendError(err).message);
      }
    },
    [playNext, preload, speakAudio],
  );

  const speak = useCallback(
    async (message: ChatMessage) => {
      if (speechRef.current?.messageId === message.id) {
        void stop();
        return;
      }
      if (speechRef.current) await stop();
      const id = ++request.current;
      audioRef.current?.pause();
      setError(null);
      const face = await latest.current.resolveTalk();
      for (let waited = 0; face && !(videos.current[0] && videos.current[1]) && waited < VIDEO_MOUNT_WAIT_MS; waited += 50) {
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      if (request.current !== id) return;
      if (face && videos.current[0] && videos.current[1]) await speakFace(message, id);
      else await speakAudio(message, id);
    },
    [stop, speakAudio, speakFace],
  );

  useEffect(
    () =>
      onOtherPlaying(
        (el) => el === audioRef.current || videos.current.includes(el as HTMLVideoElement),
        () => {
          if (speechRef.current) void stop();
        },
      ),
    [stop],
  );

  const preparing = speech !== null && speech.phase !== "play";
  useEffect(() => {
    if (!preparing) {
      setProgress(null);
      return;
    }
    const tick = () => {
      const now = performance.now();
      const rates = loadRates();
      const q = talk.current;
      let share: number | null = null;
      if (q) {
        const st = q.stages.get(q.next);
        if (st) {
          const voice = st.chars * rates.voiceMsPerChar;
          const face = (st.audioMs ?? st.chars * rates.audioMsPerChar) * rates.faceMsPerAudioMs;
          const voiced = st.voiceStart !== null ? st.start - st.voiceStart : voice;
          const spent = st.stage === "voice" ? now - st.start : voiced + (now - st.start);
          const expected = st.stage === "voice" ? voice + face : voiced + face;
          share = eased(spent / Math.max(1, expected));
        }
      } else if (prep.current) {
        const p = prep.current;
        share = Math.max(p.done / Math.max(1, p.total), eased((now - p.start) / (p.chars * rates.voiceMsPerChar)));
      }
      if (share !== null) {
        const value = Math.min(99, Math.floor(share * 100));
        setProgress((cur) => Math.max(cur ?? 0, value));
      }
    };
    setProgress(0);
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [preparing, speech?.messageId, speech?.part]);

  useEffect(() => {
    const offs: (() => void)[] = [];
    let cancelled = false;
    const keep = (fn: () => void) => (cancelled ? fn() : offs.push(fn));
    void api
      .onVoiceSynthesisProgress((p) => {
        const current = prep.current;
        if (current) {
          current.total = Math.max(1, p.total);
          current.done = Math.max(current.done, p.index + 1);
        }
      })
      .then(keep)
      .catch(() => undefined);
    void api
      .onChatTalkStage((stage) => {
        const q = talk.current;
        if (!q || q.messageId !== stage.messageId) return;
        const now = performance.now();
        const previous = q.stages.get(stage.index);
        if (stage.stage === "face" && previous?.stage === "voice" && stage.chars > 0) learnRate("voiceMsPerChar", (now - previous.start) / stage.chars);
        if (stage.stage === "face" && stage.audioMs && stage.chars > 0) learnRate("audioMsPerChar", stage.audioMs / stage.chars);
        q.stages.set(stage.index, { stage: stage.stage, start: now, chars: stage.chars, audioMs: stage.audioMs, voiceStart: stage.stage === "face" ? (previous?.start ?? null) : null });
      })
      .then(keep)
      .catch(() => undefined);
    void api
      .onChatTalkPart((part) => {
        const q = talk.current;
        if (!q || q.messageId !== part.messageId || q.parts.has(part.index)) return;
        const st = q.stages.get(part.index);
        if (st?.stage === "face" && st.audioMs) learnRate("faceMsPerAudioMs", (performance.now() - st.start) / st.audioMs);
        q.parts.set(part.index, part);
        if (q.playing) preload(q);
        else playNext();
      })
      .then(keep)
      .catch(() => undefined);
    return () => {
      cancelled = true;
      offs.forEach((f) => f());
    };
  }, [playNext, preload]);

  const clearError = useCallback(() => setError(null), []);
  return { speech, progress, error, clearError, speak, stop, attachFirst, attachSecond, slot, talking };
}
