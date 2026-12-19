import { emit } from "@tauri-apps/api/event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { commandCalls, onCommand } from "@/test/ipc";
import { BackendError, blobBytes, call, connectRemote, fileUrl, openExternal, pcmBytes, remoteLink, subscribe, toBackendError, upload, type Remote } from "./core";
import { archiveApi } from "./archive";
import { dnaApi } from "./dna";
import { engramApi } from "./engram";
import { experienceApi } from "./experiences";
import { mediaApi } from "./media";

function fakeRemote(): Remote & { calls: { cmd: string; args?: unknown }[] } {
  const calls: { cmd: string; args?: unknown }[] = [];
  return {
    calls,
    call: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      if (cmd === "fail") throw { code: "denied", message: "no" };
      return { via: "phone", cmd };
    }),
    upload: vi.fn(async (cmd: string, bytes: Uint8Array, headers?: Record<string, string>) => ({ cmd, size: bytes.byteLength, headers })),
    subscribe: vi.fn(async () => () => undefined),
    fileUrl: (p: string) => `https://phone.local/f?p=${encodeURIComponent(p)}`,
    stage: vi.fn(async (_: Blob, name: string) => `/staged/${name}`),
  };
}

afterEach(() => {
  connectRemote(null as unknown as Remote);
  setDeviceLanguage("tr");
});

describe("toBackendError", () => {
  test.each([
    [{ code: "validation", message: "bad name" }, "validation", "bad name"],
    [{ code: "", message: "x" }, "unknown", "x"],
    [{ error: "from error" }, "unknown", "from error"],
    [{ message: "   ", error: "fallback" }, "unknown", "fallback"],
    ["plain text", "unknown", "plain text"],
  ])("%j → %s / %s", (input, code, message) => {
    const e = toBackendError(input);
    expect(e).toBeInstanceOf(BackendError);
    expect([e.code, e.message, e.name]).toEqual([code, message, "BackendError"]);
  });

  test("empty and odd values get the translated unknown error", () => {
    setDeviceLanguage("en");
    for (const value of ["", "   ", null, undefined, 42, { code: 5 }]) expect(toBackendError(value).message).toBe(t.common.unknownError);
    const original = new BackendError("x", "y");
    expect(toBackendError(original)).toBe(original);
  });
});

describe("desktop IPC", () => {
  test("call passes arguments and wraps failures", async () => {
    onCommand("echo", (args: unknown) => args);
    onCommand("broken", () => {
      throw { code: "conflict", message: "taken" };
    });
    expect(await call("echo", { a: 1 })).toEqual({ a: 1 });
    await expect(call("broken")).rejects.toMatchObject({ code: "conflict", message: "taken" });
    await expect(call("missing")).rejects.toBeInstanceOf(BackendError);
  });

  test("upload sends raw bytes with headers", async () => {
    onCommand("put", (body: unknown) => (body instanceof Uint8Array ? body.byteLength : -1));
    expect(await upload("put", () => new Uint8Array([1, 2, 3]), { headers: { "x-a": "b" } })).toBe(3);
    expect(await upload("put", async () => new Uint8Array(5))).toBe(5);
    await expect(upload("put", () => Promise.reject(new Error("read failed")))).rejects.toMatchObject({ message: "read failed" });
  });

  test("subscribe delivers payloads until unlistened", async () => {
    const seen: unknown[] = [];
    const stop = await subscribe<number>("test://tick", (n) => seen.push(n));
    await emit("test://tick", 1);
    stop();
    await emit("test://tick", 2);
    expect(seen).toEqual([1]);
  });

  test("byte helpers keep the view's window", async () => {
    const backing = new Float32Array([1, 2, 3, 4]);
    const view = pcmBytes(backing.subarray(1, 3));
    expect(view.byteLength).toBe(8);
    expect(new Float32Array(view.buffer, view.byteOffset, 2)).toEqual(new Float32Array([2, 3]));
    expect(Array.from(await blobBytes(new Blob([new Uint8Array([9, 8])])))).toEqual([9, 8]);
  });

  test("file urls go through the asset protocol and empty stays empty", () => {
    expect(fileUrl("")).toBe("");
    expect(fileUrl("/tmp/a b.png")).toContain("a%20b.png");
  });

  test("external links open through the opener plugin", async () => {
    onCommand("plugin:opener|open_url", null);
    await openExternal("https://example.com");
    expect(commandCalls("plugin:opener|open_url")[0]?.args).toMatchObject({ url: "https://example.com" });
  });
});

describe("phone link", () => {
  test("calls, uploads, events and files go through the remote", async () => {
    const remote = fakeRemote();
    connectRemote(remote);
    expect(remoteLink()).toBe(remote);
    expect(await call("anything", { x: 1 })).toEqual({ via: "phone", cmd: "anything" });
    await expect(call("fail")).rejects.toMatchObject({ code: "denied", message: "no" });
    expect(await upload("put", () => new Uint8Array(4), { headers: { h: "1" } })).toEqual({ cmd: "put", size: 4, headers: { h: "1" } });
    await subscribe("e", () => undefined);
    expect(remote.subscribe).toHaveBeenCalledWith("e", expect.any(Function));
    expect(fileUrl("/a")).toBe("https://phone.local/f?p=%2Fa");
    expect(commandCalls()).toEqual([]);
  });

  test("opening a link on the phone uses a new tab", async () => {
    connectRemote(fakeRemote());
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await openExternal("https://example.com");
    expect(open).toHaveBeenCalledWith("https://example.com", "_blank", "noopener,noreferrer");
  });

  test("file pickers stage picked files and skip the call when nothing is picked", async () => {
    const remote = fakeRemote();
    connectRemote(remote);
    const pick = (files: File[]) => {
      const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
        Object.defineProperty(this, "files", { value: files, configurable: true });
        this.dispatchEvent(new Event(files.length ? "change" : "cancel"));
      });
      return click;
    };
    const audio = new File(["a"], "ses.m4a", { type: "audio/mp4" });

    pick([audio]);
    await experienceApi.experiencePickFiles();
    expect(remote.calls.at(-1)).toEqual({ cmd: "experience_inspect_files", args: { paths: ["/staged/ses.m4a"] } });

    pick([]);
    expect(await experienceApi.experiencePickFiles()).toEqual([]);
    expect(await mediaApi.pickMedia("video")).toBeNull();

    pick([audio]);
    await mediaApi.pickMedia("audio");
    expect(remote.calls.at(-1)).toEqual({ cmd: "media_pick_paths", args: { kind: "audio", paths: ["/staged/ses.m4a"] } });

    pick([audio]);
    await dnaApi.dnaPick();
    expect(remote.calls.at(-1)).toEqual({ cmd: "dna_add", args: { paths: ["/staged/ses.m4a"] } });

    pick([new File(["e"], "yedek.blackshard")]);
    expect(await engramApi.engramPickOpen()).toBe("/staged/yedek.blackshard");
    pick([]);
    expect(await engramApi.engramPickOpen()).toBeNull();
    expect(document.querySelectorAll("input[type=file]")).toHaveLength(0);
  });

  test("saved copies are downloaded to the phone", async () => {
    const remote = fakeRemote();
    remote.call = vi.fn(async () => "/data/copy.txt");
    connectRemote(remote);
    const fetchMock = vi.fn(async () => new Response("hello", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    URL.createObjectURL = vi.fn(() => "blob:1");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    expect(await archiveApi.archiveSaveCopy("a1")).toBe("/data/copy.txt");
    expect(fetchMock).toHaveBeenCalledWith("https://phone.local/f?p=%2Fdata%2Fcopy.txt");
    expect(click).toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    await expect(archiveApi.archiveSaveCopy("a1")).rejects.toThrow("404");
    await engramApi.engramExport("/data/x.blackshard", "p", "f");
    expect(fetchMock).toHaveBeenLastCalledWith("https://phone.local/f?p=%2Fdata%2Fx.blackshard");
  });

  test("the brain card is saved locally on the phone", async () => {
    connectRemote(fakeRemote());
    URL.createObjectURL = vi.fn(() => "blob:card");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    expect(await engramApi.saveBrainCard(new Uint8Array([1]), "beyin.png")).toBe("beyin.png");
    expect(click).toHaveBeenCalledTimes(1);
  });
});
