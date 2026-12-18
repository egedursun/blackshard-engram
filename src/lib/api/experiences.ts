import { call, subscribe } from "./core";
import { onPhone, pickAndStage } from "./phone-files";

export interface ExperienceSpeaker {
  key: string;
  name: string;
  label: string | null;
  personId: string | null;
  isSelf: boolean;
  automatic: boolean;
  segments: number;
  speakMs: number;
  hasVoice: boolean;
}

export type ExperienceStatus = "queued" | "processing" | "ready" | "failed";

export interface Experience {
  id: string;
  occurredOn: string;
  startTime: string | null;
  source: "audio" | "text";
  sourceName: string | null;
  hasAudio: boolean;
  durationMs: number;
  status: ExperienceStatus;
  stage: string | null;
  processedMs: number;
  error: string | null;
  wordCount: number;
  segmentCount: number;
  preview: string | null;
  speakers: ExperienceSpeaker[];
  photoCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ExperienceSegment {
  seq: number;
  startMs: number | null;
  endMs: number | null;
  speaker: string | null;
  text: string;
}

export interface Person {
  id: string;
  name: string;
  hasVoice: boolean;
  samples: number;
  experiences: number;
}

export interface ExperienceProgress {
  id: string;
  stage: "models" | "transcribing" | "speakers" | string;
  processedMs: number;
  durationMs: number;
  etaMs: number | null;
  downloaded: number;
  total: number;
}

export interface ExperienceList {
  items: Experience[];
  progress: ExperienceProgress[];
  modelsReady: boolean;
  transcriberReady: boolean;
}

export interface ExperienceDetail {
  experience: Experience;
  segments: ExperienceSegment[];
  people: Person[];
  audioPath: string | null;
}

export interface PickedFile {
  path: string;
  name: string;
  bytes: number;
  kind: "audio" | "text";
  date: string | null;
  time: string | null;
  durationMs: number | null;
  conversations: number;
  error: string | null;
}

export const experienceApi = {
  experiencesList: () => call<ExperienceList>("experiences_list"),
  experienceGet: (id: string) => call<ExperienceDetail>("experience_get", { id }),
  experiencePickFiles: async () => {
    if (!onPhone()) return call<PickedFile[]>("experience_pick_files");
    const paths = await pickAndStage({ multiple: true, accept: "audio/*,.opus,.json,.srt,.vtt,.txt,.md,.rtf,.docx,.doc,.odt,.pdf,.html,.htm" });
    return paths.length === 0 ? [] : call<PickedFile[]>("experience_inspect_files", { paths });
  },
  experienceImportFile: (path: string, date: string, time: string | null) => call<string[]>("experience_import_file", { path, date, time }),
  experienceImportText: (text: string, date: string, time: string | null) => call<string>("experience_import_text", { text, date, time }),
  experienceUpdateWhen: (id: string, date: string, time: string | null) => call<ExperienceDetail>("experience_update_when", { id, date, time }),
  experienceUpdateSegment: (id: string, seq: number, change: { text?: string; speaker?: string; clearSpeaker?: boolean }) =>
    call<void>("experience_update_segment", { id, seq, text: change.text ?? null, speaker: change.speaker ?? null, clearSpeaker: change.clearSpeaker ?? false }),
  experienceNewSpeaker: (id: string) => call<string>("experience_new_speaker", { id }),
  experienceSetSpeaker: (id: string, key: string, name: string | null, isSelf: boolean, remember: boolean, personId: string | null = null) =>
    call<ExperienceDetail>("experience_set_speaker", { id, key, name, personId, isSelf, remember }),
  experienceDelete: (id: string) => call<void>("experience_delete", { id }),
  experienceRetry: (id: string) => call<void>("experience_retry", { id }),
  experienceResume: () => call<void>("experience_resume"),
  experienceSearch: (query: string) => call<string[]>("experience_search", { query }),
  peopleList: () => call<Person[]>("people_list"),
  onExperienceProgress: (handler: (p: ExperienceProgress) => void) => subscribe<ExperienceProgress>("experience://progress", handler),
  onExperienceChanged: (handler: (id: string) => void) => subscribe<string>("experience://changed", handler),
};
