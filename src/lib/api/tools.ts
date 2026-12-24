import { call, subscribe } from "./core";

export type ToolTransport = { type: "builtin" } | { type: "stdio"; command: string; args: string[]; cwd?: string | null } | { type: "http"; url: string };

export type ToolServerState = "idle" | "connecting" | "ready" | "error" | "auth" | "authorizing";

export interface ToolInfo {
  name: string;
  exposed: string;
  title: string | null;
  description: string;
  enabled: boolean;
  destructive: boolean;
  specterOff: boolean;
  specterReason?: SpecterReason | null;
}

export type SpecterReason = "workspace" | "screen" | "legacy" | "switch" | "speaker" | "trial" | "owner";

export interface ToolServer {
  id: string;
  name: string;
  builtin: boolean;
  enabled: boolean;
  transport: ToolTransport;
  envKeys: string[];
  headerKeys: string[];
  state: ToolServerState;
  error: string | null;
  tools: ToolInfo[];
  signedIn: boolean;
  inSpecters: boolean;
  hook: boolean;
  hookIssue?: string | null;
  hookLinked?: boolean;
  hookConnecting?: boolean;
  specterOff: boolean;
  specterReason?: SpecterReason | null;
}

export interface ToolSecretField {
  key: string;
  value: string | null;
}

export interface ToolServerInput {
  id?: string | null;
  name: string;
  transport: Exclude<ToolTransport, { type: "builtin" }>;
  env: ToolSecretField[];
  headers: ToolSecretField[];
}

export interface ToolTestResult {
  ok: boolean;
  needsAuth: boolean;
  error: string | null;
  tools: ToolInfo[];
}

export const toolApi = {
  toolsList: () => call<ToolServer[]>("tools_list"),
  toolsSave: (input: ToolServerInput) => call<ToolServer>("tools_save", { input }),
  toolsTest: (input: ToolServerInput) => call<ToolTestResult>("tools_test", { input }),
  toolsDelete: (id: string) => call<ToolServer[]>("tools_delete", { id }),
  toolsSetEnabled: (id: string, enabled: boolean) => call<ToolServer[]>("tools_set_enabled", { id, enabled }),
  toolsSetTool: (id: string, tool: string, enabled: boolean) => call<ToolServer[]>("tools_set_tool", { id, tool, enabled }),
  toolsSetInSpecters: (id: string, on: boolean) => call<ToolServer[]>("tools_set_in_specters", { id, on }),
  toolsSetHook: (id: string, on: boolean) => call<ToolServer[]>("tools_set_hook", { id, on }),
  toolsReconnect: (id: string) => call<ToolServer[]>("tools_reconnect", { id }),
  toolsLogin: (id: string) => call<string>("tools_login", { id }),
  toolsLoginCancel: (id: string) => call<ToolServer[]>("tools_login_cancel", { id }),
  toolsLogout: (id: string) => call<ToolServer[]>("tools_logout", { id }),
  onToolsChanged: (handler: () => void) => subscribe<unknown>("tools://changed", () => handler()),
};
