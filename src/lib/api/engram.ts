import { call, subscribe, upload } from "./core";
import { downloadPath, onPhone, pickAndStage } from "./phone-files";
import type { Profile } from "./profiles";

export interface SwitchedOff {
  specters: boolean;
  server: boolean;
  keys: number;
  computer: boolean;
  servers: number;
  triggers: number;
  rules: number;
}

export interface BrainStats {
  answered: Record<string, number>;
  experienceWords: number;
  writingWords: number;
  memories: number;
  photos: number;
  videos: number;
  audios: number;
  people: number;
  anecdotes: number;
  voice: boolean;
  face: boolean;
  body: boolean;
  dna: boolean;
  lastExport: number | null;
}

export interface EngramStats {
  answers: number;
  memories: number;
  writings: number;
  experiences: number;
  photos: number;
  chats: number;
  people?: number;
  anecdotes?: number;
  videos?: number;
  audios?: number;
  voice: boolean;
  face: boolean;
  body?: boolean;
  dna?: number;
  bytes: number;
  files: number;
}

export interface EngramEstimate {
  bytes: number;
  files: number;
  lastExport: number | null;
}

export interface EngramPreview {
  name: string;
  birthDate: string | null;
  exportedAt: number;
  appVersion: string;
  stats: EngramStats;
  fileBytes: number;
}

export interface EngramProgress {
  op: "export" | "import";
  phase: "prepare" | "write" | "read" | "finish";
  done: number;
  total: number;
}

function saveLocally(bytes: Uint8Array, name: string): string {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export const engramApi = {
  brainStats: () => call<BrainStats>("brain_stats"),
  saveBrainCard: (bytes: Uint8Array, name: string) =>
    onPhone()
      ? Promise.resolve(saveLocally(bytes, name))
      : upload<string | null>("brain_card_save", () => bytes, {
      headers: { "x-name": encodeURIComponent(name) },
      preview: async () => saveLocally(bytes, name),
    }),
  onBrainChanged: (handler: () => void) => subscribe<null>("brain://changed", () => handler()),
  onExternalChange: (handler: () => void) => subscribe<null>("data://external", () => handler()),
  engramEstimate: () => call<EngramEstimate>("engram_estimate"),
  engramVerify: (password: string, filePassword: string) => call<void>("engram_verify", { password, filePassword }),
  engramPickSave: (suggested: string) => call<string | null>("engram_pick_save", { suggested }),
  engramPickOpen: async () => (onPhone() ? ((await pickAndStage({ accept: ".blackshard" }))[0] ?? null) : call<string | null>("engram_pick_open")),
  engramExport: async (path: string, password: string, filePassword: string, includeAfter = false) => {
    await call<void>("engram_export", { path, password, filePassword, includeAfter });
    if (onPhone()) await downloadPath(path);
  },
  engramInspect: (path: string, password: string) => call<EngramPreview>("engram_inspect", { path, password }),
  engramImport: (path: string, password: string) => call<Profile>("engram_import", { path, password }),
  engramCancel: () => call<void>("engram_cancel"),
  engramReveal: (path: string) => call<void>("engram_reveal", { path }),
  engramSwitchedOff: () => call<SwitchedOff | null>("engram_switched_off"),
  engramSwitchedOffSeen: () => call<void>("engram_switched_off_seen"),
  onEngramProgress: (handler: (p: EngramProgress) => void) => subscribe<EngramProgress>("engram://progress", handler),
};
