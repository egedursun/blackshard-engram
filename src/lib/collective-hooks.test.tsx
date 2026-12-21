import { act, renderHook, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { connectRemote } from "@/lib/api/core";
import { downloadPath, onPhone, pickAndStage, pickFiles, stageFiles } from "@/lib/api/phone-files";
import { useChatSpecters } from "@/lib/use-chat-specters";
import { useServe } from "@/lib/use-serve";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

const key = (id: string, name = "Laptop") => ({ id, name, prefix: "bsk_abcd", createdAt: 1, lastUsedAt: null, expiresAt: null, rateLimit: null, speaker: null, personId: null });
const status = (keys: unknown[]) => ({ config: { enabled: true, port: 7911, lan: false, openai: true, mcp: true, mcpMode: "persona" }, running: true, address: "http://127.0.0.1:7911/v1", keys });

beforeEach(() => setDeviceLanguage("en"));
afterEach(() => connectRemote(null as never));

describe("the API server hook", () => {
  test("it reads the status, follows status events and keeps the key list in step", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let reads = 0;
    onCommands({
      serve_status: () => {
        reads += 1;
        if (reads === 2) throw { code: "io", message: "server busy" };
        return status([key("k1")]);
      },
      serve_configure: (args: unknown) => ({ ...status([]), config: (args as { config: unknown }).config }),
      serve_key_create: { key: key("k2", "Phone"), secret: "bsk_secret" },
      serve_key_update: key("k1", "Laptop"),
      serve_key_revoke: [key("k2", "Phone")],
      serve_key_forget_speaker: [],
      serve_key_set_person: { ...key("k2", "Phone"), personId: "p1" },
    });
    const { result } = renderHook(() => useServe());
    await waitFor(() => expect(result.current.status?.keys).toHaveLength(1));
    await act(async () => {
      await emit("serve://status", null);
      await emit("serve://status", null);
      await vi.advanceTimersByTimeAsync(200);
    });
    await waitFor(() => expect(result.current.error).toBe("server busy"));
    expect(reads).toBe(2);
    const created = await act(() => result.current.createKey("Phone", { expiresAt: null, rateLimit: 30 } as never));
    expect(created.secret).toBe("bsk_secret");
    expect(result.current.error).toBeNull();
    await act(() => result.current.updateKey("k1", { expiresAt: 5, rateLimit: null } as never));
    await act(() => result.current.revokeKey("k1"));
    expect(result.current.status?.keys.map((k) => k.id)).toEqual(["k2"]);
    await act(() => result.current.setPerson("k2", "p1"));
    expect(result.current.status?.keys[0].personId).toBe("p1");
    expect(commandCalls("serve_key_set_person")[0].args).toEqual({ id: "k2", personId: "p1" });
    await act(() => result.current.forgetSpeaker("k2"));
    expect(result.current.status?.keys).toEqual([]);
    const next = await act(() => result.current.configure({ enabled: false } as never));
    expect(next.config).toEqual({ enabled: false });
    expect(commandCalls("serve_key_update")[0].args).toEqual({ id: "k1", limits: { expiresAt: 5, rateLimit: null } });
    vi.useRealTimers();
  });
});

describe("files on the phone", () => {
  test("on the desktop nothing is staged; on the phone files go through the link", async () => {
    expect(onPhone()).toBe(false);
    expect(await stageFiles([new File(["x"], "a.txt")])).toEqual([]);
    const stage = vi.fn(async (_file: Blob, name: string) => `/staging/${name}`);
    connectRemote({ call: vi.fn(), upload: vi.fn(), subscribe: vi.fn(), fileUrl: (p: string) => `https://phone/__file/${encodeURIComponent(p)}`, stage } as never);
    expect(onPhone()).toBe(true);
    expect(await stageFiles([new File(["x"], "a.txt"), new File(["y"], "b.dna")])).toEqual(["/staging/a.txt", "/staging/b.dna"]);
  });

  test("picking resolves with the chosen files or nothing when cancelled", async () => {
    const clicks = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
      if (this.accept === ".dna") {
        Object.defineProperty(this, "files", { value: [new File(["A"], "x.dna")] });
        this.dispatchEvent(new Event("change"));
      } else this.dispatchEvent(new Event("cancel"));
    });
    const files = await pickFiles({ accept: ".dna", multiple: true });
    expect(files.map((f) => f.name)).toEqual(["x.dna"]);
    expect(await pickFiles()).toEqual([]);
    expect(document.querySelector("input[type=file]")).toBeNull();
    connectRemote({ stage: async (_f: Blob, name: string) => `/s/${name}`, fileUrl: () => "" } as never);
    expect(await pickAndStage({ accept: ".dna" })).toEqual(["/s/x.dna"]);
    expect(clicks).toHaveBeenCalledTimes(3);
  });

  test("a desktop file downloads to the phone under its own name", async () => {
    connectRemote({ fileUrl: (p: string) => `https://phone/__file/${encodeURIComponent(p)}` } as never);
    const fetch = vi.fn(async () => ({ ok: true, blob: async () => new Blob(["data"]) }));
    vi.stubGlobal("fetch", fetch);
    URL.createObjectURL = vi.fn(() => "blob:1");
    URL.revokeObjectURL = vi.fn();
    const anchors: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      anchors.push(this.download);
    });
    expect(await downloadPath(null)).toBeNull();
    expect(await downloadPath("/Users/d/exports/Deniz.blackshard")).toBe("/Users/d/exports/Deniz.blackshard");
    expect(anchors).toEqual(["Deniz.blackshard"]);
    expect(fetch).toHaveBeenCalledWith("https://phone/__file/%2FUsers%2Fd%2Fexports%2FDeniz.blackshard");
    fetch.mockResolvedValueOnce({ ok: false, status: 404 } as never);
    await expect(downloadPath("/x")).rejects.toThrow("404");
  });
});

describe("Specters in chat settings", () => {
  test("options name each Specter, mark the ones whose card is written and follow settings changes", async () => {
    let custom = "Kitap kulübü";
    onCommand("specters_get", () => ({ paused: false, maxCustom: 16, maxNameChars: 40, priceStepMicro: 10_000, workspaceSupported: true, specters: [
      { id: "legacy", kind: "legacy", name: null, description: null, fields: [], mode: null, on: true, priceMicro: 0, everyone: false, people: [], workspace: true, card: true },
      { id: "c".repeat(32), kind: "custom", name: custom, description: "x", fields: [1], mode: "soft", on: false, priceMicro: 0, everyone: false, people: [], workspace: false, card: false },
    ] }));
    const { result, rerender } = renderHook(({ s }) => useChatSpecters(s), { initialProps: { s: null as never } });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.engraved).toBe(false);
    expect(result.current.options.every((o) => !o.ready)).toBe(true);
    rerender({ s: { card: true, missingCards: ["c".repeat(32)] } as never });
    expect(result.current.options.map((o) => [o.name, o.ready, o.workspace])).toEqual([[t.collective.specters.kinds.legacy.name, true, true], ["Kitap kulübü", false, false]]);
    expect(result.current.nameOf("gone")).toBe(t.chat.settings.specter.deleted);
    expect(result.current.find("legacy")?.kind).toBe("legacy");
    expect(result.current.find("gone")).toBeNull();
    custom = "Kitaplar";
    await act(async () => {
      await emit("chat://settings", null);
    });
    await waitFor(() => expect(result.current.nameOf("c".repeat(32))).toBe("Kitaplar"));
    onCommand("specters_get", () => {
      throw { code: "io", message: "x" };
    });
    await act(() => result.current.refresh());
    expect(result.current.nameOf("c".repeat(32))).toBe("Kitaplar");
  });
});
