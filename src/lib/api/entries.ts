import { blobBytes, call, pcmBytes, subscribe, upload } from "./core";

export type AnswerStatus = "recorded" | "transcribed" | "edited";

export interface AnswerDto {
  questionId: string;
  hasAudio: boolean;
  status: AnswerStatus;
  durationMs: number;
  rawText: string | null;
  editedText: string | null;
  transcribedAt: number | null;
  editedAt: number | null;
  updatedAt: number;
  transcriptionMs: number | null;
  wordCount: number | null;
}

export type MemoryPrecision = "day" | "month" | "season" | "year" | "age" | "range";

export interface MemoryDto {
  id: string;
  when: string;
  precision: MemoryPrecision;
  dateFrom: string;
  dateTo: string;
  hasAudio: boolean;
  status: AnswerStatus;
  durationMs: number;
  rawText: string | null;
  editedText: string | null;
  transcribedAt: number | null;
  editedAt: number | null;
  transcriptionMs: number | null;
  wordCount: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ModelStatus {
  ready: boolean;
  complete: boolean;
  downloadedBytes: number;
  expectedBytes: number;
  downloading: boolean;
  requiredBytes: number;
  freeBytes: number | null;
  taggingReady: boolean;
  taggingBytes: number;
}

export interface DownloadProgress {
  downloadedBytes: number;
  totalBytes: number;
}

export interface TranscriptionProgress {
  questionId: string;
  percent: number;
}

export const entryApi = {
  modelStatus: () => call<ModelStatus>("model_status"),
  downloadModel: () => call<ModelStatus>("download_model"),
  downloadStop: (kind: "speech" | "voice" | "face" | "vision" | "body" | "dna" | "image" | "music" | "perception", discard: boolean) => call<void>("download_stop", { kind, discard }),
  onModelProgress: (handler: (p: DownloadProgress) => void) => subscribe<DownloadProgress>("model://download-progress", handler),
  onTranscriptionProgress: (handler: (p: TranscriptionProgress) => void) => subscribe<TranscriptionProgress>("transcription://progress", handler),

  listAnswers: () => call<AnswerDto[]>("list_answers"),
  saveRecording: (questionId: string, samples: Float32Array) =>
    upload<AnswerDto>("save_recording", () => pcmBytes(samples), { headers: { "x-question-id": questionId }, preview: { questionId } }),
  importAnswerAudio: (questionId: string, file: File) =>
    upload<AnswerDto>("import_answer_audio", () => blobBytes(file), { headers: { "x-question-id": questionId, "x-file-name": encodeURIComponent(file.name) }, preview: { questionId } }),
  transcribeAnswer: (questionId: string, force: boolean) => call<AnswerDto>("transcribe_answer", { questionId, force }),
  saveEdit: (questionId: string, text: string) => call<AnswerDto>("save_edit", { questionId, text }),
  saveAnswerText: (questionId: string, text: string) => call<AnswerDto>("save_answer_text", { questionId, text }),
  deleteAnswer: (questionId: string) => call<void>("delete_answer", { questionId }),
  removeAnswerAudio: (questionId: string) => call<AnswerDto | null>("remove_answer_audio", { questionId }),
  recordingFile: (questionId: string) => call<string | null>("recording_file", { questionId }),
  recordingPeaks: (questionId: string, bins: number) => call<number[]>("recording_peaks", { questionId, bins }),

  listMemories: () => call<MemoryDto[]>("list_memories"),
  memorySaveRecording: (memoryId: string, when: string, samples: Float32Array) =>
    upload<MemoryDto>("memory_save_recording", () => pcmBytes(samples), { headers: { "x-memory-id": memoryId, "x-memory-when": when }, preview: { memoryId, when } }),
  memoryImportAudio: (memoryId: string, when: string, file: File) =>
    upload<MemoryDto>("memory_import_audio", () => blobBytes(file), { headers: { "x-memory-id": memoryId, "x-memory-when": when, "x-file-name": encodeURIComponent(file.name) }, preview: { memoryId, when } }),
  memorySaveText: (memoryId: string, when: string, text: string) => call<MemoryDto>("memory_save_text", { memoryId, when, text }),
  memorySetWhen: (memoryId: string, when: string) => call<MemoryDto>("memory_set_when", { memoryId, when }),
  memoryTranscribe: (memoryId: string, force: boolean) => call<MemoryDto>("memory_transcribe", { memoryId, force }),
  memorySaveEdit: (memoryId: string, text: string) => call<MemoryDto>("memory_save_edit", { memoryId, text }),
  memoryDelete: (memoryId: string) => call<void>("memory_delete", { memoryId }),
  memoryRemoveAudio: (memoryId: string) => call<MemoryDto | null>("memory_remove_audio", { memoryId }),
  memoryRecordingFile: (memoryId: string) => call<string | null>("memory_recording_file", { memoryId }),
  memoryRecordingPeaks: (memoryId: string, bins: number) => call<number[]>("memory_recording_peaks", { memoryId, bins }),
  onMemoryProgress: (handler: (p: { memoryId: string; percent: number }) => void) =>
    subscribe<{ memoryId: string; percent: number }>("memory://progress", handler),

  transcribeClip: (samples: Float32Array) => upload<string>("transcribe_clip", () => pcmBytes(samples), { preview: {} }),
};
