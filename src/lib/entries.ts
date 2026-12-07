import { api, type AnecdoteDto, type AnswerDto, type AnswerStatus, type MemoryDto } from "@/lib/api";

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
  importAudio(file: File): Promise<T>;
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
    importAudio: (file) => api.importAnswerAudio(questionId, file),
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
    importAudio: (file) => api.memoryImportAudio(memoryId, when(), file),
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

export function anecdoteAdapter(anecdoteId: string, when: () => string, teller: () => string | null): EntryAdapter<AnecdoteDto> {
  return {
    save: (samples) => api.anecdoteSaveRecording(anecdoteId, when(), teller(), samples),
    importAudio: (file) => api.anecdoteImportAudio(anecdoteId, when(), teller(), file),
    transcribe: (force) => api.anecdoteTranscribe(anecdoteId, force),
    saveEdit: (text) => api.anecdoteSaveEdit(anecdoteId, text),
    saveText: (text) => api.anecdoteSaveText(anecdoteId, when(), teller(), text),
    remove: () => api.anecdoteDelete(anecdoteId),
    removeAudio: () => api.anecdoteRemoveAudio(anecdoteId),
    recordingFile: () => api.anecdoteRecordingFile(anecdoteId),
    peaks: (bins) => api.anecdoteRecordingPeaks(anecdoteId, bins),
    onProgress: (handler) =>
      api.onAnecdoteProgress((p) => {
        if (p.memoryId === anecdoteId) handler(p.percent);
      }),
  };
}
