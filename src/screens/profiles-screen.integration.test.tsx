import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { fixture, installBackend } from "@/test/backend";
import { onCommand } from "@/test/ipc";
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
});
