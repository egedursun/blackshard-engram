import { afterEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { Experience, ExperienceProgress, ExperienceSpeaker, SearchStatus, ToolServer } from "@/lib/api";
import { etaText, suggestedEngramName } from "@/lib/engram";
import {
  SELF_TONE,
  SPEAKER_TONES,
  clockAt,
  durationLabel,
  etaLabel,
  experienceDate,
  experienceLabel,
  experienceMonth,
  experienceShortDate,
  experienceTime,
  experienceWeekday,
  progressPercent,
  speakerName,
  speakerTone,
  stageLabel,
  wordsLabel,
} from "@/lib/experiences";
import { describeMedia, describePhotos, describeSearch } from "@/lib/search-view";
import { CATEGORY_BY_KEY, WRITING_CATEGORIES, formatWrittenOn, isWritingCategory, writingHeadline, writtenSortKey } from "@/lib/writings";
import { ALL_QUESTIONS, QUESTION_BY_ID, QUESTION_TREE, TOTAL_QUESTIONS } from "@/lib/questions";
import { providerLabel, sessionTitle, shortModelName } from "@/lib/use-connections";
import { serverName } from "@/lib/use-tools";
import { cropStyle, defaultCrop } from "@/lib/profile-photo";
import { engravePercent } from "@/lib/use-engrave";
import { mediaOf } from "@/lib/media-context";
import { microphoneDeniedMessage, shortcutLabel } from "@/lib/platform";
import { cn, prefs } from "@/lib/utils";
import { formatTime } from "@/lib/format";

afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

const idleSearch: SearchStatus = {
  phase: "ready",
  stage: null,
  downloadedBytes: 0,
  totalBytes: 0,
  error: null,
  stats: null,
  syncing: false,
  syncDone: 0,
  syncTotal: 0,
  lastSyncAt: null,
  failedRecords: 0,
  rebuiltAt: null,
  photos: { phase: "ready", downloadedBytes: 0, totalBytes: 0, done: 0, total: 0, stats: null, error: null },
  media: { phase: "ready", stage: null, done: 0, total: 0, current: 0, stats: null, error: null },
};

describe("search status view", () => {
  const S = () => t.memories.search;

  test("text phases come first", () => {
    expect(describeSearch(null)).toMatchObject({ tone: "busy", badge: S().preparing, active: true });
    expect(describeSearch({ ...idleSearch, phase: "idle" }).title).toBe(S().preparingTitle);
    expect(describeSearch({ ...idleSearch, phase: "unsupported", error: "no" })).toMatchObject({ tone: "muted", detail: "no", active: false });
    expect(describeSearch({ ...idleSearch, phase: "failed", error: "boom" })).toMatchObject({ tone: "error", detail: "boom" });
    expect(describeSearch({ ...idleSearch, phase: "starting" }).title).toBe(S().startingTitle);
    expect(describeSearch({ ...idleSearch, phase: "installing", stage: "runtime" }).title).toBe(S().runtimeTitle);
    expect(describeSearch({ ...idleSearch, phase: "installing", stage: "extract", downloadedBytes: 50, totalBytes: 200 })).toMatchObject({ title: S().extractTitle, percent: 25 });
    const download = describeSearch({ ...idleSearch, phase: "installing", stage: "download", downloadedBytes: 300, totalBytes: 200 });
    expect(download).toMatchObject({ badge: S().downloading, percent: 100 });
    expect(describeSearch({ ...idleSearch, phase: "installing", stage: null, downloadedBytes: 5, totalBytes: 0 }).percent).toBe(0);
  });

  test("syncing shows the record count or a check", () => {
    expect(describeSearch({ ...idleSearch, syncing: true, syncDone: 3, syncTotal: 4 })).toMatchObject({ title: S().indexingTitle, percent: 75 });
    expect(describeSearch({ ...idleSearch, syncing: true, syncTotal: 0 }).title).toBe(S().checkingTitle);
    expect(describeSearch(idleSearch)).toMatchObject({ tone: "ready", title: S().upToDateTitle });
  });

  test("a ready text index hands over to photo and media work", () => {
    expect(describeSearch({ ...idleSearch, photos: { ...idleSearch.photos, phase: "embedding", done: 1, total: 4 } })).toMatchObject({ title: S().embeddingTitle, percent: 25 });
    expect(describeSearch({ ...idleSearch, photos: { ...idleSearch.photos, phase: "captioning", done: 2, total: 4 } }).title).toBe(S().captioningTitle);
    expect(describeSearch({ ...idleSearch, photos: { ...idleSearch.photos, phase: "installing", downloadedBytes: 1, totalBytes: 2 } }).title).toBe(S().photoModelsTitle);
    expect(describeSearch({ ...idleSearch, photos: { ...idleSearch.photos, phase: "failed", error: "x" } })).toMatchObject({ tone: "error", title: S().photosFailedTitle });
    expect(describeSearch({ ...idleSearch, media: { ...idleSearch.media, phase: "indexing", stage: "audio", done: 1, total: 4, current: 0.5 } })).toMatchObject({ title: S().mediaAudioTitle, percent: 38 });
    expect(describeSearch({ ...idleSearch, media: { ...idleSearch.media, phase: "failed", error: "m" } })).toMatchObject({ tone: "error", detail: "m" });
    expect(describeSearch({ ...idleSearch, phase: "failed", error: "t", media: { ...idleSearch.media, phase: "indexing", stage: null, done: 0, total: 1, current: 0 } }).detail).toBe("t");
  });

  test("media progress never exceeds the total and tolerates a zero total", () => {
    const view = describeMedia({ ...idleSearch, media: { ...idleSearch.media, phase: "indexing", stage: null, done: 5, total: 0, current: 3 } });
    expect(view).toMatchObject({ title: S().mediaVisualTitle, percent: 100 });
    expect(describeMedia({ ...idleSearch, media: { ...idleSearch.media, phase: "waiting", total: 0 } })).toMatchObject({ title: S().mediaWaitingTitle, detail: null });
    expect(describeMedia({ ...idleSearch, media: { ...idleSearch.media, phase: "waiting", done: 1, total: 2 } })?.detail).not.toBeNull();
    expect(describeMedia({ ...idleSearch, media: { ...idleSearch.media, phase: "indexing", stage: "video_features", done: 0, total: 1, current: 0 } })?.title).toBe(S().mediaVideoSearchTitle);
    expect(describeMedia({ ...idleSearch, media: { ...idleSearch.media, phase: "indexing", stage: "audio_features", done: 0, total: 1, current: 0 } })?.title).toBe(S().mediaAudioSearchTitle);
    expect(describeMedia(idleSearch)).toBeNull();
    expect(describeMedia(null)).toBeNull();
    expect(describePhotos(idleSearch)).toBeNull();
    expect(describePhotos(null)).toBeNull();
  });
});

const speaker = (over: Partial<ExperienceSpeaker>): ExperienceSpeaker => ({ key: "a", name: "Konuşmacı 1", label: null, personId: null, isSelf: false, automatic: true, segments: 1, speakMs: 1, hasVoice: false, ...over });

const experience = (over: Partial<Experience> = {}): Experience => ({
  id: "e1",
  occurredOn: "2026-03-05",
  startTime: null,
  source: "audio",
  sourceName: null,
  hasAudio: true,
  durationMs: 0,
  status: "ready",
  stage: null,
  processedMs: 0,
  error: null,
  wordCount: 0,
  segmentCount: 0,
  preview: null,
  speakers: [],
  photoCount: 0,
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

describe("experience labels", () => {
  test.each(["tr", "en"] as const)("dates in %s", (lang) => {
    setDeviceLanguage(lang);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 1));
    expect(experienceDate("2026-03-05")).toBe(lang === "tr" ? "5 Mart 2026" : "March 5, 2026");
    expect(experienceShortDate("2026-03-05")).toBe(lang === "tr" ? "5 Mar" : "Mar 5");
    expect(experienceShortDate("2025-03-05")).toBe(experienceDate("2025-03-05"));
    expect(experienceWeekday("2026-03-05")).toBe(lang === "tr" ? "Perşembe" : "Thursday");
    expect(experienceMonth("2026-03-05")).toBe(lang === "tr" ? "Mart 2026" : "March 2026");
    expect(experienceDate("2026")).toBe(experienceDate("2026-01-01"));
    expect(experienceLabel({ occurredOn: "2026-03-05", startTime: "09:05" })).toBe(`${experienceShortDate("2026-03-05")}, ${experienceTime("09:05")}`);
    expect(experienceLabel({ occurredOn: "2026-03-05", startTime: null })).toBe(experienceShortDate("2026-03-05"));
    expect(experienceTime(null)).toBeNull();
  });

  test("clock runs from the start time and wraps past midnight", () => {
    setDeviceLanguage("en");
    expect(clockAt("23:30", 2 * 3_600_000 + 59_999)).toBe(formatTime("01:30"));
    expect(clockAt("09:05", 0)).toBe(formatTime("09:05"));
    setDeviceLanguage("tr");
    expect(clockAt("18:40", 0)).toBe("18:40");
    setDeviceLanguage("en");
    expect(clockAt(null, 65_000)).toBe("01:05");
    expect(clockAt(null, 3_725_000)).toBe("1:02:05");
    expect(clockAt(null, -10)).toBe("00:00");
  });

  test("durations and remaining time", () => {
    setDeviceLanguage("en");
    expect(durationLabel(0)).toBeNull();
    expect(durationLabel(-1)).toBeNull();
    expect(durationLabel(42_000)).toBe("42 s");
    expect(durationLabel(5 * 60_000)).toBe("5 min");
    expect(durationLabel(3_660_000)).toBe("1 h 1 min");
    expect(etaLabel(null)).toBeNull();
    expect(etaLabel(0)).toBeNull();
    expect(etaLabel(20_000)).toBe(t.experiences.eta.lessThanMinute);
    expect(etaLabel(10 * 60_000)).toBe(t.experiences.eta.minutes(10));
    expect(etaLabel(120 * 60_000)).toBe(t.experiences.eta.hours(2));
    expect(etaLabel(125 * 60_000)).toBe(t.experiences.eta.hoursMinutes(2, 5));
    expect(wordsLabel(1)).not.toBe(wordsLabel(2));
  });

  test("speaker names translate the backend's generic label only when it is still generic", () => {
    setDeviceLanguage("en");
    expect(speakerName(speaker({}))).toBe("Speaker 1");
    expect(speakerName(speaker({ name: "Konuşmacı 12" }))).toBe("Speaker 12");
    expect(speakerName(speaker({ isSelf: true }))).toBe("Me");
    expect(speakerName(speaker({ personId: "p", name: "Konuşmacı 1" }))).toBe("Konuşmacı 1");
    expect(speakerName(speaker({ label: "x", name: "Konuşmacı 1" }))).toBe("Konuşmacı 1");
    expect(speakerName(speaker({ name: "Ali" }))).toBe("Ali");
  });

  test("speaker tones are stable per speaker and self has its own", () => {
    const list = [speaker({ key: "me", isSelf: true }), speaker({ key: "a" }), speaker({ key: "b" })];
    expect(speakerTone(list, "me")).toBe(SELF_TONE);
    expect(speakerTone(list, "a")).toBe(SPEAKER_TONES[0]);
    expect(speakerTone(list, "b")).toBe(SPEAKER_TONES[1]);
    expect(speakerTone(list, "unknown")).toBe(SPEAKER_TONES[0]);
    expect(speakerTone(list, null).dot).toContain("muted");
    const many = Array.from({ length: 8 }, (_, i) => speaker({ key: `s${i}` }));
    expect(speakerTone(many, "s6")).toBe(SPEAKER_TONES[0]);
  });

  test("stage and progress of a running import", () => {
    const p = (over: Partial<ExperienceProgress>): ExperienceProgress => ({ id: "e1", stage: "transcribing", processedMs: 0, durationMs: 0, etaMs: null, downloaded: 0, total: 0, ...over }) as ExperienceProgress;
    expect(stageLabel(undefined, experience({ status: "queued" }))).toBe(t.experiences.stage.queued);
    expect(stageLabel(p({ stage: "models", total: 10 }), experience())).toBe(t.experiences.stage.downloadingModels);
    expect(stageLabel(p({ stage: "models" }), experience())).toBe(t.experiences.stage.preparing);
    expect(stageLabel(p({ stage: "speakers" }), experience())).toBe(t.experiences.stage.speakers);
    expect(stageLabel(undefined, experience({ stage: "transcribing", status: "processing" }))).toBe(t.experiences.stage.transcribing);
    expect(stageLabel(undefined, experience({ status: "processing" }))).toBe(t.experiences.stage.preparing);
    expect(progressPercent(p({ stage: "models", downloaded: 5, total: 10 }), experience())).toBe(50);
    expect(progressPercent(p({ stage: "models", downloaded: 50, total: 10 }), experience())).toBe(100);
    expect(progressPercent(p({ stage: "speakers" }), experience())).toBeNull();
    expect(progressPercent(p({ processedMs: 500, durationMs: 1000 }), experience())).toBe(50);
    expect(progressPercent(p({ processedMs: 5000, durationMs: 1000 }), experience())).toBe(99);
    expect(progressPercent(undefined, experience({ processedMs: 250, durationMs: 1000 }))).toBe(25);
    expect(progressPercent(undefined, experience())).toBeNull();
  });
});

describe("engram helpers", () => {
  test("remaining time rounds into the largest unit", () => {
    setDeviceLanguage("en");
    expect(etaText(null)).toBeNull();
    expect(etaText(1000)).toBe("a few seconds left");
    expect(etaText(30_000)).toBe("about 30 sec left");
    expect(etaText(5 * 60_000)).toBe("about 5 min left");
    expect(etaText(3_599_000)).toBe("about 1 hr left");
    expect(etaText(90 * 60_000)).toBe("about 1 hr 30 min left");
  });

  test("the suggested file name carries the local time", () => {
    setDeviceLanguage("en");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 0, 2, 3, 4, 5));
    expect(suggestedEngramName("Ege")).toBe("Ege – 2026-01-02 at 03.04.05");
  });

  test("engrave percent", () => {
    expect(engravePercent({ total: 0, done: 0 } as never)).toBe(0);
    expect(engravePercent({ total: 3, done: 1 } as never)).toBe(33);
  });
});

describe("writings", () => {
  test("categories follow the language", () => {
    setDeviceLanguage("en");
    const en = WRITING_CATEGORIES.map((c) => c.label);
    setDeviceLanguage("tr");
    const tr = WRITING_CATEGORIES.map((c) => c.label);
    expect(en).toHaveLength(8);
    expect(en).not.toEqual(tr);
    expect(CATEGORY_BY_KEY.get("not")?.hint).toBe(t.writings.categories.not.hint);
    expect(Array.isArray(CATEGORY_BY_KEY.get("sosyal")?.platforms)).toBe(true);
    expect(isWritingCategory("mektup")).toBe(true);
    expect(isWritingCategory("letter")).toBe(false);
    expect(isWritingCategory(3)).toBe(false);
  });

  test("written-on dates and sort keys accept a year alone", () => {
    setDeviceLanguage("en");
    expect(formatWrittenOn(null)).toBeNull();
    expect(formatWrittenOn("1999")).toBe("1999");
    expect(formatWrittenOn("1999-02-03")).toBe("Feb 3, 1999");
    expect(writtenSortKey(null)).toBe("");
    expect(writtenSortKey("1999")).toBe("1999-00-00");
    expect(["1999-02-03", "1999", "1998-12-31"].map(writtenSortKey).sort()).toEqual(["1998-12-31", "1999-00-00", "1999-02-03"]);
  });

  test("the headline is the title or the first non-empty line", () => {
    expect(writingHeadline({ title: "Başlık", body: "x" })).toBe("Başlık");
    expect(writingHeadline({ title: null, body: "\n  \n  ilk satır  \nikinci" })).toBe("ilk satır");
    expect(writingHeadline({ title: "", body: "" })).toBe("");
  });
});

describe("questions", () => {
  test("the set switches language and keeps ids and order", () => {
    setDeviceLanguage("tr");
    const trFirst = ALL_QUESTIONS[0];
    const trCount = ALL_QUESTIONS.length;
    setDeviceLanguage("en");
    const enFirst = ALL_QUESTIONS[0];
    expect(ALL_QUESTIONS.length).toBe(trCount);
    expect(TOTAL_QUESTIONS).toBe(trCount);
    expect(enFirst.id).toBe(trFirst.id);
    expect(enFirst.text).not.toBe(trFirst.text);
    expect(QUESTION_BY_ID.get(trFirst.id)?.text).toBe(enFirst.text);
    expect(QUESTION_BY_ID.has(trFirst.id)).toBe(true);
    expect(QUESTION_TREE.reduce((n, p) => n + p.questionCount, 0)).toBe(trCount);
    expect(QUESTION_TREE.flatMap((p) => p.groups.flatMap((g) => g.questions)).map((q) => q.index)).toEqual(ALL_QUESTIONS.map((q) => q.index));
    expect("length" in ALL_QUESTIONS).toBe(true);
  });

  test("every question id is unique in both languages", () => {
    for (const lang of ["tr", "en"] as const) {
      setDeviceLanguage(lang);
      expect(new Set(ALL_QUESTIONS.map((q) => q.id)).size).toBe(ALL_QUESTIONS.length);
    }
  });
});

describe("chat connection labels", () => {
  const settings = { model: "claude-sonnet-4-5", codexModel: "", apiModel: "" };

  test("claude model ids get a short human name", () => {
    expect(shortModelName("claude", settings)).toBe("Sonnet 4.5");
    expect(shortModelName("claude", { ...settings, model: "claude-opus-4" })).toBe("Opus 4");
    expect(shortModelName("claude", { ...settings, model: "opus" })).toBe("opus");
  });

  test("codex and api fall back sensibly", () => {
    setDeviceLanguage("en");
    expect(shortModelName("codex", settings)).toBe("Codex");
    expect(shortModelName("codex", { ...settings, codexModel: "gpt-5" })).toBe("gpt-5");
    expect(shortModelName("codex", settings, null, "GPT-5 Codex")).toBe("GPT-5 Codex");
    expect(shortModelName("grok", settings)).toBe("Grok");
    expect(shortModelName("grok", settings, null, null, "grok-4.7")).toBe("grok-4.7");
    expect(shortModelName("grok", { ...settings, grokModel: "composer-2.5" }, null, null, "grok-4.7")).toBe("composer-2.5");
    expect(shortModelName("api", { ...settings, apiModel: "openai/gpt-4o" })).toBe("gpt-4o");
    expect(shortModelName("api", { ...settings, apiModel: "x" }, [{ id: "x", name: "Model X" } as never])).toBe("Model X");
    expect(shortModelName("api", settings)).toBe(t.chat.connections.noModel);
  });

  test("a default session title follows the current language", () => {
    setDeviceLanguage("tr");
    const trTitle = t.chat.page.newChat;
    setDeviceLanguage("en");
    expect(sessionTitle(trTitle)).toBe(t.chat.page.newChat);
    expect(sessionTitle("Tatil planı")).toBe("Tatil planı");
    expect(providerLabel("compatible", "x")).toBe(t.chat.connections.compatibleProvider);
    expect(providerLabel("openai", "OpenAI")).toBe("OpenAI");
  });

  test("built-in tool servers have translated names", () => {
    const server = (id: string, builtin: boolean) => ({ id, name: `raw-${id}`, builtin }) as Pick<ToolServer, "id" | "name" | "builtin">;
    for (const id of ["memory", "documents", "artifacts", "web"]) expect(serverName(server(id, true))).toBe((t.chat.tools.builtin as Record<string, { name: string }>)[id].name);
    expect(serverName(server("memory", false))).toBe("raw-memory");
    expect(serverName(server("not-a-builtin", true))).toBe("raw-not-a-builtin");
  });
});

describe("profile photo crop", () => {
  test("default crop is a square: centered on wide images, top-aligned on tall ones", () => {
    expect(defaultCrop(200, 100)).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
    expect(defaultCrop(100, 200)).toEqual({ x: 0, y: 0, width: 1, height: 0.5 });
    expect(defaultCrop(50, 50)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  test("crop style scales and positions the background", () => {
    expect(cropStyle("a.png", { x: 0.25, y: 0, width: 0.5, height: 1 })).toEqual({
      backgroundImage: 'url("a.png")',
      backgroundSize: "200% 100%",
      backgroundPosition: "50% 0%",
      backgroundRepeat: "no-repeat",
    });
  });
});

describe("small utilities", () => {
  test("media of an owner is ordered by position then creation", () => {
    const m = (id: string, ownerKey: string, position: number, createdAt: number) => ({ id, ownerKind: "memory", ownerKey, position, createdAt }) as never;
    expect(mediaOf([m("a", "k", 2, 0), m("b", "k", 1, 5), m("c", "other", 0, 0), m("d", "k", 1, 1)], "memory" as never, "k").map((x: { id: string }) => x.id)).toEqual(["d", "b", "a"]);
  });

  test("platform labels", () => {
    expect(shortcutLabel("K")).toMatch(/K$/);
    expect(typeof microphoneDeniedMessage()).toBe("string");
    expect(microphoneDeniedMessage().length).toBeGreaterThan(0);
  });

  test("class names merge tailwind conflicts", () => {
    expect(cn("p-2", false, "p-4", { hidden: true })).toBe("p-4 hidden");
  });

  test("prefs survive a broken storage", () => {
    prefs.set("bs.test", "1");
    expect(prefs.get("bs.test")).toBe("1");
    expect(prefs.keys("bs.")).toContain("bs.test");
    prefs.remove("bs.test");
    expect(prefs.get("bs.test")).toBeNull();
    const spy = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(prefs.get("x")).toBeNull();
    expect(prefs.keys("x")).toEqual([]);
    expect(() => prefs.set("x", "1")).not.toThrow();
    expect(() => prefs.remove("x")).not.toThrow();
    spy.mockRestore();
  });
});
