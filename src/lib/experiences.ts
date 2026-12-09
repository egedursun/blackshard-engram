import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { api, toBackendError, type Experience, type ExperienceProgress, type ExperienceSpeaker } from "@/lib/api";
import { locale, t } from "@/i18n";

const longDate = () => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", year: "numeric" });
const shortDate = () => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" });
const weekday = () => new Intl.DateTimeFormat(locale(), { weekday: "long" });
const monthTitle = () => new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" });

export { todayIso } from "@/lib/format";

let resumeError: string | null = null;
const resumeListeners = new Set<() => void>();

function setResumeError(next: string | null) {
  resumeError = next;
  resumeListeners.forEach((fn) => fn());
}

export function resumeExperiences() {
  api.experienceResume().then(
    () => setResumeError(null),
    (err) => setResumeError(toBackendError(err).message),
  );
}

export function useResumeError(): string | null {
  return useSyncExternalStore(
    (cb) => {
      resumeListeners.add(cb);
      return () => resumeListeners.delete(cb);
    },
    () => resumeError,
    () => resumeError,
  );
}

function parseDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function experienceDate(iso: string): string {
  return longDate().format(parseDay(iso));
}

export function experienceShortDate(iso: string): string {
  const date = parseDay(iso);
  return date.getFullYear() === new Date().getFullYear() ? shortDate().format(date) : longDate().format(date);
}

export function experienceWeekday(iso: string): string {
  const w = weekday().format(parseDay(iso));
  return w.charAt(0).toLocaleUpperCase(locale()) + w.slice(1);
}

export function experienceMonth(iso: string): string {
  const title = monthTitle().format(parseDay(iso));
  return title.charAt(0).toLocaleUpperCase(locale()) + title.slice(1);
}

export function experienceTime(time: string | null): string | null {
  return time ? time.replace(":", t.experiences.timeSeparator) : null;
}

export function experienceLabel(e: Pick<Experience, "occurredOn" | "startTime">): string {
  const time = experienceTime(e.startTime);
  return time ? `${experienceShortDate(e.occurredOn)}, ${time}` : experienceShortDate(e.occurredOn);
}

export function clockAt(startTime: string | null, offsetMs: number): string {
  if (startTime) {
    const [h, m] = startTime.split(":").map(Number);
    const total = h * 3600 + m * 60 + Math.floor(offsetMs / 1000);
    const hh = Math.floor(total / 3600) % 24;
    const mm = Math.floor((total % 3600) / 60);
    return `${hh.toString().padStart(2, "0")}${t.experiences.timeSeparator}${mm.toString().padStart(2, "0")}`;
  }
  const s = Math.max(0, Math.floor(offsetMs / 1000));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60).toString().padStart(2, "0");
  const ss = (s % 60).toString().padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function durationLabel(ms: number): string | null {
  if (ms <= 0) return null;
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return t.experiences.duration.hoursMinutes(h, m);
  if (m > 0) return t.experiences.duration.minutes(m);
  return t.experiences.duration.seconds(total);
}

export function wordsLabel(n: number): string {
  return t.experiences.words(n);
}

const GENERIC_SPEAKER = /^Konuşmacı (\d+)$/;

export function speakerName(s: Pick<ExperienceSpeaker, "name" | "isSelf" | "personId" | "label">): string {
  if (s.isSelf) return t.experiences.me;
  if (!s.personId && !s.label) {
    const generic = GENERIC_SPEAKER.exec(s.name);
    if (generic) return t.experiences.speakerN(Number(generic[1]));
  }
  return s.name;
}

export const SPEAKER_TONES = [
  { dot: "bg-brand-cyan", text: "text-brand-cyan", ring: "ring-brand-cyan/30", soft: "bg-brand-cyan/10" },
  { dot: "bg-brand-pink", text: "text-brand-pink", ring: "ring-brand-pink/30", soft: "bg-brand-pink/10" },
  { dot: "bg-warning", text: "text-warning", ring: "ring-warning/30", soft: "bg-warning/10" },
  { dot: "bg-success", text: "text-success", ring: "ring-success/30", soft: "bg-success/10" },
  { dot: "bg-sky-400", text: "text-sky-400", ring: "ring-sky-400/30", soft: "bg-sky-400/10" },
  { dot: "bg-orange-400", text: "text-orange-400", ring: "ring-orange-400/30", soft: "bg-orange-400/10" },
];

export const SELF_TONE = { dot: "bg-brand-violet", text: "text-brand-lavender", ring: "ring-brand-violet/35", soft: "bg-brand-violet/12" };

export function speakerTone(speakers: ExperienceSpeaker[], key: string | null) {
  if (!key) return { dot: "bg-muted-foreground/50", text: "text-muted-foreground", ring: "ring-border", soft: "bg-muted" };
  const s = speakers.find((x) => x.key === key);
  if (s?.isSelf) return SELF_TONE;
  const others = speakers.filter((x) => !x.isSelf);
  const index = Math.max(0, others.findIndex((x) => x.key === key));
  return SPEAKER_TONES[index % SPEAKER_TONES.length];
}

export function stageLabel(p: ExperienceProgress | undefined, e: Experience): string {
  if (e.status === "queued" && !p) return t.experiences.stage.queued;
  switch (p?.stage ?? e.stage) {
    case "models":
      return p && p.total > 0 ? t.experiences.stage.downloadingModels : t.experiences.stage.preparing;
    case "speakers":
      return t.experiences.stage.speakers;
    case "transcribing":
      return t.experiences.stage.transcribing;
    default:
      return t.experiences.stage.preparing;
  }
}

export function progressPercent(p: ExperienceProgress | undefined, e: Experience): number | null {
  if (p?.stage === "models" && p.total > 0) return Math.min(100, (p.downloaded / p.total) * 100);
  if (p?.stage === "speakers") return null;
  const duration = p?.durationMs || e.durationMs;
  const processed = p?.processedMs ?? e.processedMs;
  if (duration > 0) return Math.min(99, (processed / duration) * 100);
  return null;
}

export function etaLabel(ms: number | null | undefined): string | null {
  if (!ms || ms <= 0) return null;
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return t.experiences.eta.lessThanMinute;
  if (minutes < 60) return t.experiences.eta.minutes(minutes);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? t.experiences.eta.hoursMinutes(h, m) : t.experiences.eta.hours(h);
}

export interface ExperiencesState {
  items: Experience[] | null;
  progress: Map<string, ExperienceProgress>;
  modelsReady: boolean;
  transcriberReady: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  revision: number;
}

export function useExperiences(): ExperiencesState {
  const [items, setItems] = useState<Experience[] | null>(null);
  const [progress, setProgress] = useState<Map<string, ExperienceProgress>>(new Map());
  const [flags, setFlags] = useState({ modelsReady: false, transcriberReady: true });
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const inflight = useRef<Promise<void> | null>(null);
  const queued = useRef<Promise<void> | null>(null);

  const refresh = useCallback(function run(): Promise<void> {
    if (inflight.current) {
      queued.current ??= inflight.current.then(() => {
        queued.current = null;
        return run();
      });
      return queued.current;
    }
    const request = api
      .experiencesList()
      .then((list) => {
        const active = new Set(list.items.filter((e) => e.status === "processing" || e.status === "queued").map((e) => e.id));
        setItems(list.items);
        setFlags({ modelsReady: list.modelsReady, transcriberReady: list.transcriberReady });
        setProgress((prev) => {
          const next = new Map(list.progress.map((p) => [p.id, p]));
          for (const [id, p] of prev) if (!next.has(id) && active.has(id)) next.set(id, p);
          return next;
        });
        setError(null);
        setRevision((r) => r + 1);
      })
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => {
        inflight.current = null;
      });
    inflight.current = request;
    return request;
  }, []);

  useEffect(() => {
    void refresh();
    resumeExperiences();
    let timer: number | null = null;
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), 200);
    };
    const offProgress = api.onExperienceProgress((p) => {
      setProgress((prev) => new Map(prev).set(p.id, p));
    });
    const offChanged = api.onExperienceChanged(() => schedule());
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      void offProgress.then((f) => f());
      void offChanged.then((f) => f());
    };
  }, [refresh]);

  const busy = items?.some((e) => e.status === "queued" || e.status === "processing") ?? false;
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => void refresh(), 15000);
    return () => window.clearInterval(id);
  }, [busy, refresh]);

  return { items, progress, modelsReady: flags.modelsReady, transcriberReady: flags.transcriberReady, error, refresh, revision };
}
