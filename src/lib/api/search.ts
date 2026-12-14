import { call, subscribe } from "./core";
import type { DownloadProgress } from "./entries";

export type SearchPhase = "idle" | "unsupported" | "installing" | "starting" | "ready" | "failed";

export interface SearchIndexStats {
  answers: number;
  memories: number;
  writings: number;
  experiences?: number;
  chunks: number;
  tokens: number;
  tagged: number;
  tagging: boolean;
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

export type MediaPhase = "off" | "indexing" | "waiting" | "ready" | "failed";

export type MediaStage = "visual" | "audio" | "video_features" | "audio_features";

export interface MediaIndexStats {
  files: number;
  described: number;
  failed: number;
  captions: number;
}

export interface MediaProgress {
  phase: MediaPhase;
  stage: MediaStage | null;
  done: number;
  total: number;
  current: number;
  stats: MediaIndexStats | null;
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
  rebuiltAt: number | null;
  photos: PhotoProgress;
  media: MediaProgress;
}

export interface VisionStatus {
  supported: boolean;
  ready: boolean;
  downloadedBytes: number;
  expectedBytes: number;
  downloading: boolean;
  paused: boolean;
  requiredBytes: number;
  freeBytes: number | null;
}

export const searchApi = {
  visionStatus: () => call<VisionStatus>("vision_status"),
  visionInstall: () => call<VisionStatus>("vision_install"),
  onVisionProgress: (handler: (p: DownloadProgress) => void) => subscribe<DownloadProgress>("vision://download-progress", handler),
  searchStatus: () => call<SearchStatus>("search_status"),
  searchRetry: () => call<SearchStatus>("search_retry"),
  onSearchStatus: (handler: (s: SearchStatus) => void) => subscribe<SearchStatus>("search://status", handler),
};
