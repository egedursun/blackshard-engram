import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi, onTestFinished } from "vitest";

import { useAction, errorText } from "@/lib/use-action";
import { useCountdown } from "@/lib/use-countdown";
import { usePaged } from "@/lib/use-paged";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useLatched } from "@/lib/use-latched";
import { useAwake } from "@/lib/use-awake";
import { useCountUp } from "@/lib/use-count-up";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { useDelayedFlag } from "@/lib/search-view";
import { subscribe, useTransferProgress } from "@/lib/use-transfer";
import { finishLeave, leaveAfterSync, useLeaveRequest } from "@/lib/leave";
import { requestSettings, takeSettingsRequest } from "@/lib/settings-request";
import { releaseStuckModals } from "@/lib/modal-guard";
import { retryUiLanguage, syncUiLanguage, useUiLanguageError } from "@/lib/ui-language-sync";
import { commandCalls, onCommand } from "@/test/ipc";
import { prefs } from "@/lib/utils";

const isNumber = (v: unknown): v is number => typeof v === "number";

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useAction", () => {
  test("tracks busy and error for the latest run only", async () => {
    const { result } = renderHook(() => useAction());
    const first = deferred();
    const second = deferred();
    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.run(() => first.promise);
    });
    expect(result.current.busy).toBe(true);
    act(() => {
      p2 = result.current.run(() => second.promise);
    });
    await act(async () => {
      first.reject({ code: "x", message: "old failure" });
      expect(await p1).toBe(false);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.busy).toBe(true);
    await act(async () => {
      second.reject("new failure");
      expect(await p2).toBe(false);
    });
    expect(result.current.error).toBe("new failure");
    expect(result.current.busy).toBe(false);
    act(() => result.current.clear());
    expect(result.current.error).toBeNull();
    await act(async () => {
      expect(await result.current.run(async () => 1)).toBe(true);
    });
    act(() => result.current.fail("manual"));
    expect(result.current.error).toBe("manual");
    expect(errorText({ message: "m" })).toBe("m");
  });
});

describe("useCountdown", () => {
  test("counts down by wall clock and resets when inactive", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ active }) => useCountdown(active, 3), { initialProps: { active: true } });
    expect(result.current).toBe(3);
    act(() => vi.advanceTimersByTime(1100));
    expect(result.current).toBe(2);
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current).toBe(0);
    rerender({ active: false });
    expect(result.current).toBe(3);
  });
});

describe("usePaged", () => {
  const items = Array.from({ length: 25 }, (_, i) => i);

  test("pages, clamps and follows focus", () => {
    const { result, rerender } = renderHook(({ list, focus, key }) => usePaged(list, 10, focus, key), { initialProps: { list: items, focus: -1, key: "a" } });
    expect(result.current).toMatchObject({ page: 1, pageCount: 3, visible: items.slice(0, 10) });
    act(() => result.current.setPage(3));
    expect(result.current.visible).toEqual([20, 21, 22, 23, 24]);
    rerender({ list: items.slice(0, 12), focus: -1, key: "a" });
    expect(result.current).toMatchObject({ page: 2, pageCount: 2, visible: [10, 11] });
    rerender({ list: items, focus: 21, key: "a" });
    expect(result.current.page).toBe(3);
    rerender({ list: items, focus: -1, key: "b" });
    expect(result.current.page).toBe(1);
    rerender({ list: items, focus: 15, key: "c" });
    expect(result.current.page).toBe(2);
    rerender({ list: [], focus: -1, key: "c" });
    expect(result.current).toMatchObject({ page: 1, pageCount: 1, visible: [] });
  });
});

describe("usePersistentState", () => {
  test("reads a valid saved value, ignores broken ones and saves changes", () => {
    prefs.set("k", "5");
    const { result } = renderHook(() => usePersistentState("k", 1, isNumber));
    expect(result.current[0]).toBe(5);
    act(() => result.current[1](7));
    expect(prefs.get("k")).toBe("7");
    prefs.set("bad", "{nope");
    expect(renderHook(() => usePersistentState("bad", 1, isNumber)).result.current[0]).toBe(1);
    prefs.set("wrong", '"text"');
    expect(renderHook(() => usePersistentState("wrong", 1, isNumber)).result.current[0]).toBe(1);
    expect(renderHook(() => usePersistentState("none", 9, isNumber)).result.current[0]).toBe(9);
  });
});

describe("useLatched", () => {
  test("keeps the last non-null value", () => {
    const { result, rerender } = renderHook(({ v }) => useLatched(v), { initialProps: { v: null as string | null } });
    expect(result.current).toBeNull();
    rerender({ v: "a" });
    rerender({ v: null });
    expect(result.current).toBe("a");
    rerender({ v: "b" });
    expect(result.current).toBe("b");
  });
});

describe("useAwake", () => {
  test("follows focus and visibility", () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { result } = renderHook(() => useAwake());
    expect(result.current).toBe(true);
    focus.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(result.current).toBe(false);
    focus.mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(true);
  });
});

describe("useCountUp", () => {
  test("eases to the target on animation frames", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const { result, rerender } = renderHook(({ n }) => useCountUp(n, 100), { initialProps: { n: 50 } });
    expect(result.current).toBe(0);
    act(() => vi.advanceTimersByTime(50));
    expect(result.current).toBeGreaterThan(0);
    expect(result.current).toBeLessThan(50);
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toBe(50);
    rerender({ n: 50 });
    expect(result.current).toBe(50);
  });

  test("jumps straight there when motion is reduced", () => {
    const media = vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const { result } = renderHook(() => useCountUp(12));
    expect(result.current).toBe(12);
    media.mockRestore();
  });
});

describe("useScrollMemory", () => {
  function scroller() {
    const el = document.createElement("div");
    let top = 0;
    Object.defineProperty(el, "scrollTop", { get: () => top, set: (v: number) => (top = v), configurable: true });
    return el;
  }

  test("restores the saved position, saves after scrolling and on unmount", () => {
    vi.useFakeTimers();
    prefs.set("scroll.k", "120");
    const el = scroller();
    const { unmount } = renderHook(() => {
      const ref = useScrollMemory<HTMLDivElement>("scroll.k");
      ref.current = el;
      return ref;
    });
    expect(el.scrollTop).toBe(120);
    el.scrollTop = 300;
    el.dispatchEvent(new Event("scroll"));
    expect(prefs.get("scroll.k")).toBe("120");
    act(() => vi.advanceTimersByTime(150));
    expect(prefs.get("scroll.k")).toBe("300");
    el.scrollTop = 310.6;
    unmount();
    expect(prefs.get("scroll.k")).toBe("311");
  });

  test("does nothing without an element and ignores garbage", () => {
    prefs.set("scroll.g", "nope");
    const el = scroller();
    renderHook(() => {
      const ref = useScrollMemory<HTMLDivElement>("scroll.g");
      ref.current = el;
      return ref;
    });
    expect(el.scrollTop).toBe(0);
    expect(() => renderHook(() => useScrollMemory<HTMLDivElement>("scroll.none"))).not.toThrow();
  });
});

describe("useDelayedFlag", () => {
  test("only shows a flag that stays on for the delay", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ on }) => useDelayedFlag(on, 300), { initialProps: { on: true } });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(299));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
    rerender({ on: false });
    expect(result.current).toBe(false);
  });
});

describe("useTransferProgress", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));

  test("batches updates and measures rate and remaining time", () => {
    const { result } = renderHook(() => useTransferProgress<{ downloadedBytes: number; totalBytes: number }>());
    act(() => result.current.push({ downloadedBytes: 0, totalBytes: 10_000 }));
    expect(result.current.progress).toBeNull();
    act(() => vi.advanceTimersByTime(250));
    expect(result.current.progress).toEqual({ downloadedBytes: 0, totalBytes: 10_000 });
    expect(result.current.stats).toEqual({ bytesPerSecond: null, etaMs: null });
    act(() => vi.advanceTimersByTime(1750));
    act(() => result.current.push({ downloadedBytes: 4000, totalBytes: 10_000 }));
    act(() => vi.advanceTimersByTime(250));
    expect(result.current.stats.bytesPerSecond).toBeCloseTo(2000);
    expect(result.current.stats.etaMs).toBeCloseTo(3000);
  });

  test("a restart or an unmeasured stage clears the history", () => {
    const { result } = renderHook(() => useTransferProgress<{ downloadedBytes: number; totalBytes: number }>());
    act(() => result.current.push({ downloadedBytes: 5000, totalBytes: 10_000 }));
    act(() => vi.advanceTimersByTime(2000));
    act(() => result.current.push({ downloadedBytes: 100, totalBytes: 10_000 }));
    act(() => vi.advanceTimersByTime(250));
    expect(result.current.stats.bytesPerSecond).toBeNull();
    act(() => result.current.push({ downloadedBytes: 100, totalBytes: 10_000 }, false));
    act(() => vi.advanceTimersByTime(250));
    expect(result.current.stats.bytesPerSecond).toBeNull();
    act(() => result.current.push({ downloadedBytes: 10_000, totalBytes: 10_000 }));
    act(() => result.current.reset());
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.progress).toBeNull();
  });

  test("subscribe unlistens even when stopped before registration resolves", async () => {
    const unlisten = vi.fn();
    const gate = deferred<() => void>();
    const stop = subscribe(gate.promise);
    stop();
    gate.resolve(unlisten);
    await gate.promise;
    await Promise.resolve();
    expect(unlisten).toHaveBeenCalledTimes(1);
    const later = vi.fn();
    const stop2 = subscribe(Promise.resolve(later));
    await Promise.resolve();
    await Promise.resolve();
    stop2();
    expect(later).toHaveBeenCalledTimes(1);
  });
});

describe("leave requests", () => {
  test("without profiles to sync it proceeds at once", async () => {
    const proceed = vi.fn(async () => undefined);
    await leaveAfterSync("quit", async () => [], proceed);
    await leaveAfterSync("quit", async () => Promise.reject(new Error("offline")), proceed);
    expect(proceed).toHaveBeenCalledTimes(2);
  });

  test("with profiles it waits for the dialog to proceed", async () => {
    const { result } = renderHook(() => useLeaveRequest());
    const proceed = vi.fn(async () => undefined);
    let done = false;
    let leaving!: Promise<void>;
    await act(async () => {
      leaving = leaveAfterSync("lock", async () => ["p1"], proceed).then(() => {
        done = true;
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current).toMatchObject({ kind: "lock", profiles: ["p1"] });
    expect(done).toBe(false);
    await act(async () => {
      await result.current?.proceed();
      await leaving;
    });
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(done).toBe(true);
    act(() => finishLeave());
    expect(result.current).toBeNull();
  });
});

describe("one-shot stores", () => {
  test("a settings request is taken once", () => {
    requestSettings("tools" as never);
    expect(takeSettingsRequest()).toBe("tools");
    expect(takeSettingsRequest()).toBeNull();
  });

  test("the UI language sync keeps only the latest result", async () => {
    const gates: Record<string, ReturnType<typeof deferred>> = { tr: deferred(), en: deferred() };
    onCommand("set_ui_language", (args: unknown) => gates[(args as { language: string }).language].promise);
    const { result } = renderHook(() => useUiLanguageError());
    await act(async () => {
      syncUiLanguage("tr");
      syncUiLanguage("en");
      gates.tr.reject({ message: "stale" });
      await gates.tr.promise.catch(() => undefined);
      await Promise.resolve();
    });
    expect(result.current).toBeNull();
    await act(async () => {
      gates.en.reject({ message: "disk full" });
      await gates.en.promise.catch(() => undefined);
      await Promise.resolve();
    });
    expect(result.current).toBe("disk full");
    gates.en = deferred();
    await act(async () => {
      retryUiLanguage();
      gates.en.resolve(undefined);
      await gates.en.promise;
      await Promise.resolve();
    });
    expect(result.current).toBeNull();
    expect(commandCalls("set_ui_language").map((c) => c.args)).toEqual([{ language: "tr" }, { language: "en" }, { language: "en" }]);
  });

  test("a body left without pointer events is released once no modal is open", async () => {
    vi.useFakeTimers();
    const stop = releaseStuckModals();
    onTestFinished(stop);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    document.body.appendChild(dialog);
    document.body.style.pointerEvents = "none";
    await vi.advanceTimersByTimeAsync(500);
    expect(document.body.style.pointerEvents).toBe("none");
    dialog.remove();
    await vi.advanceTimersByTimeAsync(500);
    expect(document.body.style.pointerEvents).toBe("");
  });

  test("a stopped guard drops its pending release and watches nothing more", async () => {
    vi.useFakeTimers();
    const stop = releaseStuckModals();
    document.body.style.pointerEvents = "none";
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    document.body.style.pointerEvents = "auto";
    document.body.style.pointerEvents = "none";
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(document.body.style.pointerEvents).toBe("none");
    stop();
  });

  test("leaving the page stops the guard", async () => {
    vi.useFakeTimers();
    releaseStuckModals();
    window.dispatchEvent(new Event("pagehide"));
    document.body.style.pointerEvents = "none";
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });
});
