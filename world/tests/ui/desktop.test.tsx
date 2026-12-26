import { act, fireEvent, screen } from "@testing-library/react";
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
    if (cmd === "screen_notify_permission") return "granted";
    if (cmd === "screen_admin") return null;
    return null;
  });
  return { calls, store, internals: { invoke } };
}

function memoryKeys(start: Record<number, string> = {}, place: Keys["place"] = "keychain"): Keys & { kept: Map<number, string> } {
  const kept = new Map(Object.entries(start).map(([k, v]) => [Number(k), v]));
  return {
    place,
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
    shell.notify!("Engram yazdı", "Merhaba");
    shell.askPermission!();
    expect(await shell.admin!()).toEqual({ "x-engram-world-admin": "tok" });
    await settle(1);
    expect(desktop.calls).toEqual([
      ["screen_key_store", { connection: 3, key: "bsk_key" }],
      ["screen_key_read", { connection: 3 }],
      ["screen_key_clear", { connection: 3 }],
      ["screen_key_read", { connection: 3 }],
      ["screen_notify", { title: "Engram yazdı", body: "Merhaba", conversation: null }],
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
      ["screen_notify", { title: "Engram", body: "Onay bekliyor: Komut çalıştırma", conversation: null }],
      ["screen_notify", { title: "Engram yazdı", body: "Aklıma sen geldin.", conversation: 2 }],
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

  it("forgets a kept key only when BlackShard revoked it at an address another key proved right", async () => {
    const keys = await refusedWith(401, "key_invalidated", "BlackShard bu anahtarı artık kabul etmiyor.");
    expect(keys.clear).toHaveBeenCalledWith(7);
    expect(keys.kept.size).toBe(0);
  });

  it.each([
    ["invalid_key", "Anahtar geçersiz."],
    ["key_expired", "Bu anahtarın süresi dolmuş."],
    ["key_other_profile", "Bu adresteki BlackShard anahtarı tanımıyor; adres artık başka bir profile ait olabilir."],
  ])("keeps the kept key on %s, since the address may be wrong or the key may be extended", async (code, words) => {
    const keys = await refusedWith(401, code, words);
    expect(keys.clear).not.toHaveBeenCalled();
    expect(keys.kept.get(7)).toBe("bsk_eski");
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

  it.each(["key_expired", "key_other_profile"])("signs out on %s mid-session but keeps the key and signs in again with it", async (code) => {
    const keys = memoryKeys({ 7: "bsk_kept" });
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ deps: { keys } });
    r.push(snapshot());
    r.push({ type: "world_state", world_id: 1, name: "", open: false, reason: text(code, "Anahtar kabul edilmedi.") });
    await settle();
    expect(r.$("[data-login-error]")!.textContent).toBe(code === "key_other_profile" ? "Bu adresteki BlackShard anahtarı tanımıyor; adres artık başka bir profile ait olabilir." : "Anahtar kabul edilmedi.");
    expect(keys.clear).not.toHaveBeenCalled();
    expect(keys.kept.get(7)).toBe("bsk_kept");
    r.api.login.mockResolvedValueOnce({ world_id: 1, connection_id: 7 });
    fireEvent.click(await screen.findByRole("button", { name: /Kayıtlı anahtarla yeniden gir/ }));
    await settle();
    expect(r.api.login).toHaveBeenLastCalledWith({ connection_id: 7, api_key: "bsk_kept" });
  });
});

describe("a key that ends mid-session", () => {
  const expired = () => text("key_expired", "Bu anahtarın süresi dolmuş.");
  const closing = { type: "world_state", world_id: 1, name: "", open: false };

  it.each([
    ["the browser", "session" as const, "Anahtar bu tarayıcı sekmesinde"],
    ["the desktop app", "keychain" as const, "Anahtar bu bilgisayarda, sistem anahtarlığında"],
  ])("shows why on the sign-in in %s when the socket closes before the queued notice is drawn", async (_, place, kept) => {
    const keys = memoryKeys({ 7: "bsk_kept" }, place);
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ deps: { keys }, manualFrames: true });
    r.runFrames();
    r.api.session.mockResolvedValue(false);
    r.push({ ...closing, reason: expired() });
    r.setSocket("closed");
    await settle();
    expect(r.c.state.phase).toBe("login");
    expect(r.$("[data-login-error]")!.textContent).toBe("Bu anahtarın süresi dolmuş.");
    expect(await screen.findByRole("button", { name: /Kayıtlı anahtarla yeniden gir/ })).not.toBeNull();
    expect(r.$("#login-error")!.textContent).not.toContain(kept);
    expect(r.$("[data-login-kept]")!.textContent).toContain(kept);
    expect(r.$("[data-login-fix]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nasıl düzeltirim?" }));
    expect(r.$("[data-login-fix]")!.textContent).toContain("“Kayıtlı anahtarla yeniden gir”e bas");
    expect(keys.kept.get(7)).toBe("bsk_kept");
  });

  it("keeps the reason when a refused call races the notice, and a later bare refusal never wipes it", async () => {
    const keys = memoryKeys({ 7: "bsk_kept" });
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ deps: { keys }, manualFrames: true });
    r.runFrames();
    r.push({ ...closing, reason: expired() });
    r.api.conversations.mockRejectedValue(new ApiError(401, text("not_signed_in", "Oturum açık değil.")));
    await act(async () => r.c.fail(new ApiError(401, text("not_signed_in", "Oturum açık değil."))));
    await settle();
    expect(r.$("[data-login-error]")!.textContent).toBe("Bu anahtarın süresi dolmuş.");
    await act(async () => r.c.fail(new ApiError(401, text("not_signed_in", "Oturum açık değil."))));
    r.runFrames();
    await settle();
    expect(r.$("[data-login-error]")!.textContent).toBe("Bu anahtarın süresi dolmuş.");
    expect(await screen.findByRole("button", { name: /Kayıtlı anahtarla yeniden gir/ })).not.toBeNull();
  });

  it("takes the reason from the server when the notice never arrived", async () => {
    const keys = memoryKeys({ 7: "bsk_kept" }, "session");
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ deps: { keys } });
    r.api.session.mockResolvedValue(text("key_other_profile", "Bu adresteki BlackShard anahtarı tanımıyor; adres artık başka bir profile ait olabilir."));
    r.setSocket("closed");
    await settle();
    expect(r.$("[data-login-error]")!.textContent).toBe("Bu adresteki BlackShard anahtarı tanımıyor; adres artık başka bir profile ait olabilir.");
    expect(r.$("[data-login-kept]")!.textContent).toContain("Anahtar bu tarayıcı sekmesinde");
    expect(r.$("[data-login-kept]")!.textContent).not.toContain("bilgisayarda saklı");
    fireEvent.click(screen.getByRole("button", { name: "Nasıl düzeltirim?" }));
    expect(r.$("[data-login-fix]")!.textContent).toContain("sunucu anahtarın kendi sakladığı kopyasını");
    expect(r.$("[data-login-compact]")).not.toBeNull();
    const card = r.$("#login-error")!.parentElement!;
    expect(card.firstElementChild!.id).toBe("login-error");
    expect(r.$("[data-key-note]")).toBeNull();
  });

  it("asks the server on a fresh start and shows its reason after a failed quiet sign-in", async () => {
    const r = await rig({ session: async () => text("key_expired", "Bu anahtarın süresi dolmuş.") });
    await settle();
    expect(r.c.state.phase).toBe("login");
    expect(r.$("[data-login-error]")!.textContent).toBe("Bu anahtarın süresi dolmuş.");
    fireEvent.click(screen.getByRole("button", { name: "Nasıl düzeltirim?" }));
    expect(r.$("[data-login-fix]")!.textContent).toContain("anahtarı yeniden yazıp gir");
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
    const probe = async (input: string, init?: RequestInit) => {
      plain.push(JSON.stringify(init?.headers ?? {}));
      void input;
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    expect(await httpApi(probe).setup()).toBeNull();
    expect(await httpApi(probe, "", async () => ({})).setup()).toBeNull();
    expect(plain).toEqual([]);
  });
});

describe("notifications that lead somewhere", () => {
  it("turn markdown into short plain text", async () => {
    const { plain, PLAIN_LIMIT } = await import("../../src/panel/plain");
    expect(plain("# Başlık\n\n**Kalın** ve _eğik_ bir [bağlantı](https://x.y) ile `kod`.\n\n- madde bir\n- madde iki\n\n```js\nconst a = 1;\n```\n> alıntı")).toBe(
      "Başlık Kalın ve eğik bir bağlantı ile kod. madde bir madde iki const a = 1; alıntı",
    );
    expect(plain("![resim](x.png) <b>html</b>")).toBe("resim html");
    expect(plain("shell_run ve __kalın__ ile _eğik_ web_search_tool")).toBe("shell_run ve kalın ile eğik web_search_tool");
    const long = plain("a ".repeat(400));
    expect([...long].length).toBe(PLAIN_LIMIT);
    expect(long.endsWith("\u2026")).toBe(true);
  });

  it("carry the conversation of a self-started message in plain text", async () => {
    const seen: [string, string, number | undefined][] = [];
    const r = await rig({ deps: { notify: (a, b, c) => seen.push([a, b, c]) } });
    r.push(snapshot());
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    try {
      r.push({ type: "message", ...msg({ message_id: 50, conversation_id: 2, text: "**Merhaba**, [bak](https://x.y)" }) });
    } finally {
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
    }
    expect(seen).toEqual([["Engram yazdı", "Merhaba, bak", 2]]);
  });

  it("say where to turn notifications back on for the computer the app runs on", async () => {
    const { platformOf, permissionWords, words: say } = await import("../../src/panel/desktop");
    const agents = [
      ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", "mac", "System Settings › Notifications", "Sistem Ayarları › Bildirimler"],
      ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0", "windows", "Settings › System › Notifications", "Ayarlar › Sistem › Bildirimler"],
      ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)", "linux", "notification settings", "bildirim ayarlarını"],
    ] as const;
    for (const [agent, platform, en, tr] of agents) {
      expect(platformOf(agent)).toBe(platform);
      const key = permissionWords(platform);
      expect(say("en", key).body).toContain(en);
      expect(say("tr", key).body).toContain(tr);
      expect(say("en", key).body).toContain("Engram World");
    }
    expect(say("en", permissionWords("windows")).body).not.toContain("System Settings");
  });

  it("report a denied permission and stay quiet otherwise", async () => {
    const { desktopPermission } = await import("../../src/panel/desktop");
    for (const [state, told] of [["denied", 1], ["granted", 0], ["default", 0], ["unknown", 0]] as const) {
      const denied = vi.fn();
      desktopPermission((async () => state) as unknown as Invoke, denied)();
      await settle(1);
      expect(denied).toHaveBeenCalledTimes(told);
    }
  });

  it("tell the desktop which world this screen shows, once per change", async () => {
    const { desktopWorld } = await import("../../src/panel/desktop");
    const { worldOf } = await import("../../src/panel/index");
    const calls: unknown[] = [];
    const world = desktopWorld((async (cmd: string, args?: unknown) => void calls.push([cmd, args])) as unknown as Invoke);
    world(3);
    world(3);
    world(null);
    world(4);
    await settle(1);
    expect(calls).toEqual([
      ["screen_world", { world: 3 }],
      ["screen_world", { world: null }],
      ["screen_world", { world: 4 }],
    ]);
    expect(worldOf({ seq: 1, server_time: 0, event: snapshot() } as never)).toBe(1);
    expect(worldOf({ seq: 1, server_time: 0, event: { type: "world_state", world_id: 5, name: "", open: true, reason: null } } as never)).toBe(5);
    expect(worldOf({ seq: 1, server_time: 0, event: { type: "chat_state", answering: null, queued: [] } } as never)).toBeUndefined();
  });

  it("tell the desktop the screen's language, so menus and notifications match it", async () => {
    const { desktopLanguage } = await import("../../src/panel/desktop");
    const { wireShell } = await import("../../src/panel/index");
    const calls: unknown[] = [];
    const language = desktopLanguage((async (cmd: string, args?: unknown) => void calls.push([cmd, args])) as unknown as Invoke);
    const r = await rig();
    const stop = wireShell(window, { controller: r.c } as never, undefined, language);
    r.c.setLang("en");
    r.c.setLang("en");
    await settle(1);
    expect(calls).toEqual([
      ["screen_language", { lang: "tr" }],
      ["screen_language", { lang: "en" }],
    ]);
    stop();
  });

  it("open the asked conversation from the address or from the desktop, once signed in", async () => {
    const { wireShell } = await import("../../src/panel/index");
    const { OPEN_EVENT } = await import("../../src/panel/desktop");
    const r = await rig({ signed: false });
    const select = vi.spyOn(r.c, "select");
    const worlds: (number | null)[] = [];
    const stop = wireShell(window, r.mounted, (w) => worlds.push(w));
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { conversation: 2 } }));
    expect(select).not.toHaveBeenCalled();
    r.c.emit();
    expect(worlds.at(-1)).toBeNull();
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_dogru" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(select).toHaveBeenCalledWith(2);
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { conversation: 0 } }));
    expect(select).toHaveBeenCalledTimes(1);
    stop();
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { conversation: 1 } }));
    expect(select).toHaveBeenCalledTimes(1);
  });

  it("read an asked conversation from the page address", async () => {
    const { openRequests } = await import("../../src/panel/desktop");
    const opened: number[] = [];
    const fake = { location: { search: "?conversation=7" }, addEventListener: () => {}, removeEventListener: () => {} } as unknown as Window;
    openRequests(fake, (id) => opened.push(id));
    expect(opened).toEqual([7]);
  });
});

describe("keys follow connections and sign-out", () => {
  it("forget the key of a deleted connection, but not when the deletion fails", async () => {
    const { withKeyCleanup } = await import("../../src/panel/desktop");
    const keys = memoryKeys({ 3: "bsk_a", 4: "bsk_b" });
    const base = { removeConnection: vi.fn(async (id: number) => { if (id === 4) throw new Error("no"); }) } as unknown as import("../../src/panel/client").Api;
    const api = withKeyCleanup(base, keys);
    await api.removeConnection(3);
    await expect(api.removeConnection(4)).rejects.toThrow();
    expect([...keys.kept.keys()]).toEqual([4]);
  });

  it("forget the kept key and the remembered connection on sign-out", async () => {
    const { forgetKept } = await import("../../src/panel/desktop");
    const keys = memoryKeys({ 7: "bsk_kept" });
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    await forgetKept(window, keys);
    expect(keys.kept.size).toBe(0);
    expect(localStorage.getItem(LAST_CONNECTION_KEY)).toBeNull();
    await forgetKept(window, keys);
  });

  it("say when the keychain refuses a key", async () => {
    const keys = memoryKeys();
    keys.store = vi.fn(async () => {
      throw new Error("locked");
    });
    const notKept = vi.fn();
    const r = await rig({ signed: false, deps: { keys, onKeyNotKept: notKept } });
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_dogru" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(notKept).toHaveBeenCalledTimes(1);
    expect(r.c.state.phase).toBe("open");
  });
  it("say when a kept key cannot be read or removed", async () => {
    const { withKeyCleanup, forgetKept, words: say } = await import("../../src/panel/desktop");
    const keys = memoryKeys({ 7: "bsk_kept" });
    keys.read = vi.fn(async () => {
      throw new Error("locked");
    });
    keys.clear = vi.fn(async () => {
      throw new Error("locked");
    });
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const trouble = vi.fn();
    const r = await rig({ signed: false, deps: { keys, onKeyTrouble: trouble } });
    expect(trouble).toHaveBeenCalledWith("keyNotRead");
    expect(r.$("[data-login]")).not.toBeNull();
    const cleared = vi.fn();
    const base = { removeConnection: vi.fn(async () => {}) } as unknown as import("../../src/panel/client").Api;
    await withKeyCleanup(base, keys, cleared).removeConnection(7);
    await forgetKept(window, keys, cleared);
    expect(cleared.mock.calls).toEqual([["keyNotCleared"], ["keyNotCleared"]]);
    for (const lang of ["tr", "en"] as const) {
      expect(say(lang, "keyNotRead").title).not.toBe("");
      expect(say(lang, "keyNotCleared").body).not.toBe("");
    }
  });
});
