import type {
  AnecdoteDto,
  AnswerDto,
  BodyStatus,
  DnaStatus,
  EngraveStatus,
  Experience,
  FaceStatus,
  MediaItem,
  MemoryDto,
  ModelStatus,
  PersonRecord,
  Photo,
  SearchStatus,
  VisionStatus,
  VoiceModelStatus,
  WritingDto,
} from "@/lib/api";
import type { InstallTask } from "@/lib/use-install-task";
import { onCommands } from "@/test/ipc";
import { compareNames, digits, matchesQuery, personHaystack } from "@/lib/people";

export const DAY = 86_400_000;
export const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime();

export function answer(questionId: string, over: Partial<AnswerDto> = {}): AnswerDto {
  return { questionId, hasAudio: true, status: "transcribed", durationMs: 60_000, rawText: "Ham metin", editedText: null, transcribedAt: NOW - DAY, editedAt: null, updatedAt: NOW - DAY, transcriptionMs: 20_000, wordCount: 120, ...over };
}

export function memory(id: string, over: Partial<MemoryDto> = {}): MemoryDto {
  return { id, when: "2003-07", precision: "month", dateFrom: "2003-07-01", dateTo: "2003-07-31", hasAudio: false, status: "edited", durationMs: 0, rawText: null, editedText: "Denize ilk kez o yaz girdim.", transcribedAt: null, editedAt: NOW - DAY, transcriptionMs: null, wordCount: 6, createdAt: NOW - 2 * DAY, updatedAt: NOW - DAY, ...over };
}

export function writing(id: string, over: Partial<WritingDto> = {}): WritingDto {
  return { id, category: "mektup", title: "Anneme mektup", platform: null, writtenOn: "1999-04-02", body: "Sevgili annem,\nBugün çok düşündüm.", wordCount: 5, sourceName: null, sourceKind: null, sourceFormat: null, links: [], createdAt: NOW - 3 * DAY, updatedAt: NOW - 3 * DAY, ...over };
}

export function photo(id: string, over: Partial<Photo> = {}): Photo {
  return { id, ownerKind: "standalone", ownerKey: "", questionId: "", caption: "Sahilde", path: `/data/photos/${id}.jpg`, mime: "image/jpeg", byteSize: 1000, position: 0, createdAt: NOW - DAY, updatedAt: NOW - DAY, takenOn: "2010-08-01", ...over };
}

export function media(id: string, over: Partial<MediaItem> = {}): MediaItem {
  return { id, kind: "video", ownerKind: "standalone", ownerKey: "", path: `/data/media/${id}.mp4`, originalName: `${id}.mp4`, mime: "video/mp4", byteSize: 5000, caption: null, position: 0, takenOn: null, createdAt: NOW - DAY, updatedAt: NOW - DAY, ...over } as MediaItem;
}

export function person(id: string, over: Partial<PersonRecord> = {}): PersonRecord {
  return { id, name: "Ayşe Yılmaz", nickname: null, relation: "Kuzen", title: null, organization: null, description: null, dates: [], contacts: [], source: "manual", hasVoice: false, experiences: 0, lastTalked: null, anecdotes: 0, createdAt: NOW - 10 * DAY, updatedAt: NOW - 10 * DAY, ...over };
}

export function anecdote(id: string, over: Partial<AnecdoteDto> = {}): AnecdoteDto {
  return { ...memory(id), editedText: "Dedemin anlattığı köy hikâyesi.", teller: { personId: "p1", name: "Ayşe Yılmaz" }, ...over } as AnecdoteDto;
}

export function experience(id: string, over: Partial<Experience> = {}): Experience {
  return { id, occurredOn: "2026-03-05", startTime: "10:30", source: "audio", sourceName: "toplanti.m4a", hasAudio: true, durationMs: 1_800_000, status: "ready", stage: null, processedMs: 1_800_000, error: null, wordCount: 2400, segmentCount: 40, preview: "Toplantıda bütçeyi konuştuk.", speakers: [], photoCount: 0, createdAt: NOW - DAY, updatedAt: NOW - DAY, ...over };
}

export const modelReady: ModelStatus = { ready: true, complete: true, downloadedBytes: 1, expectedBytes: 1, downloading: false, requiredBytes: 1, freeBytes: 1e12, taggingReady: true, taggingBytes: 1 };
export const visionReady: VisionStatus = { supported: true, ready: true, downloadedBytes: 1, expectedBytes: 1, downloading: false, paused: false, requiredBytes: 1, freeBytes: 1e12 };
const engine = { ready: false, modelsReady: false, runtimeReady: false, installing: false, engineAvailable: true, downloadedBytes: 0, expectedBytes: 4e9, requiredBytes: 5e9, freeBytes: 1e12 };
export const voiceModelMissing: VoiceModelStatus = { ...engine, accelerator: "cpu" };
export const faceMissing: FaceStatus = { ...engine };
export const bodyMissing: BodyStatus = { ...engine, supported: true };
export const dnaMissing: DnaStatus = { ...engine, dataReady: false, javaReady: false, pack: "v1" };

export const searchReady: SearchStatus = {
  phase: "ready",
  stage: null,
  downloadedBytes: 0,
  totalBytes: 0,
  error: null,
  stats: { answers: 1, memories: 1, writings: 1, chunks: 10, tokens: 1000, tagged: 1, tagging: false },
  syncing: false,
  syncDone: 0,
  syncTotal: 0,
  lastSyncAt: NOW,
  failedRecords: 0,
  rebuiltAt: null,
  photos: { phase: "ready", downloadedBytes: 0, totalBytes: 0, done: 0, total: 0, stats: { total: 1, embedded: 1, captioned: 1 }, error: null },
  media: { phase: "ready", stage: null, done: 0, total: 0, current: 0, stats: null, error: null },
};

export const engraveIdle: EngraveStatus = { phase: "idle", done: 0, total: 0, error: null, startedAt: null, card: null, pending: 0, threshold: 20, stale: false, languageChanged: false, taggingReady: true, main: true, specters: [], missingCards: [], style: { labelled: 0, total: 0, skipped: 0, pending: 0, calls: 0, needed: 0, sampled: 0, forms: 0 } } as unknown as EngraveStatus;

export function idleTask<P>(): InstallTask<P> {
  return { active: false, progress: null, stats: { bytesPerSecond: null, etaMs: null }, stageStartedAt: null, stopping: null, error: null, start: () => undefined, pause: () => undefined, cancel: () => undefined, dismissError: () => undefined };
}

const imageStatus = { ...engine, supported: true, accelerator: "cpu" };

export function engramBackend(over: Record<string, unknown> = {}) {
  onCommands({
    search_status: searchReady,
    search_retry: searchReady,
    generation_status: { image: imageStatus, imageEnabled: false, music: { ...imageStatus, memoryBytes: null, recommendedMemoryBytes: 1 }, musicEnabled: false },
    perception_status: { engine: { ...engine, supported: true }, enabled: false },
    brain_stats: { answered: {}, experienceWords: 0, writingWords: 0, memories: 0, photos: 0, videos: 0, audios: 0, people: 0, anecdotes: 0, voice: false, face: false, body: false, dna: false, lastExport: null },
    experiences_list: { items: [], progress: [], modelsReady: true, transcriberReady: true },
    experience_resume: null,
    chat_overview: { sessions: 0, messages: 0, latest: null },
    chat_settings_get: { model: "claude-sonnet-4-5", codexModel: "", grokModel: "", apiModel: "", provider: "claude" },
    claude_status: { installed: true, loggedIn: false },
    codex_status: { installed: false, loggedIn: false },
    grok_status: { installed: false, loggedIn: false },
    api_connections: [],
    api_providers: [],
    engrave_status: engraveIdle,
    automation_stats: { openTasks: 0, activeTriggers: 0, nextRunAt: null, proactive: false, reached: 0 },
    collective_status: { configured: false, started: false, running: false, lastSyncAt: null, bytes: 0, note: null, lastError: null, creditKey: null, passwordWaiting: false, waitingKey: null, engineLimit: null },
    specters_get: { specters: [], paused: false },
    agent_memory_stats: { summaries: 0, notes: 0, documents: 0, images: 0, artifacts: 0, people: 0, latest: null },
    post_counts: { memories: 0, writings: 0, anecdotes: 0, people: 0, experiences: 0, lastAt: null },
    post_page: { items: [], total: 0 },
    tools_list: [],
    archive_list: { items: [], total: 0, offset: 0, counts: { sent: {}, made: {}, shown: {} }, speakers: [], names: {}, sources: [], listening: 0 },
    media_list: [],
    list_photos: [],
    dna_status: dnaMissing,
    dna_files: { files: [], analyzing: null },
    ...over,
  });
}

export function searchablePeople(list: () => PersonRecord[]) {
  return (args: unknown) => {
    const a = (args ?? {}) as { query?: string; offset?: number; limit?: number };
    const q = (a.query ?? "").trim();
    const found = list().filter((p) => matchesQuery(personHaystack(p), p.contacts.map((c) => digits(c.value)).join(" "), q)).sort((x, y) => compareNames(x.name, y.name));
    const offset = a.offset ?? 0;
    return { items: found.slice(offset, offset + (a.limit ?? 50)), total: found.length };
  };
}

export function peopleBackend(list: PersonRecord[]) {
  onCommands({ people_search: searchablePeople(() => list), person_get: (args: unknown) => list.find((p) => p.id === (args as { id?: string } | undefined)?.id) ?? null });
}
