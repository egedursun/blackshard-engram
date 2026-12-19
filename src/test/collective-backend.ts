import { mockIPC } from "@tauri-apps/api/mocks";
import { vi } from "vitest";
import { emit } from "@tauri-apps/api/event";

import type { Profile } from "@/lib/api";

export const PROFILE_ID = "0".repeat(32);

export type Handler = (args: Record<string, unknown> | undefined) => unknown;

export interface Backend {
  calls: { cmd: string; args: Record<string, unknown> | undefined }[];
  on: (cmd: string, handler: Handler | unknown) => void;
  called: (cmd: string) => Record<string, unknown>[];
}

export async function collectiveBackend(extra: Record<string, Handler | unknown> = {}, search = ""): Promise<Backend> {
  window.history.replaceState(null, "", `/${search ? `?${search}` : ""}`);
  vi.resetModules();
  const { collectivePreview, NOT_COLLECTIVE } = await import("@/lib/preview-collective");
  const { mobilePreview, NOT_MOBILE } = await import("@/lib/preview-mobile");
  const handlers = new Map<string, Handler>();
  const on = (cmd: string, handler: Handler | unknown) => handlers.set(cmd, typeof handler === "function" ? (handler as Handler) : () => handler);
  for (const [cmd, handler] of Object.entries(extra)) on(cmd, handler);
  const calls: Backend["calls"] = [];
  const adopt = (name: string): Profile => ({ id: "1".repeat(32), displayName: name }) as unknown as Profile;
  mockIPC(
    async (cmd, args) => {
      const payload = args as Record<string, unknown> | undefined;
      calls.push({ cmd, args: payload });
      const handler = handlers.get(cmd);
      if (handler) return handler(payload);
      const answer = await collectivePreview(cmd, payload, (event, data) => void emit(event, data), () => PROFILE_ID, adopt);
      if (answer !== NOT_COLLECTIVE) return answer;
      const phone = mobilePreview(cmd, payload);
      if (phone !== NOT_MOBILE) return phone;
      throw new Error(`no test handler for command "${cmd}"`);
    },
    { shouldMockEvents: true },
  );
  return { calls, on, called: (cmd) => calls.filter((c) => c.cmd === cmd).map((c) => c.args ?? {}) };
}

if (typeof Element !== "undefined") Element.prototype.scrollTo ??= function scrollTo() {};
