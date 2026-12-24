import { describe, expect, it, vi } from "vitest";

import config, { devProxy, NO_SERVER_NOTE, serverNote } from "../vite.config";

describe("the dev proxy", () => {
  it("points at a world server only when ENGRAM_WORLD_SERVER is set, and never at a default port", () => {
    expect(devProxy(undefined)).toBeUndefined();
    expect(devProxy("  ")).toBeUndefined();
    expect(devProxy("http://127.0.0.1:7741")).toEqual({ "/api": { target: "http://127.0.0.1:7741" }, "/ws": { target: "http://127.0.0.1:7741", ws: true } });
    const resolved = typeof config === "function" ? null : config;
    if (!process.env.ENGRAM_WORLD_SERVER) expect(resolved?.server?.proxy).toBeUndefined();
  });

  it("says in one line how to point it when nothing is set", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    (serverNote(undefined).configureServer as () => void)();
    (serverNote("http://127.0.0.1:7741").configureServer as () => void)();
    expect(warn.mock.calls).toEqual([[NO_SERVER_NOTE]]);
    expect(NO_SERVER_NOTE).toContain("ENGRAM_WORLD_SERVER=");
    warn.mockRestore();
  });
});
