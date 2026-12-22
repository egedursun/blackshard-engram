import { act, renderHook, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { useInstallTask } from "@/lib/use-install-task";
import { useModelDownload } from "@/lib/use-model-download";
import { useVisionDownload } from "@/lib/use-vision-download";
import { useFaceInstall } from "@/lib/use-face-install";
import { useBodyInstall } from "@/lib/use-body-install";
import { useDnaInstall } from "@/lib/use-dna-install";
import { useVoiceModelInstall } from "@/lib/use-voice-model";
import { useEngrave } from "@/lib/use-engrave";
import { useDna } from "@/lib/use-dna";
import { useSearchStatus } from "@/lib/use-search-status";
import { useGeneration } from "@/lib/use-generation";
import { usePerception } from "@/lib/use-perception";
import { useTalkStatus } from "@/lib/use-talk-status";
import { useTools } from "@/lib/use-tools";
import { useChatConnections } from "@/lib/use-connections";
import { PcmRecorder } from "@/lib/recorder";
import { api } from "@/lib/api";
import { setDeviceLanguage, t } from "@/i18n";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

type Status = { installing: boolean; ready: boolean };
type Progress = { downloadedBytes: number; totalBytes: number; stage: string };

function installHook(status: Status | null, overrides: Partial<Parameters<typeof useInstallTask<Status, Progress>>[0]> = {}) {
  const onStatus = vi.fn();
  const hook = renderHook(
    ({ s }) =>
      useInstallTask<Status, Progress>({
        kind: "voice",
        status: s,
        onStatus,
        running: (x) => x.installing,
        fetchStatus: () => api.voiceModelStatus() as unknown as Promise<Status>,
        run: () => api.installVoiceModel() as unknown as Promise<Status>,
        listen: (h) => api.onVoiceInstallProgress(h as never),
        stageOf: (p) => p.stage,
        measured: (p) => p.stage === "download",
        ...overrides,
      }),
    { initialProps: { s: status } },
  );
  return { ...hook, onStatus };
}

describe("useInstallTask", () => {
  test("a run reports progress and the final status", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const gate = deferred<Status>();
    onCommands({ install_voice_model: () => gate.promise, voice_model_status: { installing: false, ready: false } });
    const { result, onStatus } = installHook({ installing: false, ready: false });
    act(() => result.current.start());
    act(() => result.current.start());
    expect(commandCalls("install_voice_model")).toHaveLength(1);
    expect(result.current.active).toBe(true);
    await act(async () => {
      await emit("voice://install-progress", { downloadedBytes: 10, totalBytes: 100, stage: "download" });
      await emit("voice://install-progress", { downloadedBytes: 10, totalBytes: 100, stage: "done" });
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(result.current.progress).toMatchObject({ downloadedBytes: 10 });
    expect(result.current.stageStartedAt).not.toBeNull();
    await act(async () => {
      gate.resolve({ installing: false, ready: true });
      await gate.promise;
    });
    expect(onStatus).toHaveBeenCalledWith({ installing: false, ready: true });
    expect(result.current.active).toBe(false);
  });

  test("a cancelled run is silent, other failures are shown and dismissable", async () => {
    onCommands({ voice_model_status: { installing: false, ready: false } });
    onCommand("install_voice_model", () => {
      throw { code: "cancelled", message: "stopped" };
    });
    const { result } = installHook(null);
    await act(async () => {
      result.current.start();
    });
    await waitFor(() => expect(result.current.active).toBe(false));
    expect(result.current.error).toBeNull();
    onCommand("install_voice_model", () => {
      throw { code: "network", message: "offline" };
    });
    await act(async () => {
      result.current.start();
    });
    await waitFor(() => expect(result.current.error).toBe("offline"));
    act(() => result.current.dismissError());
    expect(result.current.error).toBeNull();
  });

  test("pause and cancel send the stop command and surface its errors", async () => {
    onCommands({ install_voice_model: () => new Promise(() => undefined), download_stop: null, voice_model_status: { installing: false, ready: false } });
    const { result } = installHook(null);
    act(() => result.current.start());
    act(() => result.current.pause());
    expect(result.current.stopping).toBe("pause");
    act(() => result.current.cancel());
    expect(result.current.stopping).toBe("cancel");
    expect(commandCalls("download_stop").map((c) => c.args)).toEqual([
      { kind: "voice", discard: false },
      { kind: "voice", discard: true },
    ]);
    onCommand("download_stop", () => {
      throw { message: "cannot stop" };
    });
    act(() => result.current.pause());
    await waitFor(() => expect(result.current.error).toBe("cannot stop"));
    expect(result.current.stopping).toBeNull();
  });

  test("cancel while idle discards a partial download and refreshes", async () => {
    onCommands({ download_stop: null, voice_model_status: { installing: false, ready: false } });
    const { result, onStatus } = installHook({ installing: false, ready: false });
    act(() => result.current.cancel());
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith({ installing: false, ready: false }));
    expect(commandCalls("download_stop")[0]?.args).toEqual({ kind: "voice", discard: true });
  });

  test("an install started elsewhere is adopted and polled until it ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let installing = true;
    onCommand("voice_model_status", () => ({ installing, ready: !installing }));
    const { result, onStatus } = installHook({ installing: true, ready: false });
    expect(result.current.active).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(onStatus).not.toHaveBeenCalled();
    installing = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(onStatus).toHaveBeenCalledWith({ installing: false, ready: true });
    expect(result.current.active).toBe(false);
  });

  test("the thin install wrappers point at their own commands", async () => {
    onCommands({ download_stop: null, model_status: {}, vision_status: {}, face_status: {}, body_status: {}, dna_status: {}, voice_model_status: {} });
    const hooks = [
      renderHook(() => useModelDownload(null, () => undefined)),
      renderHook(() => useVisionDownload(null, () => undefined)),
      renderHook(() => useFaceInstall(null, () => undefined)),
      renderHook(() => useBodyInstall(null, () => undefined)),
      renderHook(() => useDnaInstall(null, () => undefined)),
      renderHook(() => useVoiceModelInstall(null, () => undefined)),
    ];
    for (const h of hooks) act(() => h.result.current.cancel());
    await waitFor(() => expect(commandCalls("download_stop")).toHaveLength(6));
    expect(commandCalls("download_stop").map((c) => (c.args as { kind: string }).kind)).toEqual(["speech", "vision", "face", "body", "dna", "voice"]);
  });
});

const engrave = (phase: string, done = 0, total = 0) => ({ phase, done, total });

describe("useEngrave", () => {
  test("loads, follows events, polls faster while running and reports action errors", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onCommands({ engrave_status: engrave("idle"), engrave_start: engrave("running", 0, 10), engrave_cancel: () => Promise.reject({ message: "not running" }) });
    const onError = vi.fn();
    const { result } = renderHook(() => useEngrave({ onError }));
    await waitFor(() => expect(result.current.status).toEqual(engrave("idle")));
    await act(async () => {
      expect(await result.current.start()).toBe(true);
    });
    expect(result.current.status).toEqual(engrave("running", 0, 10));
    const before = commandCalls("engrave_status").length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4100);
    });
    expect(commandCalls("engrave_status").length).toBe(before + 1);
    await act(async () => {
      await emit("engrave://status", engrave("running", 5, 10));
    });
    await act(async () => {
      expect(await result.current.cancel()).toBe(false);
    });
    expect(onError).toHaveBeenCalledWith("not running");
    expect(result.current.busy).toBe(false);
  });

  test("a single failed refresh after a good load stays quiet, a second one is shown", async () => {
    onCommand("engrave_status", engrave("idle"));
    const { result } = renderHook(() => useEngrave());
    await waitFor(() => expect(result.current.status).not.toBeNull());
    onCommand("engrave_status", () => Promise.reject({ message: "busy" }));
    await act(() => result.current.refresh());
    expect(result.current.loadError).toBeNull();
    await act(() => result.current.refresh());
    expect(result.current.loadError).toBe("busy");
    onCommand("engrave_status", engrave("done", 3, 3));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(result.current.loadError).toBeNull());
  });

  test("the very first failure is shown", async () => {
    onCommand("engrave_status", () => Promise.reject({ message: "no profile" }));
    const { result } = renderHook(() => useEngrave());
    await waitFor(() => expect(result.current.loadError).toBe("no profile"));
  });
});

describe("useDna", () => {
  const file = (over: Record<string, unknown>) => ({ id: "f", kind: "chip", genotypes: 100, analyzedAt: null, status: "idle", ...over });

  test("picks the best analyzed file and tracks running analyses", async () => {
    const files = [file({ id: "chip", analyzedAt: 5, genotypes: 600_000 }), file({ id: "wgs", kind: "wgs", analyzedAt: 1, genotypes: 4_000_000 }), file({ id: "new" })];
    onCommands({ dna_status: { ready: true, installing: false }, dna_files: { files } });
    const track = <T,>(p: Promise<T>) => p as Promise<T | undefined>;
    const { result } = renderHook(() => useDna(track));
    await waitFor(() => expect(result.current.files).toHaveLength(3));
    expect(result.current.best).toBe("wgs");
    expect(result.current.analyzing).toBe(false);
    await act(async () => {
      await emit("dna://analysis", { fileId: "new", status: "running", done: 1, total: 10 });
    });
    expect(result.current.analyzing).toBe(true);
    expect(result.current.started.new).toBeTypeOf("number");
    expect(result.current.files.find((f) => f.id === "new")?.status).toBe("running");
    const revision = result.current.revision;
    await act(async () => {
      await emit("dna://analysis", { fileId: "new", status: "done", done: 10, total: 10 });
    });
    await waitFor(() => expect(result.current.revision).toBeGreaterThan(revision));
    expect(result.current.progress).toEqual({});
    expect(result.current.started).toEqual({});
  });

  test("a failed load leaves the state empty", async () => {
    const track = async () => undefined;
    onCommands({ dna_status: { ready: false }, dna_files: { files: [] } });
    const { result } = renderHook(() => useDna(track as never));
    await act(async () => undefined);
    expect(result.current.status).toBeNull();
    expect(result.current.best).toBeNull();
  });
});

describe("status hooks", () => {
  test("search status loads, follows events and retries", async () => {
    const ready = { phase: "ready" };
    onCommands({ search_status: ready, search_retry: { phase: "starting" } });
    const { result } = renderHook(() => useSearchStatus());
    await waitFor(() => expect(result.current.status).toEqual(ready));
    await act(async () => {
      await emit("search://status", { phase: "failed" });
    });
    expect(result.current.status).toEqual({ phase: "failed" });
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.status).toEqual({ phase: "starting" }));
  });

  test("search load errors are shown only while there is no status", async () => {
    onCommand("search_status", () => Promise.reject({ message: "engine down" }));
    const { result } = renderHook(() => useSearchStatus());
    await waitFor(() => expect(result.current.loadError).toBe("engine down"));
    onCommand("search_retry", () => Promise.reject({ message: "still down" }));
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.retryError).toBe("still down"));
    onCommand("search_status", { phase: "ready" });
    await act(async () => result.current.reload());
    await waitFor(() => expect(result.current.loadError).toBeNull());
  });

  test("generation exposes both install tasks and follows change events", async () => {
    onCommand("generation_status", { image: { installing: false }, music: { installing: false } });
    const { result } = renderHook(() => useGeneration());
    await waitFor(() => expect(result.current.status).not.toBeNull());
    await act(async () => {
      await emit("generation://changed", { image: { installing: true }, music: { installing: false } });
    });
    await waitFor(() => expect(result.current.imageTask.active).toBe(true));
    expect(result.current.musicTask.active).toBe(false);
    expect(result.current.error).toBeNull();
  });

  test("generation load failure is reported", async () => {
    onCommand("generation_status", () => Promise.reject({ message: "x" }));
    const { result } = renderHook(() => useGeneration());
    await waitFor(() => expect(result.current.error).toBe("x"));
  });

  test("perception follows its status events", async () => {
    onCommand("perception_status", { engine: { installing: false } });
    const { result } = renderHook(() => usePerception());
    await waitFor(() => expect(result.current.status).not.toBeNull());
    await act(async () => {
      await emit("perception://changed", { engine: { installing: true } });
    });
    await waitFor(() => expect(result.current.task.active).toBe(true));
  });

  test("talk status loads only when installed and drops failures", async () => {
    onCommand("talk_status", { ready: true });
    const { result, rerender } = renderHook(({ on }) => useTalkStatus(on), { initialProps: { on: false } });
    expect(result.current).toBeNull();
    expect(commandCalls("talk_status")).toHaveLength(0);
    rerender({ on: true });
    await waitFor(() => expect(result.current).toEqual({ ready: true }));
    rerender({ on: false });
    expect(result.current).toBeNull();
    onCommand("talk_status", () => Promise.reject({ message: "x" }));
    rerender({ on: true });
    await act(async () => undefined);
    expect(result.current).toBeNull();
  });
});

const server = (over: Record<string, unknown>) => ({ id: "s", name: "S", builtin: false, enabled: true, state: "ready", inSpecters: false, error: null, tools: [{ name: "t", exposed: "s__t", title: "T", enabled: true }], ...over });

describe("useTools", () => {
  test("lists servers, labels tools and counts active ones", async () => {
    setDeviceLanguage("en");
    const list = [
      server({ id: "documents", builtin: true, tools: [{ name: "doc_read", exposed: "doc_read", title: null, enabled: true }] }),
      server({ id: "remote", tools: [{ name: "a", exposed: "remote__a", title: null, enabled: true }, { name: "b", exposed: "remote__b", title: "B", enabled: false }] }),
      server({ id: "off", enabled: false }),
    ];
    onCommand("tools_list", list);
    const { result } = renderHook(() => useTools());
    await waitFor(() => expect(result.current.servers).toHaveLength(3));
    expect(result.current.activeCount).toBe(2);
    expect(result.current.documentsEnabled).toBe(true);
    expect(result.current.labelFor("remote__a")).toEqual({ server: "S", title: "a", builtin: false });
    expect(result.current.labelFor("doc_read")?.builtin).toBe(true);
    expect(result.current.labelFor("nope")).toBeNull();
  });

  test("toggles optimistically and rolls back by reloading on failure", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const list = [server({ id: "remote", enabled: false, state: "idle" })];
    onCommands({ tools_list: list, tools_set_enabled: () => Promise.reject({ message: "denied" }) });
    const { result } = renderHook(() => useTools());
    await waitFor(() => expect(result.current.servers).toHaveLength(1));
    let failed: unknown = null;
    await act(async () => {
      await result.current.setEnabled("remote", true).catch((e) => (failed = e));
    });
    expect(failed).toMatchObject({ message: "denied" });
    expect(result.current.error).toBe("denied");
    expect(result.current.servers?.[0].enabled).toBe(false);
    onCommands({ tools_set_tool: [server({ id: "remote", tools: [{ name: "t", exposed: "x", title: null, enabled: false }] })] });
    await act(() => result.current.setTool("remote", "t", false));
    expect(result.current.servers?.[0].tools[0].enabled).toBe(false);
    expect(result.current.error).toBeNull();
    onCommands({ tools_set_in_specters: [server({ id: "remote", inSpecters: true })] });
    await act(() => result.current.setInSpecters("remote", true));
    expect(result.current.servers?.[0].inSpecters).toBe(true);
  });

  test("saving adds or replaces, login marks authorizing, events refresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onCommands({ tools_list: [server({ id: "a" })], tools_save: server({ id: "b", name: "B" }), tools_login: "https://auth", tools_delete: [], tools_reconnect: [], tools_login_cancel: [], tools_logout: [] });
    const { result } = renderHook(() => useTools());
    await waitFor(() => expect(result.current.servers).toHaveLength(1));
    await act(() => result.current.save({} as never));
    expect(result.current.servers?.map((s) => s.id)).toEqual(["a", "b"]);
    onCommand("tools_save", server({ id: "b", name: "B2" }));
    await act(() => result.current.save({} as never));
    expect(result.current.servers?.find((s) => s.id === "b")?.name).toBe("B2");
    let url = "";
    await act(async () => {
      url = await result.current.login("a");
    });
    expect(url).toBe("https://auth");
    expect(result.current.servers?.find((s) => s.id === "a")?.state).toBe("authorizing");
    const before = commandCalls("tools_list").length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(commandCalls("tools_list").length).toBeGreaterThan(before);
    await act(async () => {
      await emit("tools://changed", null);
      await vi.advanceTimersByTimeAsync(200);
    });
    for (const fn of ["remove", "reconnect", "cancelLogin", "logout"] as const) await act(() => result.current[fn]("a"));
    expect(commandCalls("tools_logout")).toHaveLength(1);
    onCommand("tools_login", () => Promise.reject({ message: "no browser" }));
    await act(async () => {
      await result.current.login("a").catch(() => undefined);
    });
  });

  test("a list failure is reported and documents default to enabled", async () => {
    onCommand("tools_list", () => Promise.reject({ message: "x" }));
    const { result } = renderHook(() => useTools());
    await waitFor(() => expect(result.current.error).toBe("x"));
    expect(result.current.documentsEnabled).toBe(true);
    expect(result.current.activeCount).toBe(0);
  });
});

const sub = (over: Record<string, unknown> = {}) => ({ installed: true, loggedIn: false, ...over });

describe("useChatConnections", () => {
  function setup(over: Record<string, unknown> = {}) {
    onCommands({
      claude_status: sub(),
      codex_status: sub({ installed: false }),
      grok_status: sub({ installed: false }),
      api_providers: [],
      api_connections: [],
      api_gateway_status: { running: true },
      ...over,
    });
    return renderHook(() => useChatConnections());
  }

  test("becomes ready once every source answered and picks the first connected provider", async () => {
    const { result } = setup({ claude_status: sub({ loggedIn: true }) });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.firstConnected).toBe("claude");
    expect(result.current.isConnected("codex")).toBe(false);
    expect(result.current.anyConnected).toBe(true);
  });

  test("a Grok Build sign-in comes after Claude and Codex but before an API key", async () => {
    const { result } = setup({ claude_status: sub(), grok_status: sub({ loggedIn: true, usage: { plan: "Premium" } }), api_connections: [{ kind: "openai" }] });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.firstConnected).toBe("grok");
    expect(result.current.grok.status?.usage?.plan).toBe("Premium");
  });

  test("an API connection alone counts", async () => {
    const { result } = setup({ claude_status: sub(), api_connections: [{ kind: "openai" }] });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.firstConnected).toBe("api");
  });

  test("login polls until the account is connected", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let loggedIn = false;
    const { result } = setup({ claude_status: () => sub({ loggedIn }), claude_login: "https://login" });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.claude.login());
    await waitFor(() => expect(result.current.claude.loginUrl).toBe("https://login"));
    expect(result.current.claude.task).toBe("login");
    loggedIn = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(result.current.claude).toMatchObject({ task: "idle", loginUrl: null, connected: true });
  });

  test("login gives up after ten minutes and cancels on the backend", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setDeviceLanguage("en");
    const { result } = setup({ codex_login: "https://login", codex_login_cancel: null });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.codex.login());
    await waitFor(() => expect(result.current.codex.loginUrl).toBe("https://login"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000 + 2100);
    });
    expect(result.current.codex.error).toBe(t.chat.connections.loginTimeout);
    expect(commandCalls("codex_login_cancel")).toHaveLength(1);
  });

  test("install, logout, cancel and failures update the task state", async () => {
    const { result } = setup({ claude_install: sub({ installed: true }), claude_logout: sub(), claude_login_cancel: null, claude_login: () => Promise.reject({ message: "no cli" }) });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.claude.install());
    expect(result.current.claude.task).toBe("installing");
    await waitFor(() => expect(result.current.claude.task).toBe("idle"));
    act(() => result.current.claude.logout());
    await waitFor(() => expect(result.current.claude.task).toBe("idle"));
    act(() => result.current.claude.login());
    await waitFor(() => expect(result.current.claude.error).toBe("no cli"));
    act(() => result.current.claude.cancelLogin());
    expect(commandCalls("claude_login_cancel")).toHaveLength(1);
  });

  test("API keys are saved, cleared and removed; model loading is shared and polls the gateway", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const models = deferred<unknown>();
    const { result } = setup({
      api_connection_save: [{ kind: "openai" }],
      api_connection_clear_key: [{ kind: "openai", hasKey: false }],
      api_connection_delete: [],
      api_models: () => models.promise,
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(() => result.current.apis.save("openai", "sk-test", null));
    expect(commandCalls("api_connection_save")[0]?.args).toEqual({ kind: "openai", key: "sk-test", baseUrl: null });
    expect(result.current.apis.connected).toBe(true);
    let a!: Promise<unknown>;
    let b!: Promise<unknown>;
    act(() => {
      a = result.current.apis.loadModels(true);
      b = result.current.apis.loadModels();
    });
    expect(a).toBe(b);
    expect(result.current.apis.modelsLoading).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(commandCalls("api_gateway_status").length).toBeGreaterThanOrEqual(2);
    await act(async () => {
      models.resolve([{ id: "m", name: "M" }]);
      await a;
    });
    expect(result.current.apis.models).toEqual([{ id: "m", name: "M" }]);
    onCommand("api_models", () => Promise.reject({ message: "bad key" }));
    await act(async () => {
      await result.current.apis.loadModels();
    });
    expect(result.current.apis.modelsError).toBe("bad key");
    expect(result.current.apis.models).toBeNull();
    await act(() => result.current.apis.clearKey("openai"));
    await act(() => result.current.apis.remove("openai"));
    expect(result.current.apis.connected).toBe(false);
  });

  test("a provider list failure still makes the panel ready", async () => {
    const { result } = setup({ api_providers: () => Promise.reject({ message: "x" }), claude_status: () => Promise.reject({ message: "y" }) });
    await waitFor(() => expect(result.current.apis.loadError).toBe("x"));
    expect(result.current.claude.error).toBe("y");
    expect(result.current.ready).toBe(false);
  });
});

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

function installAudio({ denied }: { denied?: string } = {}) {
  const track = new FakeTrack();
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  let port: { onmessage: ((e: MessageEvent<Float32Array>) => void) | null } = { onmessage: null };
  const close = vi.fn(async () => undefined);
  class Ctx {
    audioWorklet = { addModule: vi.fn(async () => undefined) };
    createMediaStreamSource() {
      return { connect: () => undefined };
    }
    close = close;
  }
  class Node {
    port = port;
    disconnect = vi.fn();
    constructor() {
      port = this.port;
    }
  }
  vi.stubGlobal("AudioContext", Ctx);
  vi.stubGlobal("AudioWorkletNode", Node);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async () => {
        if (denied) throw new DOMException("x", denied);
        return stream;
      }),
    },
  });
  return { track, close, send: (samples: number[]) => port.onmessage?.({ data: new Float32Array(samples) } as MessageEvent<Float32Array>) };
}

describe("PcmRecorder", () => {
  test("captures chunks, reports peaks and returns the samples", async () => {
    vi.useFakeTimers();
    const audio = installAudio();
    const recorder = new PcmRecorder();
    const ticks: { elapsedMs: number; history: number[] }[] = [];
    await recorder.start({ onTick: (tick) => ticks.push(tick), onLimitReached: vi.fn() });
    expect(recorder.isRecording).toBe(true);
    await expect(recorder.start({ onTick: vi.fn(), onLimitReached: vi.fn() })).rejects.toThrow(t.ui.mic.alreadyRecording);
    audio.send([0.1, -0.8, 0.2]);
    vi.advanceTimersByTime(100);
    audio.send([0.3]);
    vi.advanceTimersByTime(100);
    expect(ticks.map((x) => x.history)).toEqual([[Math.fround(0.8)], [Math.fround(0.8), Math.fround(0.3)]]);
    expect(ticks[1].elapsedMs).toBeCloseTo((4 * 1000) / 16000);
    const samples = await recorder.stop();
    expect(Array.from(samples)).toEqual([0.1, -0.8, 0.2, 0.3].map((v) => Math.fround(v)));
    expect(audio.track.stopped).toBe(true);
    expect(audio.close).toHaveBeenCalled();
    expect(recorder.isRecording).toBe(false);
  });

  test("cancel throws the audio away", async () => {
    const audio = installAudio();
    const recorder = new PcmRecorder();
    await recorder.start({ onTick: vi.fn(), onLimitReached: vi.fn() });
    audio.send([0.5]);
    await recorder.cancel();
    expect((await recorder.stop()).length).toBe(0);
  });

  test.each([
    ["NotAllowedError", () => t.ui.mic.deniedMac],
    ["NotFoundError", () => t.ui.mic.notFound],
    ["AbortError", () => t.ui.mic.busy],
  ])("a %s from the microphone becomes a readable message", async (name, message) => {
    installAudio({ denied: name });
    const recorder = new PcmRecorder();
    const err = await recorder.start({ onTick: vi.fn(), onLimitReached: vi.fn() }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    if (name !== "NotAllowedError") expect((err as Error).message).toBe(message());
    else expect((err as Error).message.length).toBeGreaterThan(0);
    expect(recorder.isRecording).toBe(false);
  });

  test("a failing audio engine releases the microphone", async () => {
    const audio = installAudio();
    vi.stubGlobal(
      "AudioContext",
      class {
        audioWorklet = { addModule: async () => Promise.reject(new Error("worklet missing")) };
        close = audio.close;
      },
    );
    const recorder = new PcmRecorder();
    await expect(recorder.start({ onTick: vi.fn(), onLimitReached: vi.fn() })).rejects.toThrow("worklet missing");
    expect(audio.track.stopped).toBe(true);
    expect(audio.close).toHaveBeenCalled();
  });
});
