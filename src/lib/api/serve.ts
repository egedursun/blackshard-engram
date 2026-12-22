import { call, subscribe } from "./core";

export type ServeMcpMode = "persona" | "narrator";

export interface ServeConfig {
  enabled: boolean;
  port: number;
  lan: boolean;
  openai: boolean;
  mcp: boolean;
  mcpMode: ServeMcpMode;
}

export interface ServeKeyLimits {
  rateLimit: number | null;
  expiresAt: number | null;
}

export interface ServeKey extends ServeKeyLimits {
  id: string;
  name: string;
  hint: string;
  createdAt: number;
  lastUsedAt: number | null;
  speaker: string | null;
  personId: string | null;
  keep: boolean;
}

export interface ServeCreatedKey {
  key: ServeKey;
  secret: string;
}

export type ServeBlocker = "signed_out" | "subscription" | "no_api_model";

export interface ServeStatus {
  config: ServeConfig;
  running: boolean;
  address: string | null;
  lanAddress: string | null;
  mcpAddress: string | null;
  lanMcpAddress: string | null;
  executable: string | null;
  persona: string | null;
  model: string;
  blocker: ServeBlocker | null;
  error: string | null;
  requests: number;
  active: number;
  lastRequestAt: number | null;
  keys: ServeKey[];
}

export const serveApi = {
  serveStatus: () => call<ServeStatus>("serve_status"),
  serveConfigure: (config: ServeConfig) => call<ServeStatus>("serve_configure", { config }),
  serveKeyCreate: (name: string, limits: ServeKeyLimits) => call<ServeCreatedKey>("serve_key_create", { name, limits }),
  serveKeyUpdate: (id: string, limits: ServeKeyLimits) => call<ServeKey>("serve_key_update", { id, limits }),
  serveKeyRevoke: (id: string) => call<ServeKey[]>("serve_key_revoke", { id }),
  serveKeyForgetSpeaker: (id: string) => call<ServeKey[]>("serve_key_forget_speaker", { id }),
  serveKeySetPerson: (id: string, personId: string | null) => call<ServeKey>("serve_key_set_person", { id, personId }),
  serveKeySetKeep: (id: string, keep: boolean) => call<ServeKey>("serve_key_set_keep", { id, keep }),
  onServeStatus: (handler: () => void) => subscribe<unknown>("serve://status", () => handler()),
};
