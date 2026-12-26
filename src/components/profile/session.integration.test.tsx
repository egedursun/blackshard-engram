import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { Profile } from "@/lib/api";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

import { AccountMenu } from "./account-menu";
import { SignInDialog } from "./sign-in-dialog";

const profile = (id: string, name: string, over: Partial<Profile> = {}) => ({ id, displayName: name, createdAt: 0, lastSignedInAt: null, birthDate: null, passwordChangeRequired: false, language: "tr", gender: "other", ...over }) as Profile;
const ME = profile("a".repeat(32), "ilknur");
const OTHER = profile("b".repeat(32), "Ömer");

beforeEach(() => onCommands({ profile_photo_card: null }));
afterEach(() => setDeviceLanguage("tr"));

describe.each(["tr", "en"] as const)("sign in (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a wrong password is reported and cleared, the right one signs in", async () => {
    let wrong = true;
    onCommands({ sign_in: () => (wrong ? Promise.reject({ code: "auth", message: "Wrong password" }) : ME) });
    const onSignedIn = vi.fn();
    const user = userEvent.setup();
    render(<SignInDialog profile={ME} onClose={vi.fn()} onSignedIn={onSignedIn} />);
    expect(screen.getByText(lang === "tr" ? "İ" : "I")).toBeInTheDocument();
    const box = screen.getByLabelText(t.profiles.signIn.password);
    await user.type(box, "yanlis{Enter}");
    expect(await screen.findByText("Wrong password")).toBeInTheDocument();
    expect(box).toHaveValue("");
    wrong = false;
    await user.type(box, "dogru");
    expect(screen.queryByText("Wrong password")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.profiles.signIn.submit) }));
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(ME));
    expect(commandCalls("sign_in").at(-1)?.args).toEqual({ profileId: ME.id, password: "dogru" });
  });
});

describe("sign in with a temporary password", () => {
  test("requires a new password before continuing and signs out when abandoned", async () => {
    setDeviceLanguage("en");
    onCommands({ sign_in: { ...ME, passwordChangeRequired: true }, change_password: ME, sign_out: null });
    const onSignedIn = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<SignInDialog profile={ME} onClose={onClose} onSignedIn={onSignedIn} />);
    await user.type(screen.getByLabelText(t.profiles.signIn.password), "gecici{Enter}");
    expect(await screen.findByText(t.profiles.signIn.renewTitle)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(commandCalls("sign_out")).toHaveLength(1);
    expect(onSignedIn).not.toHaveBeenCalled();
    rerender(<SignInDialog profile={null} onClose={onClose} onSignedIn={onSignedIn} />);
    rerender(<SignInDialog profile={{ ...ME }} onClose={onClose} onSignedIn={onSignedIn} />);
    await user.type(screen.getByLabelText(t.profiles.signIn.password), "gecici{Enter}");
    await screen.findByText(t.profiles.signIn.renewTitle);
    const fields = document.querySelectorAll<HTMLInputElement>("input[type=password]");
    await user.type(fields[0], "kendi-parolam-1");
    await user.type(fields[1], "kendi-parolam-1");
    await user.click(screen.getByRole("button", { name: new RegExp(t.profiles.signIn.saveAndContinue) }));
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(ME));
    expect(commandCalls("change_password")[0]?.args).toEqual({ current: "gecici", next: "kendi-parolam-1" });
  });
});

describe("account menu", () => {
  function setup(over: Record<string, unknown> = {}) {
    onCommands({
      list_profiles: [ME, OTHER],
      profile_runtimes: [
        { id: ME.id, open: true, unseen: 0 },
        { id: OTHER.id, open: true, unseen: 12 },
      ],
      sign_out: null,
      collective_leave_sync: [],
      lock_profile: null,
      quit_app: null,
      ...over,
    });
    const props = { onOpenAccount: vi.fn(), onLeave: vi.fn(), onError: vi.fn() };
    render(<AccountMenu profile={ME} current disabled={false} {...props} />);
    return props;
  }

  test.each(["tr", "en"] as const)("lists other open profiles with unseen counts and switches to one (%s)", async (lang) => {
    setDeviceLanguage(lang);
    const props = setup();
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: t.shell.accountMenu.label });
    await waitFor(() => expect(within(trigger).getByLabelText(t.profiles.users.unseen(12))).toBeInTheDocument());
    await user.click(trigger);
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("9+")).toBeInTheDocument();
    await user.click(within(menu).getByText("Ömer"));
    await waitFor(() => expect(props.onLeave).toHaveBeenCalledWith(OTHER.id));
    expect(commandCalls("sign_out")).toHaveLength(1);
  });

  test.each(["tr", "en"] as const)("shows a locked profile Engram World is waiting for and opens its sign-in (%s)", async (lang) => {
    setDeviceLanguage(lang);
    const props = setup({
      list_profiles: [ME, OTHER, profile("c".repeat(32), "Venera")],
      profile_runtimes: [
        { id: ME.id, open: true, unseen: 0, worldWaiting: false },
        { id: OTHER.id, open: false, unseen: 0, worldWaiting: false },
        { id: "c".repeat(32), open: false, unseen: 0, worldWaiting: true },
      ],
    });
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: t.shell.accountMenu.label });
    await waitFor(() => expect(within(trigger).getByLabelText(t.shell.accountMenu.worldWaitingFor("Venera"))).toBeInTheDocument());
    await user.click(trigger);
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText(t.shell.accountMenu.worldWaiting)).toBeInTheDocument();
    const item = within(menu).getByText("Venera").closest("[data-world-waiting]") as HTMLElement;
    expect(within(item).getByText(t.profiles.users.worldWaiting)).toBeInTheDocument();
    expect(within(menu).queryByText("Ömer"), "a locked profile World isn't waiting for stays out").not.toBeInTheDocument();
    await user.click(item);
    await waitFor(() => expect(props.onLeave).toHaveBeenCalledWith("c".repeat(32)));
  });

  test("account, lock and quit actions", async () => {
    setDeviceLanguage("en");
    const props = setup({ quit_app: () => Promise.reject({ message: "busy" }) });
    const user = userEvent.setup();
    const open = async () => {
      await user.click(screen.getByRole("button", { name: t.shell.accountMenu.label }));
      return screen.findByRole("menu");
    };
    await user.click(within(await open()).getByText(t.shell.accountMenu.account));
    expect(props.onOpenAccount).toHaveBeenCalled();
    await user.click(within(await open()).getByText(t.shell.accountMenu.quit));
    await waitFor(() => expect(props.onError).toHaveBeenCalledWith("busy"));
    await user.click(within(await open()).getByText(t.shell.accountMenu.lock));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.account.session.lockConfirm.action) }));
    await waitFor(() => expect(commandCalls("lock_profile")).toHaveLength(1));
    expect(props.onLeave).toHaveBeenCalledWith(undefined);
  });

  test("a profile change event refreshes the list and a failed switch reports it", async () => {
    setDeviceLanguage("en");
    const props = setup({ profile_runtimes: [{ id: ME.id, open: true, unseen: 0 }], sign_out: () => Promise.reject({ message: "locked" }) });
    const user = userEvent.setup();
    await waitFor(() => expect(commandCalls("profile_runtimes")).toHaveLength(1));
    onCommand("profile_runtimes", [{ id: OTHER.id, open: true, unseen: 1 }]);
    await emit("profiles://changed", null);
    await waitFor(() => expect(commandCalls("profile_runtimes")).toHaveLength(2));
    await waitFor(() => expect(within(screen.getByRole("button", { name: t.shell.accountMenu.label })).getByLabelText(t.profiles.users.unseen(1))).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: t.shell.accountMenu.label }));
    const menu = await screen.findByRole("menu");
    await user.click(within(menu).getByText(t.shell.accountMenu.switchProfile));
    await waitFor(() => expect(props.onError).toHaveBeenCalledWith("locked"));
  });
});
