import { call, subscribe } from "./core";

export type SearchPhase = "idle" | "unsupported" | "installing" | "starting" | "ready" | "failed";

export interface SearchIndexStats {
  answers: number;
  memories: number;
  writings: number;
  experiences?: number;
  chunks: number;
  tokens: number;
}

export type PhotoPhase = "idle" | "unsupported" | "installing" | "embedding" | "captioning" | "ready" | "failed";

export interface PhotoIndexStats {
  total: number;
  embedded: number;
  captioned: number;
}

export interface PhotoProgress {
  phase: PhotoPhase;
  downloadedBytes: number;
  totalBytes: number;
  done: number;
  total: number;
  stats: PhotoIndexStats | null;
  error: string | null;
}

export interface SearchStatus {
  phase: SearchPhase;
  stage: string | null;
  downloadedBytes: number;
  totalBytes: number;
  error: string | null;
  stats: SearchIndexStats | null;
  syncing: boolean;
  syncDone: number;
  syncTotal: number;
  lastSyncAt: number | null;
  failedRecords: number;
  photos: PhotoProgress;
}

export const searchApi = {
  searchStatus: () => call<SearchStatus>("search_status"),
  searchRetry: () => call<SearchStatus>("search_retry"),
  onSearchStatus: (handler: (s: SearchStatus) => void) => subscribe<SearchStatus>("search://status", handler),
};
