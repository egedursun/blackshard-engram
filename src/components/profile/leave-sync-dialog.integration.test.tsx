import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/test/heavy-page";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { leaveAfterSync } from "@/lib/leave";
import { api } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";
import { LeaveSyncDialog } from "./leave-sync-dialog";

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe.each(["tr", "en"] as const)("leave sync dialog (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("waits for the sync and then locks", async () => {
    let running = ["p1"];
    onCommands({ collective_leave_sync: ["p1"], collective_running: () => running, lock_profile: null });
    render(<LeaveSyncDialog />);
    let done = false;
    const leaving = leaveAfterSync("lock", () => api.collectiveLeaveSync(false), () => api.lockProfile()).then(() => (done = true));
    await flush();
    expect(screen.getByText(t.collective.leave.lock.title)).toBeInTheDocument();
    await act(async () => {
      await emit("collective://sync", { profileId: "p1", phase: "upload", done: 1, total: 4 });
    });
    expect(screen.getByText(t.collective.sync.uploaded(1, 4))).toBeInTheDocument();
    await flush(700);
    expect(commandCalls("lock_profile")).toHaveLength(0);
    running = [];
    await flush(700);
    await leaving;
    expect(done).toBe(true);
    expect(commandCalls("lock_profile")).toHaveLength(1);
    expect(screen.queryByText(t.collective.leave.lock.title)).not.toBeInTheDocument();
  });

  test("a failed lock stops retrying and can be cancelled", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    onCommands({
      collective_leave_sync: ["p1"],
      collective_running: [],
      lock_profile: () => {
        throw { code: "io", message: "disk busy" };
      },
    });
    render(<LeaveSyncDialog />);
    const outcome = leaveAfterSync("lock", () => api.collectiveLeaveSync(false), () => api.lockProfile()).then(
      () => "locked",
      (err: unknown) => (err as { message: string }).message,
    );
    await flush(700);
    expect(await screen.findByRole("alert")).toHaveTextContent("disk busy");
    await flush(5000);
    expect(commandCalls("lock_profile")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: t.common.cancel }));
    expect(await outcome).toBe("disk busy");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("the skip button leaves without waiting", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    onCommands({ collective_leave_sync: ["p1"], collective_running: ["p1"], quit_now: null });
    render(<LeaveSyncDialog />);
    const leaving = leaveAfterSync("quit", () => api.collectiveLeaveSync(true), () => api.quitNow());
    await flush();
    await user.click(screen.getByRole("button", { name: new RegExp(t.collective.leave.quit.skip) }));
    await leaving;
    expect(commandCalls("quit_now")).toHaveLength(1);
  });

  test("the backend's leave event starts a quit with sync", async () => {
    onCommands({ collective_leave_sync: [], quit_now: null });
    render(<LeaveSyncDialog />);
    await flush();
    await act(async () => {
      await emit("collective://leave", "quit");
    });
    await flush();
    expect(commandCalls("collective_leave_sync")[0]?.args).toEqual({ all: true });
    expect(commandCalls("quit_now")).toHaveLength(1);
  });
});
