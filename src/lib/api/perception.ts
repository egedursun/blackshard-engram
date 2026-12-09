import { call, subscribe } from "./core";
import type { MusicStatus } from "./generation";

export type PerceptionEngineStatus = MusicStatus;

export interface PerceptionStatus {
  engine: PerceptionEngineStatus;
  enabled: boolean;
}

export interface PerceptionInstallProgress {
  stage: "download" | "runtime" | "done";
  downloadedBytes: number;
  totalBytes: number;
}

export const perceptionApi = {
  perceptionStatus: () => call<PerceptionStatus>("perception_status"),
  perceptionInstall: () => call<PerceptionStatus>("perception_install"),
  perceptionSet: (enabled: boolean) => call<PerceptionStatus>("perception_set", { enabled }),
  perceptionRemove: () => call<PerceptionStatus>("perception_remove"),
  perceptionRetry: () => call<PerceptionStatus>("perception_retry"),
  onPerceptionChanged: (handler: (s: PerceptionStatus) => void) => subscribe<PerceptionStatus>("perception://changed", handler),
  onPerceptionInstallProgress: (handler: (p: PerceptionInstallProgress) => void) => subscribe<PerceptionInstallProgress>("perception://install-progress", handler),
};
