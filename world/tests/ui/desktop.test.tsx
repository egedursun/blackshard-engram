import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { httpApi } from "../../src/panel/client";
import {
  LAST_CONNECTION_KEY,
  SESSION_KEY_PREFIX,
  desktopBridge,
  desktopNotify,
  desktopPermission,
  sessionKeys,
  shellFor,
  type Invoke,
  type Keys,
} from "../../src/panel/desktop";
import { ApiError, msg, rig, settle, snapshot, text } from "./rig";

type Call = [string, Record<string, unknown> | undefined];

function fakeDesktop(answers: Record<string, (args?: Record<string, unknown>) => unknown> = {}) {
  const calls: Call[] = [];
  const store = new Map<number, string>();
  const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    calls.push([cmd, args]);
    if (answers[cmd]) return answers[cmd](args);
    if (cmd === "screen_key_read") return store.get(args!.connection as number) ?? null;
    if (cmd === "screen_key_store") store.set(args!.connection as number, args!.key as string);
    if (cmd === "screen_key_clear") store.delete(args!.connection as number);
    if (cmd === "screen_notify_permission") return true;
    if (cmd === "screen_admin") return null;
    return null;
  });
  return { calls, store, internals: { invoke } };
}

function memoryKeys(start: Record<number, string> = {}): Keys & { kept: Map<number, string> } {
  const kept = new Map(Object.entries(start).map(([k, v]) => [Number(k), v]));
  return {
    kept,
    read: vi.fn(async (c: number) => kept.get(c) ?? null),
    store: vi.fn(async (c: number, k: string) => void kept.set(c, k)),
    clear: vi.fn(async (c: number) => void kept.delete(c)),
  };
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  localStorage.clear();
  sessionStorage.clear();
});

describe("the desktop shell", () => {
  it("uses the app's keychain, notifications and admin token when the page runs in the desktop window", async () => {
    const desktop = fakeDesktop({ screen_admin: () => ({ header: "x-engram-world-admin", token: "tok" }) });
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = desktop.internals;
    const shell = shellFor(window);
    await shell.keys.store(3, "bsk_key");
    expect(await shell.keys.read(3)).toBe("bsk_key");
    await shell.keys.clear(3);
    expect(await shell.keys.read(3)).toBeNull();
    shell.notify!("Ajan yazdı", "Merhaba");
    shell.askPermission!();
    expect(await shell.admin!()).toEqual({ "x-engram-world-admin": "tok" });
    await settle(1);
    expect(desktop.calls).toEqual([
      ["screen_key_store", { connection: 3, key: "bsk_key" }],
      ["screen_key_read", { connection: 3 }],
      ["screen_key_clear", { connection: 3 }],
      ["screen_key_read", { connection: 3 }],
      ["screen_notify", { title: "Ajan yazdı", body: "Merhaba" }],
      ["screen_notify_permission", undefined],
      ["screen_admin", undefined],
    ]);
    expect(sessionStorage.length).toBe(0);
  });

  it("keeps the key only for the browser session and leaves notifications to the browser", async () => {
    const shell = shellFor(window);
    expect(desktopBridge(window)).toBeNull();
    expect(shell.notify).toBeUndefined();
    expect(shell.askPermission).toBeUndefined();
    expect(shell.admin).toBeUndefined();
    await shell.keys.store(4, "bsk_browser");
    expect(sessionStorage.getItem(`${SESSION_KEY_PREFIX}4`)).toBe("bsk_browser");
    expect(localStorage.length).toBe(0);
    expect(await shell.keys.read(4)).toBe("bsk_browser");
    await shell.keys.clear(4);
    expect(sessionStorage.length).toBe(0);
    const broken = sessionKeys(() => undefined);
    expect(await broken.read(4)).toBeNull();
  });

  it("does not throw when the desktop refuses a notification", async () => {
    const invoke = vi.fn(async () => {
      throw new Error("denied");
    }) as unknown as Invoke;
    desktopNotify(invoke)("a", "b");
    desktopPermission(invoke)();
    await settle(1);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("routes the hidden screen's notifications through the desktop and asks permission once", async () => {
    const desktop = fakeDesktop();
    const invoke = desktopBridge({ __TAURI_INTERNALS__: desktop.internals } as unknown as Window)!;
    const r = await rig({ deps: { notify: desktopNotify(invoke), askPermission: desktopPermission(invoke) } });
    r.push(snapshot());
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    try {
      r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
      r.push({ type: "message", ...msg({ message_id: 40, conversation_id: 2, text: "Aklıma sen geldin." }) });
    } finally {
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
    }
    r.push({ type: "message", ...msg({ message_id: 41, conversation_id: 2, text: "Görünürken bildirim yok." }) });
    r.c.setDraft("merhaba");
    r.c.send(false);
    r.c.setDraft("yine");
    r.c.send(false);
    await settle(1);
    expect(desktop.calls).toEqual([
      ["screen_notify", { title: "Engram World", body: "Onay bekliyor: Komut çalıştırma (shell_run)" }],
      ["screen_notify", { title: "Ajan yazdı", body: "Aklıma sen geldin." }],
      ["screen_notify_permission", undefined],
    ]);
  });
});

describe("signing in quietly", () => {
  it("keeps the key after a sign-in and uses it on the next start", async () => {
    const keys = memoryKeys();
    const r = await rig({ signed: false, deps: { keys } });
    expect(r.$("[data-login]")).not.toBeNull();
    fireEvent.change(r.$("#login-key")!, { target: { value: " bsk_dogru " } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(keys.kept.get(7)).toBe("bsk_dogru");
    expect(localStorage.getItem(LAST_CONNECTION_KEY)).toBe("7");
    const next = await rig({ signed: false, deps: { keys } });
    expect(next.api.login).toHaveBeenCalledWith({ connection_id: 7, api_key: "bsk_dogru" });
    expect(next.$("[data-login]")).toBeNull();
    expect(next.c.state.phase).toBe("open");
  });

  it("shows the sign-in when nothing is kept, without trying a key", async () => {
    const keys = memoryKeys();
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ signed: false, deps: { keys } });
    expect(keys.read).toHaveBeenCalledWith(7);
    expect(r.api.login).not.toHaveBeenCalled();
    expect(r.$("[data-login]")).not.toBeNull();
  });

  async function refusedWith(status: number, code: string, words: string) {
    const keys = memoryKeys({ 7: "bsk_eski" });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const read = keys.read;
    keys.read = vi.fn(async (c: number) => {
      await gate;
      return read(c);
    });
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ signed: false, deps: { keys } });
    r.api.login.mockRejectedValueOnce(new ApiError(status, text(code, words)));
    open();
    await settle();
    expect(r.api.login).toHaveBeenCalledWith({ connection_id: 7, api_key: "bsk_eski" });
    expect(r.$("[data-login]")).not.toBeNull();
    expect(r.$("[data-login-error]")!.textContent).toBe(words);
    return keys;
  }

  it("forgets a kept key the server refuses and says why", async () => {
    const keys = await refusedWith(401, "invalid_key", "Anahtar geçersiz.");
    expect(keys.clear).toHaveBeenCalledWith(7);
    expect(keys.kept.size).toBe(0);
  });

  it("keeps the kept key when BlackShard is only unreachable", async () => {
    const keys = await refusedWith(503, "unreachable", "BlackShard'a ulaşılamadı.");
    expect(keys.clear).not.toHaveBeenCalled();
    expect(keys.kept.get(7)).toBe("bsk_eski");
  });

  it("forgets the key when the server drops it", async () => {
    const keys = memoryKeys({ 7: "bsk_kept" });
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ deps: { keys } });
    r.push(snapshot());
    r.push({ type: "world_state", world_id: 1, name: "", open: false, reason: text("key_invalidated", "Anahtar artık geçersiz.") });
    await settle();
    expect(keys.clear).toHaveBeenCalledWith(7);
    expect(keys.kept.size).toBe(0);
    expect(r.$("[data-login-error]")!.textContent).toBe("Anahtar artık geçersiz.");
  });
});

describe("the admin token", () => {
  it("goes only with the setup calls", async () => {
    const seen: [string, Record<string, string>][] = [];
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
      seen.push([input, { ...((init?.headers as Record<string, string>) ?? {}) }]);
      return new Response(JSON.stringify({ connections: [] }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const api = httpApi(fetcher, "", async () => ({ "x-engram-world-admin": "tok" }));
    await api.setup();
    await api.addConnection({ name: "Ev", base_url: "http://127.0.0.1:7731" } as never);
    await api.checks(3);
    await api.settings();
    await api.conversations({});
    expect(seen.map(([path, headers]) => [path, headers["x-engram-world-admin"] ?? null])).toEqual([
      ["/api/setup", "tok"],
      ["/api/setup/connections", "tok"],
      ["/api/setup/connections/3/checks", "tok"],
      ["/api/settings", null],
      ["/api/conversations?", null],
    ]);
    expect(seen[1][1]["content-type"]).toBe("application/json");
    const plain: string[] = [];
    await httpApi(async (input, init) => {
      plain.push(JSON.stringify(init?.headers ?? {}));
      void input;
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }).setup();
    expect(plain).toEqual(["{}"]);
  });
});
