import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { fire, fixture, installBackend } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";
import { ProfilesScreen } from "./ProfilesScreen";

describe.each(["tr", "en"] as const)("profiles screen (%s)", (lang) => {
  beforeEach(() => {
    setDeviceLanguage(lang);
    installBackend();
  });

  test("a list that fails to load says so with a retry, never an empty list", async () => {
    const users = fixture("list_profiles");
    let fail = true;
    onCommand("list_profiles", () => (fail ? Promise.reject({ kind: "io", message: "disk busy" }) : users));
    render(<ProfilesScreen onSignedIn={() => undefined} />);
    expect(await screen.findByText(t.profiles.users.loadFailed)).toBeInTheDocument();
    expect(screen.queryByText(t.profiles.users.emptyTitle)).not.toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findByText(users[0].displayName)).toBeInTheDocument();
    expect(screen.queryByText(t.profiles.users.loadFailed)).not.toBeInTheDocument();
  });

  test("a locked profile that Engram World is knocking on says so in one line, and the line leaves once World stops or the profile opens", async () => {
    const [first, second] = fixture("list_profiles");
    onCommand("profile_runtimes", [
      { id: first.id, open: false, unseen: 0, worldWaiting: true },
      { id: second.id, open: false, unseen: 0, worldWaiting: false },
    ]);
    render(<ProfilesScreen onSignedIn={() => undefined} />);
    const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;
    await waitFor(() => expect(within(row(first.displayName)).getByText(t.profiles.users.worldWaiting)).toBeInTheDocument());
    expect(t.profiles.users.worldWaiting).toBe(lang === "tr" ? "Engram World seni bekliyor" : "Engram World is waiting for you");
    expect(within(row(second.displayName)).queryByText(t.profiles.users.worldWaiting)).not.toBeInTheDocument();
    expect(document.querySelectorAll("[data-world-waiting]")).toHaveLength(1);
    const asked = commandCalls("profile_runtimes").length;
    onCommand("profile_runtimes", [
      { id: first.id, open: true, unseen: 0, worldWaiting: true },
      { id: second.id, open: false, unseen: 0, worldWaiting: false },
    ]);
    await fire("profiles://changed", null);
    await waitFor(() => expect(commandCalls("profile_runtimes").length).toBeGreaterThan(asked));
    await waitFor(() => expect(document.querySelectorAll("[data-world-waiting]")).toHaveLength(0));
  });
});
