import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { Profile } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";

import { EngramSection } from "./engram";
import { EngramImportDialog } from "./engram-import-dialog";
import { SwitchedOffDialog } from "./switched-off-dialog";

const profile = { id: "p".repeat(32), displayName: "Ege", createdAt: 0, lastSignedInAt: null, birthDate: null, passwordChangeRequired: false, language: "tr", gender: "male" } as Profile;

afterEach(() => setDeviceLanguage("tr"));

async function fillExport(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.type(within(dialog).getByLabelText(t.engram.export.passwordLabel), "hesap-parolasi");
  const fields = dialog.querySelectorAll<HTMLInputElement>("input[id^=engram-file-password]");
  await user.type(fields[0], "dosya-parolasi-1");
  await user.type(fields[1], "dosya-parolasi-1");
}

describe.each(["tr", "en"] as const)("engram export (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("verifies, asks where to save, shows progress and finishes", async () => {
    let finish!: () => void;
    onCommands({
      engram_estimate: { bytes: 3 * 1024 * 1024, files: 7, lastExport: null },
      engram_verify: null,
      engram_pick_save: "/Users/ege/Ege – yedek.blackshard",
      engram_export: () => new Promise<void>((r) => (finish = r)),
      engram_reveal: null,
    });
    const user = userEvent.setup();
    render(<EngramSection profile={profile} />);
    expect(await screen.findByText(t.engram.section.never)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.engram.section.action) }));
    const dialog = await screen.findByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: new RegExp(t.engram.export.submit) });
    expect(submit).toBeDisabled();
    await fillExport(user, dialog);
    const after = within(dialog).getByRole("switch", { name: t.engram.export.afterLabel });
    expect(after).toHaveAttribute("aria-checked", "false");
    await user.click(after);
    expect(after).toHaveAttribute("aria-checked", "true");
    await user.click(submit);
    expect(await within(dialog).findByText(t.engram.export.runningTitle)).toBeInTheDocument();
    expect(within(dialog).getByText("Ege – yedek.blackshard")).toBeInTheDocument();
    await act(async () => {
      await emit("engram://progress", { op: "export", phase: "write", done: 50, total: 100 });
    });
    await act(async () => finish());
    expect(await within(dialog).findByText(t.engram.export.doneTitle)).toBeInTheDocument();
    expect(commandCalls("engram_export")[0]?.args).toEqual({ path: "/Users/ege/Ege – yedek.blackshard", password: "hesap-parolasi", filePassword: "dosya-parolasi-1", includeAfter: true });
    expect(commandCalls("engram_pick_save")[0]?.args).toMatchObject({ suggested: expect.stringContaining("Ege") });
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.export.reveal) }));
    expect(commandCalls("engram_reveal")[0]?.args).toEqual({ path: "/Users/ege/Ege – yedek.blackshard" });
  });
});

describe("engram export edges", () => {
  test("a wrong password stays on the form and a cancelled save picker does nothing", async () => {
    setDeviceLanguage("en");
    let wrong = true;
    onCommands({ engram_estimate: { bytes: 1, files: 1, lastExport: Date.now() - 1000 }, engram_verify: () => (wrong ? Promise.reject({ code: "auth", message: "Wrong password" }) : null), engram_pick_save: null });
    const user = userEvent.setup();
    render(<EngramSection profile={profile} />);
    await user.click(await screen.findByRole("button", { name: new RegExp(t.engram.section.action) }));
    const dialog = await screen.findByRole("dialog");
    await fillExport(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.export.submit) }));
    expect(await within(dialog).findByText("Wrong password")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(t.engram.export.passwordLabel)).toHaveValue("");
    wrong = false;
    await user.type(within(dialog).getByLabelText(t.engram.export.passwordLabel), "x");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.export.submit) }));
    await waitFor(() => expect(commandCalls("engram_pick_save")).toHaveLength(1));
    expect(commandCalls("engram_export")).toHaveLength(0);
    expect(within(dialog).getByRole("button", { name: new RegExp(t.engram.export.submit) })).toBeInTheDocument();
  });

  test("a failed export can be retried and a cancel returns to the form", async () => {
    setDeviceLanguage("en");
    let mode: "fail" | "hang" = "fail";
    let reject!: (e: unknown) => void;
    onCommands({
      engram_estimate: () => Promise.reject({ message: "x" }),
      engram_verify: null,
      engram_pick_save: "/tmp/a.blackshard",
      engram_export: () => (mode === "fail" ? Promise.reject({ message: "Disk full" }) : new Promise((_, r) => (reject = r))),
      engram_cancel: () => {
        reject({ code: "cancelled", message: "Cancelled" });
        return null;
      },
    });
    const user = userEvent.setup();
    render(<EngramSection profile={profile} />);
    expect(await screen.findByText(t.engram.unmeasured)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.engram.section.action) }));
    const dialog = await screen.findByRole("dialog");
    await fillExport(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.export.submit) }));
    expect(await within(dialog).findByText("Disk full")).toBeInTheDocument();
    expect(commandCalls("engram_export")[0]?.args).toMatchObject({ includeAfter: false });
    mode = "hang";
    await user.click(within(dialog).getByRole("button", { name: t.common.retry }));
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.export.submit) }));
    await within(dialog).findByText(t.engram.export.runningTitle);
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.transfer.cancel) }));
    expect(await within(dialog).findByRole("button", { name: new RegExp(t.engram.export.submit) })).toBeInTheDocument();
  });
});

describe("engram import", () => {
  const preview = { name: "Ege", birthDate: "1990-06-15", exportedAt: Date.now() - 86_400_000, appVersion: "0.5.0", fileBytes: 10, stats: { answers: 5, memories: 2, writings: 1, experiences: 0, photos: 3, chats: 4, bytes: 2048, voice: true, face: false, body: false } };

  test.each(["tr", "en"] as const)("unlocks, previews and imports then signs in (%s)", async (lang) => {
    setDeviceLanguage(lang);
    onCommands({ engram_inspect: preview, engram_import: { ...profile, id: "n".repeat(32) }, sign_in: { ...profile, id: "n".repeat(32) } });
    const onImported = vi.fn();
    const user = userEvent.setup();
    render(<EngramImportDialog path="/x/yedek.blackshard" onClose={vi.fn()} onImported={onImported} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("yedek.blackshard")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(t.engram.import.passwordLabel), "parola");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.import.unlock) }));
    expect((await within(dialog).findAllByText(t.engram.preview.answers(5))).length).toBeGreaterThan(0);
    expect(within(dialog).getByText(t.engram.preview.voiceYes)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(`^${t.engram.import.submit}`) }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(expect.objectContaining({ id: "n".repeat(32) })));
    expect(commandCalls("sign_in")[0]?.args).toEqual({ profileId: "n".repeat(32), password: "parola" });
  });

  test("a wrong password clears the field and a failed import is shown", async () => {
    setDeviceLanguage("en");
    let wrong = true;
    onCommands({ engram_inspect: () => (wrong ? Promise.reject({ message: "Wrong password" }) : preview), engram_import: () => Promise.reject({ message: "Already imported" }) });
    const user = userEvent.setup();
    render(<EngramImportDialog path="/x/y.blackshard" onClose={vi.fn()} onImported={vi.fn()} />);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(t.engram.import.passwordLabel), "a");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.import.unlock) }));
    expect(await within(dialog).findByText("Wrong password")).toBeInTheDocument();
    wrong = false;
    await user.type(within(dialog).getByLabelText(t.engram.import.passwordLabel), "b");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.engram.import.unlock) }));
    await user.click(await within(dialog).findByRole("button", { name: new RegExp(`^${t.engram.import.submit}`) }));
    expect(await within(dialog).findByText("Already imported")).toBeInTheDocument();
  });
});

describe("switched-off notice", () => {
  test("lists what was switched off, opens a place and is marked as seen", async () => {
    setDeviceLanguage("en");
    onCommands({ engram_switched_off: { specters: true, server: false, keys: 2, computer: false, servers: 0, triggers: 1, rules: 0 }, engram_switched_off_seen: null });
    const onOpenPlace = vi.fn();
    const user = userEvent.setup();
    render(<SwitchedOffDialog onOpenPlace={onOpenPlace} />);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(t.engram.switchedOff.specters)).toBeInTheDocument();
    expect(within(dialog).getByText(t.engram.switchedOff.keys(2))).toBeInTheDocument();
    expect(within(dialog).getByText(t.engram.switchedOff.triggers(1))).toBeInTheDocument();
    expect(within(dialog).queryByText(t.engram.switchedOff.server)).not.toBeInTheDocument();
    await user.click(within(dialog).getAllByRole("button", { name: new RegExp(t.engram.switchedOff.open) })[0]);
    expect(onOpenPlace).toHaveBeenCalledWith("specters");
    await waitFor(() => expect(commandCalls("engram_switched_off_seen")).toHaveLength(1));
  });

  test("nothing switched off shows nothing", async () => {
    onCommands({ engram_switched_off: null });
    render(<SwitchedOffDialog onOpenPlace={vi.fn()} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
