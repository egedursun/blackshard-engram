import { call, pcmBytes, subscribe, upload } from "./core";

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

export interface MemoryDto {
  memoryDate: string;
  hasAudio: boolean;
  status: AnswerStatus;
  durationMs: number;
  rawText: string | null;
  editedText: string | null;
  transcribedAt: number | null;
  editedAt: number | null;
  transcriptionMs: number | null;
  wordCount: number | null;
  updatedAt: number;
}

export interface ModelStatus {
  ready: boolean;
  downloadedBytes: number;
  expectedBytes: number;
  downloading: boolean;
  requiredBytes: number;
  freeBytes: number | null;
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
  downloadStop: (kind: "speech" | "voice" | "face", discard: boolean) => call<void>("download_stop", { kind, discard }),
  onModelProgress: (handler: (p: DownloadProgress) => void) => subscribe<DownloadProgress>("model://download-progress", handler),
  onTranscriptionProgress: (handler: (p: TranscriptionProgress) => void) => subscribe<TranscriptionProgress>("transcription://progress", handler),

  listAnswers: () => call<AnswerDto[]>("list_answers"),
  saveRecording: (questionId: string, samples: Float32Array) =>
    upload<AnswerDto>("save_recording", () => pcmBytes(samples), { headers: { "x-question-id": questionId }, preview: { questionId } }),
  transcribeAnswer: (questionId: string, force: boolean) => call<AnswerDto>("transcribe_answer", { questionId, force }),
  saveEdit: (questionId: string, text: string) => call<AnswerDto>("save_edit", { questionId, text }),
  saveAnswerText: (questionId: string, text: string) => call<AnswerDto>("save_answer_text", { questionId, text }),
  deleteAnswer: (questionId: string) => call<void>("delete_answer", { questionId }),
  removeAnswerAudio: (questionId: string) => call<AnswerDto | null>("remove_answer_audio", { questionId }),
  recordingFile: (questionId: string) => call<string | null>("recording_file", { questionId }),
  recordingPeaks: (questionId: string, bins: number) => call<number[]>("recording_peaks", { questionId, bins }),

  listMemories: () => call<MemoryDto[]>("list_memories"),
  memorySaveRecording: (date: string, samples: Float32Array) =>
    upload<MemoryDto>("memory_save_recording", () => pcmBytes(samples), { headers: { "x-memory-date": date }, preview: { date } }),
  memorySaveText: (memoryDate: string, text: string) => call<MemoryDto>("memory_save_text", { memoryDate, text }),
  memoryTranscribe: (memoryDate: string, force: boolean) => call<MemoryDto>("memory_transcribe", { memoryDate, force }),
  memorySaveEdit: (memoryDate: string, text: string) => call<MemoryDto>("memory_save_edit", { memoryDate, text }),
  memoryDelete: (memoryDate: string) => call<void>("memory_delete", { memoryDate }),
  memoryRemoveAudio: (memoryDate: string) => call<MemoryDto | null>("memory_remove_audio", { memoryDate }),
  memoryRecordingFile: (memoryDate: string) => call<string | null>("memory_recording_file", { memoryDate }),
  memoryRecordingPeaks: (memoryDate: string, bins: number) => call<number[]>("memory_recording_peaks", { memoryDate, bins }),
  onMemoryProgress: (handler: (p: { memoryDate: string; percent: number }) => void) =>
    subscribe<{ memoryDate: string; percent: number }>("memory://progress", handler),

  transcribeClip: (samples: Float32Array) => upload<string>("transcribe_clip", () => pcmBytes(samples), { preview: {} }),
};
