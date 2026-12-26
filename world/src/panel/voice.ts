import { useEffect, useSyncExternalStore } from "react";

import { worldAudio, type AudioEngine, type Source } from "../audio/engine";
import { VOICE } from "../audio/rules";
import { resumeOnDrop } from "../audio/resume";
import type { MessageView, Text } from "../protocol";
import { exclusive } from "../ui/chat/media";
import type { SpeechPhase } from "../ui/chat/listen-button";
import { ApiError, type Api } from "./client";
import { t } from "./strings";
import type { PanelController } from "./controller";

export type Speech = { messageId: number; phase: SpeechPhase } | null;

type VoiceApi = Pick<Api, "voice" | "speech" | "speechPlay" | "voiceStop" | "preferences" | "changePreferences">;

export function spokenText(m: MessageView): boolean {
  return m.role === "agent" && m.status !== "streaming" && m.status !== "queued" && m.text.trim().length > 0;
}

export function speechUrl(id: number): string {
  return `/api/messages/${id}/speech`;
}

export class Voice {
  speech: Speech = null;
  error: Text | null = null;
  broke = false;
  ready = false;
  autoSpeak = false;
  private request = 0;
  private audio: HTMLAudioElement | null = null;
  private unhook: (() => void) | null = null;
  private source: Source | null = null;
  private listeners = new Set<() => void>();
  private snapshot = { speech: this.speech, error: this.error, ready: this.ready, autoSpeak: this.autoSpeak };

  constructor(
    private readonly api: VoiceApi,
    private readonly make: () => HTMLAudioElement,
    private readonly engine: () => AudioEngine = worldAudio,
  ) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  view = () => this.snapshot;

  private emit(): void {
    this.snapshot = { speech: this.speech, error: this.error, ready: this.ready, autoSpeak: this.autoSpeak };
    for (const fn of this.listeners) fn();
  }

  async check(): Promise<void> {
    const [voice, prefs] = await Promise.all([this.api.voice?.().catch(() => null) ?? Promise.resolve(null), this.api.preferences().catch(() => null)]);
    this.ready = voice?.ready === true;
    if (prefs) this.autoSpeak = prefs.auto_speak === true;
    this.emit();
  }

  async setAutoSpeak(on: boolean): Promise<void> {
    const was = this.autoSpeak;
    this.autoSpeak = on;
    this.emit();
    try {
      const prefs = await this.api.changePreferences({ auto_speak: on });
      this.autoSpeak = prefs.auto_speak === true;
    } catch {
      this.autoSpeak = was;
    }
    this.emit();
  }

  took(prefs: { auto_speak?: boolean }): void {
    this.autoSpeak = prefs.auto_speak === true;
    this.emit();
  }

  clearError(): void {
    this.error = null;
    this.broke = false;
    this.emit();
  }

  private release(): void {
    const audio = this.audio;
    this.audio = null;
    this.unhook?.();
    this.unhook = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
    }
    this.source?.dispose();
    this.source = null;
  }

  stop(): void {
    this.request += 1;
    const was = this.speech;
    this.release();
    this.speech = null;
    if (was) void this.api.voiceStop?.().catch(() => undefined);
    this.emit();
  }

  private failed(id: number, e: unknown): void {
    if (id !== this.request) return;
    this.release();
    this.speech = null;
    this.error = e instanceof ApiError ? e.text : e instanceof TypeError ? said("speech_failed", "voiceOffline") : null;
    this.broke = true;
    this.emit();
  }

  async speak(m: MessageView): Promise<void> {
    if (this.speech?.messageId === m.message_id) {
      this.stop();
      return;
    }
    if (this.speech) this.stop();
    const id = ++this.request;
    this.error = null;
    this.speech = { messageId: m.message_id, phase: "voice" };
    this.emit();
    try {
      if (!this.api.speech) throw new ApiError(503, null);
      await this.api.speech(m.message_id);
    } catch (e) {
      this.failed(id, e);
      return;
    }
    if (id !== this.request) return;
    const audio = this.make();
    this.audio = audio;
    this.source = this.engine().source("voice", { anchor: VOICE.anchor, floor: VOICE.floor, cutoff: VOICE.cutoff });
    audio.preload = "auto";
    audio.src = speechUrl(m.message_id);
    this.source.attach(audio);
    const onPlaying = () => {
      if (id !== this.request) return;
      exclusive(audio);
      this.speech = { messageId: m.message_id, phase: "play" };
      this.emit();
      void this.api.speechPlay?.(m.message_id, Math.round(audio.currentTime * 1000)).catch(() => undefined);
    };
    const onEnded = () => {
      if (id === this.request) this.stop();
    };
    const onPause = () => {
      if (id === this.request && !audio.ended) this.stop();
    };
    const unresume = resumeOnDrop(audio, (dropped) => this.failed(id, dropped ? new ApiError(0, said("speech_failed", "voiceDropped")) : null));
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("pause", onPause);
    this.unhook = () => {
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("pause", onPause);
      unresume();
    };
    try {
      await audio.play();
    } catch (e) {
      this.failed(id, e);
    }
  }
}

function said(code: Text["code"], key: "voiceDropped" | "voiceOffline"): Text {
  return { code, tr: t("tr", key), en: t("en", key) };
}

const voices = new WeakMap<PanelController, Voice>();

export function voiceOf(c: PanelController): Voice {
  let v = voices.get(c);
  if (!v) {
    const Player = c.doc.defaultView?.Audio ?? Audio;
    v = new Voice(c.api as VoiceApi, () => new Player());
    voices.set(c, v);
  }
  return v;
}

export function useVoice(c: PanelController) {
  const v = voiceOf(c);
  return { voice: v, ...useSyncExternalStore(v.subscribe, v.view) };
}

export function useAutoSpeak(c: PanelController): void {
  useEffect(() => {
    const v = voiceOf(c);
    let open = false;
    const seen = new Map<number, string>();
    let selected = c.state.selected;
    let loading = c.ui.loadingMessages;
    const seed = () => {
      seen.clear();
      for (const m of c.state.messages) seen.set(m.message_id, m.status);
    };
    seed();
    const check = () => {
      if (c.state.phase === "open" && !open) {
        open = true;
        void v.check();
      }
      if (c.state.phase !== "open") {
        if (open) v.stop();
        open = false;
      }
      if (c.state.selected !== selected) v.stop();
      if (c.state.selected !== selected || loading || c.ui.loadingMessages) {
        selected = c.state.selected;
        loading = c.ui.loadingMessages;
        seed();
        return;
      }
      const speaking = v.speech?.messageId;
      if (speaking !== undefined) {
        const now = c.state.messages.find((m) => m.message_id === speaking);
        if (!now || !spokenText(now)) v.stop();
      }
      for (const m of c.state.messages) {
        const before = seen.get(m.message_id);
        seen.set(m.message_id, m.status);
        if (before === m.status) continue;
        if (before === undefined && m !== c.state.messages[c.state.messages.length - 1]) continue;
        if (m.role === "agent" && m.status === "done" && v.autoSpeak && v.ready && spokenText(m)) void v.speak(m);
      }
    };
    const off = c.subscribe(check);
    const told = v.subscribe(() => {
      if (!v.broke) return;
      const error = v.error;
      v.clearError();
      c.toast({ tone: "error", title: c.tr("voiceFailed"), body: error?.[c.ui.lang] });
    });
    return () => {
      off();
      told();
      v.stop();
    };
  }, [c]);
}
