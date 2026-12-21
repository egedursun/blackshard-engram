import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { Profile } from "@/lib/api";
import { formatMemoryDate } from "@/lib/format";
import { prefs } from "@/lib/utils";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { NOW } from "@/test/engram-fixtures";

import { AccountPage } from "./account-page";

const ID = "0123456789abcdef0123456789abcdef";
const base: Profile = { id: ID, displayName: "ilknur", createdAt: NOW - 86_400_000, lastSignedInAt: null, birthDate: null, passwordChangeRequired: false, language: "tr", gender: "female" } as Profile;

const stats = { summaries: 3, notes: 2, documents: 0, images: 0, audio: 0, videos: 0, packages: 0, files: 0, sessions: 4, messages: 20, artifacts: 1, drawings: 0, songs: 0, tasks: 1, triggers: 0 };

function backend(over: Record<string, unknown> = {}) {
  onCommands({
    data_stats: stats,
    notifications_get: { waiting: true, triggers: false, proactive: true, helpers: false },
    notifications_save: (args: unknown) => (args as { settings: unknown }).settings,
    engram_estimate: { bytes: 5 * 1024 * 1024, files: 12, lastExport: null },
    get_profile_photo: null,
    agent_memory_page: { items: [], total: 0 },
    agent_memory_stats: { summaries: 0, notes: 0, documents: 0, images: 0, artifacts: 0, people: 0, latest: null },
    tools_list: [],
    ...over,
  });
}

function Harness({ initial = base, onSignedOut = vi.fn(), onOpenAfter }: { initial?: Profile; onSignedOut?: () => void; onOpenAfter?: (page: "memories" | "experiences" | "people" | "writings") => void }) {
  const [profile, setProfile] = useState(initial);
  return <AccountPage profile={profile} onProfileChange={setProfile} onSignedOut={onSignedOut} faceReady={false} onOpenFace={() => undefined} onOpenAfter={onOpenAfter} />;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe.each(["tr", "en"] as const)("account page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("shows identity in groups with a locale-aware initial and copies the id", async () => {
    backend();
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole("heading", { name: t.account.title })).toBeInTheDocument();
    expect(screen.getByText(lang === "tr" ? "İ" : "I")).toBeInTheDocument();
    expect(screen.getByLabelText(ID)).toHaveTextContent("0123 4567 89ab cdef 0123 4567 89ab cdef".replace(/ /g, ""));
    await user.click(screen.getByRole("button", { name: t.common.copy }));
    expect(await screen.findByText(t.common.copied)).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(ID);
  });

  test("the memory section points to each Engram page's After view", async () => {
    backend();
    const onOpenAfter = vi.fn();
    const user = userEvent.setup();
    render(<Harness onOpenAfter={onOpenAfter} />);
    expect(await screen.findByText(t.account.memory.afterLinks)).toBeInTheDocument();
    for (const key of ["memories", "experiences", "people", "writings"] as const) {
      await user.click(screen.getByRole("button", { name: new RegExp(`^${t.shell.nav[key]}`) }));
      expect(onOpenAfter).toHaveBeenLastCalledWith(key);
    }
  });

  test("birth date and gender are saved through the backend", async () => {
    backend({ update_birth_date: (args: unknown) => ({ ...base, birthDate: (args as { birthDate: string }).birthDate }), update_gender: (args: unknown) => ({ ...base, gender: (args as { gender: string }).gender }) });
    const user = userEvent.setup();
    render(<Harness initial={{ ...base, birthDate: "1990-06-15" }} />);
    expect(screen.getByText(formatMemoryDate("1990-06-15"))).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: new RegExp(t.common.edit) })[1]);
    const save = screen.getByRole("button", { name: t.common.save });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: t.common.genders.male }));
    await waitFor(() => expect(commandCalls("update_gender")[0]?.args).toEqual({ gender: "male" }));
    await user.click(screen.getByRole("button", { name: t.common.cancel }));
    expect(screen.queryByRole("button", { name: t.common.save })).not.toBeInTheDocument();
  });
});

describe("account name", () => {
  test("the name is changed from the account page and a taken name is explained", async () => {
    let taken = true;
    backend({ update_name: (args: unknown) => (taken ? Promise.reject({ code: "validation", message: "Bu ad başka bir profilde kullanılıyor." }) : { ...base, displayName: (args as { name: string }).name }) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getAllByRole("button", { name: new RegExp(t.common.edit) })[0]);
    const field = screen.getByRole("textbox", { name: t.account.info.name });
    const save = screen.getByRole("button", { name: t.common.save });
    expect(save).toBeDisabled();
    await user.clear(field);
    await user.type(field, "   ");
    expect(save).toBeDisabled();
    await user.clear(field);
    await user.type(field, "  Yeni Ad ");
    await user.click(save);
    expect(await screen.findByText("Bu ad başka bir profilde kullanılıyor.")).toBeInTheDocument();
    expect(commandCalls("update_name")[0]?.args).toEqual({ name: "Yeni Ad" });
    taken = false;
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: t.account.info.name })).not.toBeInTheDocument());
    expect(screen.getAllByText("Yeni Ad").length).toBeGreaterThan(0);
  });
});

describe("account actions", () => {
  test("a password change validates locally and reports a wrong current password", async () => {
    setDeviceLanguage("en");
    let wrong = true;
    backend({ change_password: () => (wrong ? Promise.reject({ code: "auth", message: "Wrong password" }) : base) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: t.account.password.change }));
    const submit = screen.getByRole("button", { name: t.account.password.submit });
    await user.type(screen.getByLabelText(t.account.password.current), "eski-parola");
    const fields = document.querySelectorAll<HTMLInputElement>("input[id^=change-password]");
    await user.type(fields[0], "yeni-parola-123");
    await user.type(fields[1], "yeni-parola-124");
    expect(submit).toBeDisabled();
    await user.clear(fields[1]);
    await user.type(fields[1], "yeni-parola-123");
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(await screen.findByText("Wrong password")).toBeInTheDocument();
    wrong = false;
    await user.click(submit);
    expect(await screen.findByText(t.account.password.updated)).toBeInTheDocument();
    expect(commandCalls("change_password").at(-1)?.args).toEqual({ current: "eski-parola", next: "yeni-parola-123" });
  });

  test("switching signs out and locking goes through the lock confirmation", async () => {
    setDeviceLanguage("en");
    backend({ sign_out: null, collective_leave_sync: [], lock_profile: null });
    const onSignedOut = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSignedOut={onSignedOut} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.account.session.switchProfile) }));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: new RegExp(`^${t.account.session.lock}$`) }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.account.session.lockConfirm.action) }));
    await waitFor(() => expect(commandCalls("lock_profile")).toHaveLength(1));
    expect(onSignedOut).toHaveBeenCalledTimes(2);
  });

  test("a failing sign-out or quit is shown", async () => {
    setDeviceLanguage("en");
    backend({ sign_out: () => Promise.reject({ message: "busy" }), quit_app: () => Promise.reject({ message: "cannot quit" }) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.account.session.switchProfile) }));
    expect(await screen.findByText("busy")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(`^${t.account.session.quit}$`) }));
    expect(await screen.findByText("cannot quit")).toBeInTheDocument();
  });

  test("deleting the profile waits for the countdown, needs the password and clears its local state", async () => {
    setDeviceLanguage("en");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let wrong = true;
    backend({ delete_profile: () => (wrong ? Promise.reject({ message: "Wrong password" }) : null) });
    prefs.set(`blackshard.scroll.${ID}.overview`, "10");
    prefs.set("blackshard.language", "en");
    const onSignedOut = vi.fn();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Harness onSignedOut={onSignedOut} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.account.danger.deleteUser) }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(t.profiles.remove.passwordLabel("ilknur")), "parola");
    const confirm = within(dialog).getAllByRole("button").find((b) => b.getAttribute("type") === "submit")!;
    expect(confirm).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500);
    });
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(await within(dialog).findByText("Wrong password")).toBeInTheDocument();
    wrong = false;
    await user.type(within(dialog).getByLabelText(t.profiles.remove.passwordLabel("ilknur")), "parola");
    await user.click(confirm);
    await waitFor(() => expect(onSignedOut).toHaveBeenCalled());
    expect(prefs.get(`blackshard.scroll.${ID}.overview`)).toBeNull();
    expect(prefs.get("blackshard.language")).toBe("en");
  });

  test("notification switches save immediately and roll back on failure", async () => {
    setDeviceLanguage("en");
    backend();
    const user = userEvent.setup();
    render(<Harness />);
    const section = (await screen.findByText(t.account.notifications.title)).closest("section")!;
    const switches = await within(section).findAllByRole("switch");
    expect(switches[0]).toBeChecked();
    await user.click(switches[0]);
    await waitFor(() => expect(commandCalls("notifications_save")[0]?.args).toEqual({ settings: { waiting: false, triggers: false, proactive: true, helpers: false } }));
    onCommand("notifications_save", () => Promise.reject({ message: "read-only" }));
    await user.click(switches[1]);
    expect(await within(section).findByText("read-only")).toBeInTheDocument();
    expect(switches[1]).toBeChecked();
  });
});

describe("data cleanup", () => {
  test.each(["tr", "en"] as const)("clearing chats asks, then removes and shows the new counts (%s)", async (lang) => {
    setDeviceLanguage(lang);
    let fail = true;
    backend({ data_clear: (args: unknown) => (fail ? Promise.reject({ message: "locked" }) : { ...stats, sessions: 0, messages: 0, scope: (args as { scope: string }).scope }) });
    const user = userEvent.setup();
    render(<Harness />);
    const section = (await screen.findByText(t.account.cleanup.title)).closest("section")!;
    const row = within(section).getByText(t.account.cleanup.rows.chats.title).closest(".border-b") as HTMLElement;
    await waitFor(() => expect(within(row).getByText(t.account.cleanup.count("chats", 4))).toBeInTheDocument());
    await user.click(within(row).getByRole("button", { name: new RegExp(t.account.cleanup.delete) }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(t.account.cleanup.confirm.chats.title);
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.account.cleanup.confirm.chats.action) }));
    expect(await within(dialog).findByText("locked")).toBeInTheDocument();
    fail = false;
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.account.cleanup.confirm.chats.action) }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(commandCalls("data_clear").at(-1)?.args).toEqual({ scope: "chats" });
    await waitFor(() => expect(within(row).getByText(t.account.cleanup.count("chats", 0))).toBeInTheDocument());
  });
});

describe("notification rollback", () => {
  test("a failed save undoes only its own switch, not a later one", async () => {
    setDeviceLanguage("en");
    let rejectFirst!: (e: unknown) => void;
    let call = 0;
    backend({
      notifications_save: (args: unknown) => {
        call += 1;
        if (call === 1) return new Promise((_, reject) => (rejectFirst = reject));
        return (args as { settings: unknown }).settings;
      },
    });
    const user = userEvent.setup();
    render(<Harness />);
    const section = (await screen.findByText(t.account.notifications.title)).closest("section")!;
    const switches = await within(section).findAllByRole("switch");
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "true", "false", "false"]);
    await user.click(switches[0]);
    await user.click(switches[2]);
    await waitFor(() => expect(commandCalls("notifications_save")).toHaveLength(2));
    await act(async () => rejectFirst({ message: "read-only" }));
    expect(await within(section).findByText("read-only")).toBeInTheDocument();
    expect(switches[0]).toBeChecked();
    expect(switches[2]).toBeChecked();
  });
});

describe("memory after the clone, with real-shaped records", () => {
  test("a migrated summary from a Collective caller shows a human name and its story, never the raw ID or memo headers", async () => {
    setDeviceLanguage("tr");
    const id = "4d48d8627cc947af98846163ca2eb276";
    backend({
      agent_memory_page: {
        items: [
          {
            id: "m1",
            kind: "summary",
            sessionId: null,
            speaker: id,
            source: "collective",
            title: null,
            content: `**Konuştuğum kişi:** - Ege (kimliği ${id})\n**Olanlar:** Bana kapadokya gezisini anlattı.\n**Bekleyen:** yok`,
            mime: null,
            byteSize: 0,
            chars: 0,
            messageCount: 3,
            startedAt: null,
            lastMessageAt: NOW,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
        total: 1,
      },
    });
    render(<Harness />);
    const row = await screen.findByText(/kapadokya gezisini/);
    const list = row.closest("ul")!;
    expect(list.textContent).not.toMatch(/[0-9a-f]{32}/);
    expect(list.textContent).not.toMatch(/Konuştuğum kişi|\*\*/);
    expect(within(list).getByText(new RegExp(t.human.someoneViaCollective))).toBeInTheDocument();
  });
});
