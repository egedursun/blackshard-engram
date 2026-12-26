import { call, subscribe } from "./core";

export type UpdatePhase = "idle" | "off" | "checking" | "current" | "available" | "downloading" | "ready" | "installing" | "failed";
export type UpdateFailure = "offline" | "server" | "signature" | "disk" | "install" | "address";
export type UpdateJob = "engrave" | "download" | "clone" | "import" | "generation" | "dna" | "sync";
export type UpdateManaged = "official" | "organization" | "off" | "unconfigured";

export interface UpdateStatus {
  current: string;
  phase: UpdatePhase;
  managed: UpdateManaged;
  selfUpdate: boolean;
  version: string | null;
  notes: string | null;
  page: string | null;
  downloaded: number;
  total: number | null;
  lastCheck: number | null;
  failure: UpdateFailure | null;
  asked: boolean;
  deferred: boolean;
  waiting: UpdateJob | null;
  installWhenReady: boolean;
}

export const updatesApi = {
  updatesStatus: () => call<UpdateStatus>("updates_status"),
  updatesCheck: () => call<UpdateStatus>("updates_check"),
  updatesInstall: () => call<UpdateStatus>("updates_install"),
  updatesLater: () => call<UpdateStatus>("updates_later"),
  logsReveal: () => call<void>("logs_reveal"),
  onUpdatesStatus: (handler: (status: UpdateStatus) => void) => subscribe<UpdateStatus>("updates://status", handler),
};
