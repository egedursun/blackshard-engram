import { call, subscribe } from "./core";

export interface ImageStatus {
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
  accelerator: "mps" | "cuda" | "cpu" | string;
}

export interface GenerationStatus {
  image: ImageStatus;
  imageEnabled: boolean;
}

export interface ImageInstallProgress {
  stage: "download" | "runtime" | "done";
  downloadedBytes: number;
  totalBytes: number;
}

export interface DrawProgress {
  job: string;
  stage: string;
  progress: number;
}

export const generationApi = {
  generationStatus: () => call<GenerationStatus>("generation_status"),
  generationImageInstall: () => call<GenerationStatus>("generation_image_install"),
  generationImageSet: (enabled: boolean) => call<GenerationStatus>("generation_image_set", { enabled }),
  generationImageRemove: () => call<GenerationStatus>("generation_image_remove"),
  onGenerationChanged: (handler: (s: GenerationStatus) => void) => subscribe<GenerationStatus>("generation://changed", handler),
  onImageInstallProgress: (handler: (p: ImageInstallProgress) => void) => subscribe<ImageInstallProgress>("image://install-progress", handler),
  onDrawProgress: (handler: (p: DrawProgress) => void) => subscribe<DrawProgress>("image://progress", handler),
};
