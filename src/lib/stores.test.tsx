import { act, renderHook, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { Experience, PickedFile } from "@/lib/api";
import {
  acknowledgeBody,
  acknowledgeFace,
  acknowledgeSample,
  cancelBodyCreation,
  cancelFaceCreation,
  cancelSynthesis,
  clearBodyError,
  clearFaceError,
  clearSynthesisError,
  registerCloneJobHandlers,
  resetCloneJobs,
  setSynthesisDraft,
  startBodyCreation,
  startFaceCreation,
  startSynthesis,
  useCloneJobs,
} from "@/lib/clone-jobs";
import {
  closeImport,
  leaveImport,
  openFiles,
  openPaste,
  patchPaste,
  patchRow,
  resetExperienceImport,
  runImport,
  savePaste,
  showImport,
  stopImport,
  takeImported,
  useExperienceImport,
  type FileSession,
  type PasteSession,
} from "@/lib/experience-import";
import { profileCard, profilePhotoUrl, storeProfilePhoto, useProfilePhoto } from "@/lib/profile-photo";
import { markChatRead, refreshChatUnread, useChatUnread } from "@/lib/chat-unread";
import { resumeExperiences, useExperiences, useResumeError } from "@/lib/experiences";
import { useEngramProgress } from "@/lib/engram";
import { clearOrbSources, setBrainActivity, setOrbSource, useBrainActivity, useOrbMode } from "@/brain/live";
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

const tick = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("clone jobs", () => {
  beforeEach(() => {
    onCommands({ cancel_voice: null, cancel_face: null, cancel_body: null });
    resetCloneJobs();
  });

  test("a synthesis collects segments, delivers the sample and can be acknowledged", async () => {
    const gate = deferred<unknown>();
    onCommand("synthesize_voice", () => gate.promise);
    const { result } = renderHook(() => useCloneJobs());
    const onSample = vi.fn();
    const off = registerCloneJobHandlers({ onSample, onFaceCreated: vi.fn(), onBodyCreated: vi.fn() });
    let running!: Promise<void>;
    act(() => {
      running = startSynthesis("merhaba dünya");
    });
    expect(result.current.synthesis?.text).toBe("merhaba dünya");
    await act(async () => {
      await emit("voice://synthesis-progress", { index: 0, total: 2, path: "a", durationMs: 1 });
      await emit("voice://synthesis-progress", { index: 0, total: 2, path: "a", durationMs: 1 });
      await emit("voice://synthesis-progress", { index: 1, total: 2, path: "b", durationMs: 1 });
    });
    expect(result.current.synthesis?.segments).toHaveLength(2);
    expect(result.current.synthesis?.chunk).toMatchObject({ done: 1, total: 2 });
    await act(async () => {
      gate.resolve({ id: "s1" });
      await running;
    });
    expect(onSample).toHaveBeenCalledWith({ id: "s1" });
    expect(result.current).toMatchObject({ synthesis: null, finishedSampleId: "s1" });
    act(() => acknowledgeSample());
    expect(result.current.finishedSampleId).toBeNull();
    off();
  });

  test("results that arrive before a handler is registered are delivered later", async () => {
    onCommand("synthesize_voice", { id: "late" });
    await act(() => startSynthesis("x"));
    const onSample = vi.fn();
    registerCloneJobHandlers({ onSample, onFaceCreated: vi.fn(), onBodyCreated: vi.fn() })();
    expect(onSample).toHaveBeenCalledWith({ id: "late" });
  });

  test("a second start, an empty text and a cancel during cancel are ignored", async () => {
    const gate = deferred<unknown>();
    onCommand("synthesize_voice", () => gate.promise);
    const { result } = renderHook(() => useCloneJobs());
    await act(() => startSynthesis(""));
    expect(result.current.synthesis).toBeNull();
    act(() => void startSynthesis("a"));
    act(() => void startSynthesis("b"));
    expect(commandCalls("synthesize_voice")).toHaveLength(1);
    act(() => cancelSynthesis());
    act(() => cancelSynthesis());
    expect(commandCalls("cancel_voice")).toHaveLength(1);
    expect(result.current.synthesis?.cancelling).toBe(true);
    await act(async () => {
      gate.reject({ code: "cancelled", message: "stopped" });
      await gate.promise.catch(() => undefined);
    });
    expect(result.current.synthesis).toBeNull();
    expect(result.current.synthesisError).toMatchObject({ code: "cancelled" });
    act(() => clearSynthesisError());
    expect(result.current.synthesisError).toBeNull();
    act(() => setSynthesisDraft("taslak"));
    expect(result.current.synthesisDraft).toBe("taslak");
  });

  test("a failed cancel is shown on the job", async () => {
    onCommand("synthesize_voice", () => new Promise(() => undefined));
    onCommand("cancel_voice", () => {
      throw { message: "cannot stop" };
    });
    const { result } = renderHook(() => useCloneJobs());
    act(() => void startSynthesis("a"));
    act(() => cancelSynthesis());
    await waitFor(() => expect(result.current.synthesis?.cancelError).toBe("cannot stop"));
    expect(result.current.synthesis?.cancelling).toBe(false);
  });

  test("a reset drops a running job and its late result", async () => {
    const gate = deferred<unknown>();
    onCommand("synthesize_voice", () => gate.promise);
    const { result } = renderHook(() => useCloneJobs());
    const onSample = vi.fn();
    registerCloneJobHandlers({ onSample, onFaceCreated: vi.fn(), onBodyCreated: vi.fn() });
    let running!: Promise<void>;
    act(() => {
      running = startSynthesis("a");
    });
    const before = commandCalls("cancel_voice").length;
    act(() => resetCloneJobs());
    expect(commandCalls("cancel_voice")).toHaveLength(before + 1);
    await act(async () => {
      gate.resolve({ id: "stale" });
      await running;
    });
    expect(onSample).not.toHaveBeenCalled();
    expect(result.current.finishedSampleId).toBeNull();
  });

  test("face creation tracks avatar progress and brain activity", async () => {
    const gate = deferred<unknown>();
    onCommand("create_face_clone", () => gate.promise);
    const clone = renderHook(() => useCloneJobs());
    const activity = renderHook(() => useBrainActivity());
    const onFaceCreated = vi.fn();
    registerCloneJobHandlers({ onSample: vi.fn(), onFaceCreated, onBodyCreated: vi.fn() });
    let running!: Promise<void>;
    act(() => {
      running = startFaceCreation(new Uint8Array([1]), "upload");
    });
    act(() => void startFaceCreation(new Uint8Array([1]), "upload"));
    await waitFor(() => expect(commandCalls("create_face_clone")).toHaveLength(1));
    expect(activity.result.current).toContain("face");
    await act(async () => {
      await emit("face://progress", { job: "talk", stage: "x" });
      await emit("face://progress", { job: "avatar", stage: "mesh" });
    });
    expect(clone.result.current.face?.progress).toMatchObject({ job: "avatar", stage: "mesh" });
    act(() => cancelFaceCreation());
    expect(clone.result.current.face?.cancelling).toBe(true);
    await act(async () => {
      gate.resolve({ id: "f1" });
      await running;
    });
    expect(onFaceCreated).toHaveBeenCalledWith({ id: "f1" });
    expect(clone.result.current.finishedFaceAt).not.toBeNull();
    expect(activity.result.current).not.toContain("face");
    act(() => acknowledgeFace());
    expect(clone.result.current.finishedFaceAt).toBeNull();
  });

  test("face and body failures are kept until cleared", async () => {
    onCommand("create_face_clone", () => {
      throw { message: "no face found" };
    });
    onCommand("create_body_clone", () => {
      throw { message: "no body" };
    });
    const { result } = renderHook(() => useCloneJobs());
    await act(() => startFaceCreation(new Uint8Array([1]), "camera"));
    await act(() => startBodyCreation(180, null));
    expect(result.current.faceError).toMatchObject({ message: "no face found" });
    expect(result.current.bodyError).toMatchObject({ message: "no body" });
    act(() => {
      clearFaceError();
      clearBodyError();
    });
    expect(result.current.faceError).toBeNull();
    expect(result.current.bodyError).toBeNull();
    expect(commandCalls("create_body_clone")[0]?.args).toEqual({ heightCm: 180, weightKg: null });
  });

  test("body creation reports progress, cancels once and resets cleanly", async () => {
    const gate = deferred<unknown>();
    onCommand("create_body_clone", () => gate.promise);
    onCommand("cancel_body", () => {
      throw { message: "busy" };
    });
    const { result } = renderHook(() => useCloneJobs());
    const onBodyCreated = vi.fn();
    registerCloneJobHandlers({ onSample: vi.fn(), onFaceCreated: vi.fn(), onBodyCreated });
    let running!: Promise<void>;
    act(() => {
      running = startBodyCreation(170, 65);
    });
    await act(async () => {
      await emit("body://progress", { stage: "fit", done: 1, total: 3 });
    });
    expect(result.current.body?.progress).toMatchObject({ stage: "fit" });
    act(() => cancelBodyCreation());
    await waitFor(() => expect(result.current.body?.cancelError).toBe("busy"));
    await act(async () => {
      gate.resolve({ id: "b1" });
      await running;
    });
    expect(onBodyCreated).toHaveBeenCalledWith({ id: "b1" });
    act(() => acknowledgeBody());
    expect(result.current.finishedBodyAt).toBeNull();
  });
});

const picked = (over: Partial<PickedFile>): PickedFile => ({ path: "/a.m4a", name: "a.m4a", bytes: 10, kind: "audio", date: "2026-01-02", time: "10:00", durationMs: 1000, conversations: 1, error: null, ...over });

describe("experience import", () => {
  beforeEach(() => resetExperienceImport());

  const files = () => useExperienceImport().session as FileSession;

  test("opening files dedupes paths and marks known sources", () => {
    const { result } = renderHook(files);
    act(() => openFiles([picked({}), picked({}), picked({ path: "/b.txt", name: "b.txt", kind: "text", date: null, time: null })], new Set(["a.m4a"])));
    expect(result.current.rows.map((r) => r.path)).toEqual(["/a.m4a", "/b.txt"]);
    expect([...result.current.duplicates]).toEqual(["/a.m4a"]);
    expect(result.current.rows[1].pickedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    act(() => patchRow("/b.txt", { pickedTime: "08:30" }));
    expect(result.current.rows[1].pickedTime).toBe("08:30");
  });

  test("a clean run imports each row and hands the ids over once", async () => {
    onCommand("experience_import_file", (args: unknown) => [`id-${(args as { path: string }).path}`]);
    const { result } = renderHook(() => useExperienceImport());
    act(() => openFiles([picked({}), picked({ path: "/b.m4a", name: "b.m4a", time: null }), picked({ path: "/bad", error: "unsupported" })], new Set()));
    await act(() => runImport());
    expect(commandCalls("experience_import_file").map((c) => c.args)).toEqual([
      { path: "/a.m4a", date: "2026-01-02", time: "10:00" },
      { path: "/b.m4a", date: "2026-01-02", time: null },
    ]);
    expect(result.current.session).toBeNull();
    expect(takeImported()).toEqual(["id-/a.m4a", "id-/b.m4a"]);
    expect(takeImported()).toBeNull();
  });

  test("failures keep the session open and a retry only runs what is left", async () => {
    let fail = true;
    onCommand("experience_import_file", (args: unknown) => {
      const path = (args as { path: string }).path;
      if (path === "/b.m4a" && fail) throw { message: "unreadable" };
      return [`id-${path}`];
    });
    const { result } = renderHook(files);
    act(() => openFiles([picked({}), picked({ path: "/b.m4a", name: "b.m4a" })], new Set()));
    await act(() => runImport());
    expect(result.current.running).toBe(false);
    expect(result.current.failed).toBe(1);
    expect(result.current.rows.map((r) => [r.state, r.message])).toEqual([
      ["done", null],
      ["error", "unreadable"],
    ]);
    fail = false;
    await act(() => runImport());
    expect(commandCalls("experience_import_file")).toHaveLength(3);
    expect(takeImported()).toEqual(["id-/a.m4a", "id-/b.m4a"]);
  });

  test("stopping finishes the current file and keeps the rest", async () => {
    const gate = deferred<string[]>();
    onCommand("experience_import_file", () => gate.promise);
    const { result } = renderHook(files);
    act(() => openFiles([picked({}), picked({ path: "/b.m4a", name: "b.m4a" })], new Set()));
    let run!: Promise<void>;
    act(() => {
      run = runImport();
    });
    act(() => stopImport());
    expect(result.current.stopping).toBe(true);
    await act(async () => {
      gate.resolve(["one"]);
      await run;
    });
    expect(commandCalls("experience_import_file")).toHaveLength(1);
    expect(result.current.rows.map((r) => r.state)).toEqual(["done", "idle"]);
    expect(result.current.running).toBe(false);
  });

  test("a hidden finished import does not open the new items", async () => {
    onCommand("experience_import_file", ["x"]);
    const { result } = renderHook(() => useExperienceImport());
    act(() => openFiles([picked({})], new Set()));
    const gate = deferred<string[]>();
    onCommand("experience_import_file", () => gate.promise);
    let run!: Promise<void>;
    act(() => {
      run = runImport();
    });
    act(() => leaveImport());
    expect(result.current.session?.shown).toBe(false);
    act(() => closeImport());
    expect(result.current.session).not.toBeNull();
    await act(async () => {
      gate.resolve(["x"]);
      await run;
    });
    expect(result.current.session).toBeNull();
    expect(takeImported()).toBeNull();
  });

  test("a reset during a run abandons it", async () => {
    const gate = deferred<string[]>();
    onCommand("experience_import_file", () => gate.promise);
    const { result } = renderHook(() => useExperienceImport());
    act(() => openFiles([picked({})], new Set()));
    let run!: Promise<void>;
    act(() => {
      run = runImport();
    });
    act(() => openFiles([picked({ path: "/z" })], new Set()));
    expect((result.current.session as FileSession).rows[0].path).toBe("/a.m4a");
    act(() => resetExperienceImport());
    await act(async () => {
      gate.resolve(["late"]);
      await run;
    });
    expect(result.current.session).toBeNull();
    expect(takeImported()).toBeNull();
  });

  test("pasted text keeps a draft when left and saves when complete", async () => {
    onCommand("experience_import_text", "pasted-1");
    const { result } = renderHook(() => useExperienceImport());
    const paste = () => result.current.session as PasteSession;
    act(() => openPaste());
    expect(paste()).toMatchObject({ kind: "paste", text: "", shown: true });
    act(() => leaveImport());
    expect(result.current.session).toBeNull();
    act(() => openPaste());
    act(() => patchPaste({ text: "  Bugün denize gittik.  ", time: "14:00" }));
    act(() => leaveImport());
    expect(paste().shown).toBe(false);
    act(() => openPaste());
    expect(paste()).toMatchObject({ shown: true, text: "  Bugün denize gittik.  " });
    act(() => patchPaste({ date: "" }));
    await act(() => savePaste());
    expect(commandCalls("experience_import_text")).toHaveLength(0);
    act(() => patchPaste({ date: "2026-05-01" }));
    await act(() => savePaste());
    expect(commandCalls("experience_import_text")[0]?.args).toEqual({ text: "  Bugün denize gittik.  ", date: "2026-05-01", time: "14:00" });
    expect(result.current.session).toBeNull();
    expect(takeImported()).toEqual(["pasted-1"]);
  });

  test("a failed paste shows the error and clears it on edit", async () => {
    onCommand("experience_import_text", () => {
      throw { message: "too short" };
    });
    const { result } = renderHook(() => useExperienceImport());
    const paste = () => result.current.session as PasteSession;
    act(() => openPaste());
    act(() => patchPaste({ text: "x" }));
    await act(() => savePaste());
    expect(paste()).toMatchObject({ saving: false, error: "too short" });
    act(() => patchPaste({ text: "xy" }));
    expect(paste().error).toBeNull();
    act(() => showImport());
    act(() => closeImport());
    expect(result.current.session).toBeNull();
  });
});

describe("profile photo store", () => {
  test("loads once per profile and serves a stored photo", async () => {
    const photo = { path: "/p/a.jpg", updatedAt: 7, crop: { x: 0, y: 0, width: 1, height: 1 } };
    onCommand("get_profile_photo", photo);
    const { result, rerender } = renderHook(({ id }) => useProfilePhoto(id), { initialProps: { id: "p1" } });
    expect(result.current).toMatchObject({ photo: null, loaded: false });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.photo).toEqual(photo);
    rerender({ id: "p1" });
    expect(commandCalls("get_profile_photo")).toHaveLength(1);
    onCommand("get_profile_photo", () => {
      throw { message: "gone" };
    });
    rerender({ id: "p2" });
    await waitFor(() => expect(result.current).toMatchObject({ photo: null, loaded: true }));
    act(() => storeProfilePhoto("p2", photo as never));
    expect(result.current.photo).toEqual(photo);
    expect(profilePhotoUrl(photo as never)).toMatch(/a\.jpg\?v=7$/);
  });

  test("profile cards are cached per profile", async () => {
    onCommand("profile_photo_card", (args: unknown) => ({ id: (args as { profileId: string }).profileId }));
    expect(await profileCard("x")).toEqual({ id: "x" });
    expect(await profileCard("x")).toEqual({ id: "x" });
    expect(commandCalls("profile_photo_card")).toHaveLength(1);
    storeProfilePhoto("x", null);
    await profileCard("x");
    expect(commandCalls("profile_photo_card")).toHaveLength(2);
  });

  test("a failed card load is retried on the next request", async () => {
    let fail = true;
    onCommand("profile_photo_card", () => (fail ? Promise.reject({ message: "busy" }) : { id: "y" }));
    expect(await profileCard("y")).toBeNull();
    fail = false;
    expect(await profileCard("y")).toEqual({ id: "y" });
    expect(await profileCard("y")).toEqual({ id: "y" });
    expect(commandCalls("profile_photo_card")).toHaveLength(2);
  });
});

describe("chat unread", () => {
  test("refreshes on mount and on finished assistant messages, keeps the newest answer", async () => {
    let next = 3;
    onCommands({ chat_unread_count: () => next, chat_mark_read: 0 });
    const { result } = renderHook(() => useChatUnread("p1"));
    await waitFor(() => expect(result.current).toBe(3));
    next = 4;
    await act(async () => {
      await emit("chat://message", { role: "assistant", status: "streaming" });
    });
    expect(commandCalls("chat_unread_count")).toHaveLength(1);
    await act(async () => {
      await emit("chat://message", { role: "assistant", status: "done" });
    });
    await waitFor(() => expect(result.current).toBe(4));
    await act(() => markChatRead("s1"));
    expect(result.current).toBe(0);
    next = 9;
    await act(async () => {
      await emit("chat://sessions", null);
    });
    await waitFor(() => expect(result.current).toBe(9));
  });

  test("an older answer that arrives late does not overwrite a newer one", async () => {
    const slow = deferred<number>();
    let first = true;
    onCommand("chat_unread_count", () => {
      if (first) {
        first = false;
        return slow.promise;
      }
      return 2;
    });
    const { result } = renderHook(() => useChatUnread("p2"));
    await act(() => refreshChatUnread());
    expect(result.current).toBe(2);
    await act(async () => {
      slow.resolve(50);
      await slow.promise;
    });
    expect(result.current).toBe(2);
    onCommand("chat_unread_count", () => {
      throw new Error("offline");
    });
    await act(() => refreshChatUnread());
    expect(result.current).toBe(2);
  });
});

const exp = (over: Partial<Experience>): Experience => ({ id: "e1", occurredOn: "2026-01-01", startTime: null, source: "audio", sourceName: null, hasAudio: true, durationMs: 1000, status: "ready", stage: null, processedMs: 0, error: null, wordCount: 0, segmentCount: 0, preview: null, speakers: [], photoCount: 0, createdAt: 0, updatedAt: 0, ...over });

describe("useExperiences", () => {
  test("loads, merges progress and refreshes after change events", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let list = { items: [exp({ status: "processing" })], progress: [], modelsReady: true, transcriberReady: false };
    onCommands({ experiences_list: () => list, experience_resume: null });
    const { result } = renderHook(() => useExperiences());
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current).toMatchObject({ modelsReady: true, transcriberReady: false, error: null });
    await act(async () => {
      await emit("experience://progress", { id: "e1", stage: "transcribing", processedMs: 500, durationMs: 1000, etaMs: null, downloaded: 0, total: 0 });
    });
    expect(result.current.progress.get("e1")?.processedMs).toBe(500);
    await act(async () => {
      await emit("experience://changed", "e1");
      await emit("experience://changed", "e1");
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(commandCalls("experiences_list")).toHaveLength(2);
    expect(result.current.progress.get("e1")?.processedMs).toBe(500);
    list = { ...list, items: [exp({ status: "ready" })] };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(commandCalls("experiences_list")).toHaveLength(3);
    expect(result.current.progress.size).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(commandCalls("experiences_list")).toHaveLength(3);
  });

  test("overlapping refreshes run one after another and errors are kept", async () => {
    const gate = deferred<unknown>();
    let calls = 0;
    onCommands({
      experience_resume: null,
      experiences_list: () => {
        calls += 1;
        if (calls === 1) return gate.promise;
        throw { message: "db locked" };
      },
    });
    const { result } = renderHook(() => useExperiences());
    let a!: Promise<void>;
    let b!: Promise<void>;
    act(() => {
      a = result.current.refresh();
      b = result.current.refresh();
    });
    expect(a).toBe(b);
    await act(async () => {
      gate.resolve({ items: [], progress: [], modelsReady: false, transcriberReady: true });
      await b;
    });
    expect(calls).toBe(2);
    expect(result.current.error).toBe("db locked");
  });

  test("a failed resume is published to every reader", async () => {
    onCommand("experience_resume", () => {
      throw { message: "models missing" };
    });
    const { result } = renderHook(() => useResumeError());
    await act(async () => {
      resumeExperiences();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current).toBe("models missing");
    onCommand("experience_resume", null);
    await act(async () => {
      resumeExperiences();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current).toBeNull();
  });
});

describe("useEngramProgress", () => {
  test("reports percent and estimates time left once the write has run for a while", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const { result, rerender } = renderHook(({ active }) => useEngramProgress("export", active), { initialProps: { active: true } });
    await tick();
    await act(async () => {
      await emit("engram://progress", { op: "import", phase: "read", done: 1, total: 2 });
      await emit("engram://progress", { op: "export", phase: "prepare", done: 0, total: 0 });
    });
    expect(result.current).toMatchObject({ phase: "prepare", percent: null });
    await act(async () => {
      await emit("engram://progress", { op: "export", phase: "write", done: 0, total: 100 });
    });
    vi.advanceTimersByTime(2000);
    await act(async () => {
      await emit("engram://progress", { op: "export", phase: "write", done: 20, total: 100 });
    });
    expect(result.current.percent).toBe(20);
    expect(result.current.etaMs).toBeCloseTo(8000);
    rerender({ active: false });
    expect(result.current).toEqual({ phase: null, percent: null, done: 0, total: 0, etaMs: null });
  });
});

describe("brain live state", () => {
  test("the orb shows the strongest source and activity is a sorted key", () => {
    const orb = renderHook(() => useOrbMode());
    const activity = renderHook(() => useBrainActivity());
    act(() => {
      setOrbSource("chat:a", 1);
      setOrbSource("chat:b", 2);
      setOrbSource("chat:b", 2);
    });
    expect(orb.result.current).toBe(2);
    act(() => setOrbSource("chat:b", 0));
    expect(orb.result.current).toBe(1);
    act(() => clearOrbSources("chat:"));
    expect(orb.result.current).toBe(0);
    act(() => clearOrbSources("nothing:"));
    act(() => {
      setBrainActivity("voice", true);
      setBrainActivity("dna", true);
      setBrainActivity("dna", true);
    });
    expect(activity.result.current).toBe("dna,voice");
    act(() => {
      setBrainActivity("dna", false);
      setBrainActivity("voice", false);
    });
    expect(activity.result.current).toBe("");
  });
});
