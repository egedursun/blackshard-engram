import { call, subscribe, upload } from "./core";

export interface BodyStatus {
  supported: boolean;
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

export interface BodyInstallProgress {
  stage: "download" | "runtime" | "done";
  downloadedBytes: number;
  totalBytes: number;
}

export interface BodyJobProgress {
  stage: string;
  progress: number;
}

export interface BodyClone {
  heightCm: number;
  weightKg: number | null;
  coverage: number;
  generationMs: number;
  createdAt: number;
  modelPath: string;
  photosChanged: boolean;
}

export const bodyApi = {
  bodyStatus: () => call<BodyStatus>("body_status"),
  bodyInstall: () => call<BodyStatus>("body_install"),
  onBodyInstallProgress: (handler: (p: BodyInstallProgress) => void) => subscribe<BodyInstallProgress>("body://install-progress", handler),
  onBodyProgress: (handler: (p: BodyJobProgress) => void) => subscribe<BodyJobProgress>("body://progress", handler),
  bodyPhotos: () => call<(string | null)[]>("body_photos"),
  saveBodyPhoto: (slot: number, bytes: Uint8Array) => upload<string>("save_body_photo", () => bytes, { headers: { "x-slot": String(slot) }, preview: { slot } }),
  deleteBodyPhoto: (slot: number) => call<void>("delete_body_photo", { slot }),
  getBodyClone: () => call<BodyClone | null>("get_body_clone"),
  createBodyClone: (heightCm: number, weightKg: number | null) => call<BodyClone>("create_body_clone", { heightCm, weightKg }),
  deleteBodyClone: () => call<void>("delete_body_clone"),
  cancelBody: () => call<void>("cancel_body"),
};
