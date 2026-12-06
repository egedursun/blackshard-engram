import { api, type AnswerDto, type AnswerStatus, type MemoryDto } from "@/lib/api";

export interface EntryRecord {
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

export interface EntryAdapter<T extends EntryRecord> {
  save(samples: Float32Array): Promise<T>;
  transcribe(force: boolean): Promise<T>;
  saveEdit(text: string): Promise<T>;
  saveText(text: string): Promise<T>;
  remove(): Promise<void>;
  removeAudio(): Promise<T | null>;
  recordingFile(): Promise<string | null>;
  peaks(bins: number): Promise<number[]>;
  onProgress(handler: (percent: number) => void): Promise<() => void>;
}

export function answerAdapter(questionId: string): EntryAdapter<AnswerDto> {
  return {
    save: (samples) => api.saveRecording(questionId, samples),
    transcribe: (force) => api.transcribeAnswer(questionId, force),
    saveEdit: (text) => api.saveEdit(questionId, text),
    saveText: (text) => api.saveAnswerText(questionId, text),
    remove: () => api.deleteAnswer(questionId),
    removeAudio: () => api.removeAnswerAudio(questionId),
    recordingFile: () => api.recordingFile(questionId),
    peaks: (bins) => api.recordingPeaks(questionId, bins),
    onProgress: (handler) =>
      api.onTranscriptionProgress((p) => {
        if (p.questionId === questionId) handler(p.percent);
      }),
  };
}

export function memoryAdapter(memoryId: string, when: () => string): EntryAdapter<MemoryDto> {
  return {
    save: (samples) => api.memorySaveRecording(memoryId, when(), samples),
    transcribe: (force) => api.memoryTranscribe(memoryId, force),
    saveEdit: (text) => api.memorySaveEdit(memoryId, text),
    saveText: (text) => api.memorySaveText(memoryId, when(), text),
    remove: () => api.memoryDelete(memoryId),
    removeAudio: () => api.memoryRemoveAudio(memoryId),
    recordingFile: () => api.memoryRecordingFile(memoryId),
    peaks: (bins) => api.memoryRecordingPeaks(memoryId, bins),
    onProgress: (handler) =>
      api.onMemoryProgress((p) => {
        if (p.memoryId === memoryId) handler(p.percent);
      }),
  };
}
