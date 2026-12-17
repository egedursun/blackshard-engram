import { call, subscribe, upload } from "./core";

export interface FaceStatus {
  ready: boolean;
  modelsReady: boolean;
  runtimeReady: boolean;
  installing: boolean;
  engineAvailable: boolean;
  downloadedBytes: number;
  expectedBytes: number;
  requiredBytes: number;
  freeBytes: number | null;
}

export interface FaceInstallProgress {
  stage: "download" | "extract" | "runtime" | "done";
  downloadedBytes: number;
  totalBytes: number;
  detail: string | null;
}

export interface FaceJobProgress {
  job: "avatar" | "expressions";
  stage: string;
  progress: number;
}

export interface FaceClone {
  sourceKind: "camera" | "upload" | "profile";
  generationMs: number;
  createdAt: number;
  packagePath: string;
  previewPath: string | null;
}

export interface TalkStatus {
  ready: boolean;
  msPerFrame: number | null;
  backend: string | null;
  recommended: boolean | null;
}

export interface TalkSample {
  path: string;
  durationMs: number;
  generationMs: number;
}

export const faceApi = {
  faceStatus: () => call<FaceStatus>("face_status"),
  faceInstall: () => call<FaceStatus>("face_install"),
  onFaceInstallProgress: (handler: (p: FaceInstallProgress) => void) => subscribe<FaceInstallProgress>("face://install-progress", handler),
  onFaceProgress: (handler: (p: FaceJobProgress) => void) => subscribe<FaceJobProgress>("face://progress", handler),
  getFaceClone: () => call<FaceClone | null>("get_face_clone"),
  createFaceClone: (bytes: Uint8Array, source: "camera" | "upload" | "profile") =>
    upload<FaceClone>("create_face_clone", () => bytes, { headers: { "x-source": source }, preview: { source } }),
  deleteFaceClone: () => call<void>("delete_face_clone"),
  cancelFace: () => call<void>("cancel_face"),
  talkStatus: () => call<TalkStatus>("talk_status"),
  talkSample: () => call<TalkSample>("talk_sample"),
  talkSampleCached: () => call<TalkSample | null>("talk_sample_cached"),
};
