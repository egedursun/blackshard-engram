import { blobBytes, call, pcmBytes, subscribe, upload } from "./core";
import type { MemoryDto } from "./entries";
import type { Photo } from "./photos";
import type { Rol, Yakinlik } from "./post";

export interface PersonDate {
  label: string;
  year: number | null;
  month: number;
  day: number;
}

export type ContactKind = "phone" | "email" | "address";

export interface Contact {
  kind: ContactKind;
  label: string | null;
  value: string;
}

export interface PersonInput {
  name: string;
  nickname: string | null;
  relation: string | null;
  title: string | null;
  organization: string | null;
  description: string | null;
  rol?: Rol | null;
  yakinlik?: Yakinlik | null;
  dates: PersonDate[];
  contacts: Contact[];
}

export type PersonSource = "manual" | "vcard" | "speaker";

export interface PersonRecord extends PersonInput {
  id: string;
  source: PersonSource;
  hasVoice: boolean;
  experiences: number;
  lastTalked: string | null;
  anecdotes: number;
  createdAt: number;
  updatedAt: number;
}

export interface Teller {
  personId: string | null;
  name: string;
}

export type AnecdoteDto = MemoryDto & { teller: Teller };

export interface VcardCandidate {
  index: number;
  person: PersonInput;
  thumbnail: string | null;
  existing: { id: string; name: string } | null;
}

export interface VcardPreview {
  token: string;
  candidates: VcardCandidate[];
}

export interface VcardPick {
  index: number;
  mergeInto: string | null;
}

export interface VcardResult {
  created: number;
  merged: number;
  photos: number;
  failed: number;
}

function anecdoteHeaders(anecdoteId: string, when: string, teller: string | null, fileName?: string): Record<string, string> {
  const headers: Record<string, string> = { "x-memory-id": anecdoteId, "x-memory-when": when };
  if (teller) headers["x-memory-teller"] = teller;
  if (fileName) headers["x-file-name"] = encodeURIComponent(fileName);
  return headers;
}

export const peopleApi = {
  peopleAll: () => call<PersonRecord[]>("people_all"),
  peopleSearch: (query: string, offset: number, limit: number) => call<{ items: PersonRecord[]; total: number }>("people_search", { query, offset, limit }),
  personGet: (id: string) => call<PersonRecord | null>("person_get", { id }),
  personCreate: (person: PersonInput) => call<PersonRecord>("person_create", { person }),
  personUpdate: (id: string, person: PersonInput) => call<PersonRecord>("person_update", { id, person }),
  personDelete: (id: string) => call<void>("person_delete", { id }),
  personSetPhoto: (id: string, file: Blob) => upload<Photo>("person_set_photo", () => blobBytes(file), { headers: { "x-person-id": id }, preview: { id } }),
  vcardRead: (file: Blob) => upload<VcardPreview>("vcard_read", () => blobBytes(file), { preview: {} }),
  vcardImport: (token: string, picks: VcardPick[]) => call<VcardResult>("vcard_import", { token, picks }),
  vcardDiscard: (token: string) => call<void>("vcard_discard", { token }),

  listAnecdotes: () => call<AnecdoteDto[]>("list_anecdotes"),
  anecdoteSaveRecording: (anecdoteId: string, when: string, teller: string | null, samples: Float32Array) =>
    upload<AnecdoteDto>("anecdote_save_recording", () => pcmBytes(samples), { headers: anecdoteHeaders(anecdoteId, when, teller), preview: { anecdoteId, when, teller } }),
  anecdoteImportAudio: (anecdoteId: string, when: string, teller: string | null, file: File) =>
    upload<AnecdoteDto>("anecdote_import_audio", () => blobBytes(file), {
      headers: anecdoteHeaders(anecdoteId, when, teller, file.name),
      preview: { anecdoteId, when, teller },
    }),
  anecdoteSaveText: (anecdoteId: string, when: string, teller: string | null, text: string) => call<AnecdoteDto>("anecdote_save_text", { anecdoteId, when, teller, text }),
  anecdoteSetWhen: (anecdoteId: string, when: string) => call<AnecdoteDto>("anecdote_set_when", { anecdoteId, when }),
  anecdoteSetTeller: (anecdoteId: string, personId: string) => call<AnecdoteDto>("anecdote_set_teller", { anecdoteId, personId }),
  anecdoteTranscribe: (anecdoteId: string, force: boolean) => call<AnecdoteDto>("anecdote_transcribe", { anecdoteId, force }),
  anecdoteSaveEdit: (anecdoteId: string, text: string) => call<AnecdoteDto>("anecdote_save_edit", { anecdoteId, text }),
  anecdoteDelete: (anecdoteId: string) => call<void>("anecdote_delete", { anecdoteId }),
  anecdoteRemoveAudio: (anecdoteId: string) => call<AnecdoteDto | null>("anecdote_remove_audio", { anecdoteId }),
  anecdoteRecordingFile: (anecdoteId: string) => call<string | null>("anecdote_recording_file", { anecdoteId }),
  anecdoteRecordingPeaks: (anecdoteId: string, bins: number) => call<number[]>("anecdote_recording_peaks", { anecdoteId, bins }),
  onAnecdoteProgress: (handler: (p: { memoryId: string; percent: number }) => void) =>
    subscribe<{ memoryId: string; percent: number }>("anecdote://progress", handler),
};
