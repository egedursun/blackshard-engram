import { call, subscribe } from "./core";
import type { StyleProgress } from "./style";

export type EngravePhase = "idle" | "running" | "paused" | "done";

export interface EngraveCard {
  version: number;
  lang: string;
  createdAt: number;
  startedAt: number;
  provider: string;
  model: string;
  records: number;
  sections: number;
  fields: number;
  filled: number;
}

export interface EngraveStatus {
  phase: EngravePhase;
  done: number;
  total: number;
  error: string | null;
  startedAt: number | null;
  card: EngraveCard | null;
  pending: number;
  threshold: number;
  stale: boolean;
  languageChanged: boolean;
  taggingReady: boolean;
  main: boolean;
  specters: { id: string; done: number; total: number }[];
  missingCards: string[];
  style: StyleProgress | null;
  styling?: boolean;
  styleError?: string | null;
}

export const engraveApi = {
  engraveStatus: () => call<EngraveStatus>("engrave_status"),
  engraveStart: () => call<EngraveStatus>("engrave_start"),
  engraveResume: () => call<EngraveStatus>("engrave_resume"),
  engraveCancel: () => call<EngraveStatus>("engrave_cancel"),
  onEngraveStatus: (handler: (s: EngraveStatus) => void) => subscribe<EngraveStatus>("engrave://status", handler),
};
