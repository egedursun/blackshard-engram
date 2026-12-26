import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import App, { expectProfile } from "@/App";
import { setDeviceLanguage, t } from "@/i18n";
import type { Profile } from "@/lib/api";
import { APP_VERSION } from "@/lib/version";
import { fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

const user = userEvent.setup({ delay: null });
const profiles = fixture("list_profiles") as Profile[];
const elif = profiles[0];

function boot(over: Record<string, unknown> = {}) {
  installBackend({
    startup_status: { newerData: false },
    terms_status: { acceptedVersion: APP_VERSION, currentVersion: APP_VERSION },
    terms_accept: { acceptedVersion: APP_VERSION, currentVersion: APP_VERSION },
    set_ui_language: null,
    active_profile: null,
    collective_running: [],
    ...over,
  });
  return render(<App />);
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => expectProfile("signed-out"));

describe("app start", () => {
  test("a newer data format asks to update and can quit", async () => {
    onCommand("quit_now", null);
    boot({ startup_status: { newerData: true } });
    expect(await screen.findByText(t.profiles.newerData.title)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.profiles.newerData.quit) }));
    expect(commandCalls("quit_now")).toHaveLength(1);
  });

  test(
    "the update screen runs the update itself and explains what happens",
    inLanguages(async () => {
      const ready = fixture("updates_status");
      onCommand("updates_install", () => ({ ...ready, phase: "checking", asked: true, installWhenReady: true }));
      const view = boot({ startup_status: { newerData: true } });
      await user.click(await screen.findByRole("button", { name: new RegExp(t.updates.gate.now) }));
      expect(commandCalls("updates_install").length).toBeGreaterThan(0);
      expect(await screen.findByText(t.updates.gate.checking)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(t.updates.gate.now) })).toBeDisabled();
      await fire("updates://status", { ...ready, phase: "downloading", version: "0.6.0", downloaded: 30, total: 100, installWhenReady: true });
      expect(screen.getByText(t.updates.gate.downloadingPercent(30))).toBeInTheDocument();
      await fire("updates://status", { ...ready, phase: "installing", version: "0.6.0" });
      expect(screen.getByText(t.updates.gate.installing)).toBeInTheDocument();
      await fire("updates://status", { ...ready, phase: "ready", version: "0.6.0", failure: "disk", asked: true });
      expect(screen.getByText(t.updates.failures.disk)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: new RegExp(t.common.retry) })).not.toBeInTheDocument();
      const calls = commandCalls("updates_install").length;
      await user.click(screen.getByRole("button", { name: new RegExp(t.updates.gate.now) }));
      expect(commandCalls("updates_install").length).toBe(calls + 1);
      await fire("updates://status", { ...ready, phase: "current" });
      expect(screen.getByText(t.updates.gate.current)).toBeInTheDocument();
      await fire("updates://status", { ...ready, phase: "available", version: "0.6.0", selfUpdate: false });
      expect(screen.getByRole("button", { name: new RegExp(t.updates.notice.openPage) })).toBeInTheDocument();
      view.unmount();
    }),
  );

  test(
    "the update screen says what an update already under way is doing before anything is clicked",
    inLanguages(async () => {
      const ready = fixture("updates_status");
      const view = boot({ startup_status: { newerData: true }, updates_status: { ...ready, phase: "downloading", version: "0.6.0", downloaded: 40, total: 100 } });
      expect(await screen.findByText(t.updates.gate.downloadingPercent(40))).toBeInTheDocument();
      expect(screen.getByRole("progressbar")).toBeInTheDocument();
      await fire("updates://status", { ...ready, phase: "ready", version: "0.6.0", downloaded: 100, total: 100 });
      expect(screen.getByText(t.updates.gate.waiting)).toBeInTheDocument();
      await fire("updates://status", { ...ready, phase: "installing", version: "0.6.0" });
      expect(screen.getByText(t.updates.gate.installing)).toBeInTheDocument();
      view.unmount();
    }),
  );

  test(
    "a build without an update address says so on the update screen instead of blaming an organisation",
    inLanguages(async () => {
      const view = boot({ startup_status: { newerData: true }, updates_status: { ...fixture("updates_status"), phase: "off", managed: "unconfigured" } });
      expect(await screen.findByText(t.updates.row.unconfigured)).toBeInTheDocument();
      expect(screen.queryByText(t.updates.gate.off)).not.toBeInTheDocument();
      view.unmount();
    }),
  );

  test("an organisation that manages updates leaves only quitting on the update screen", async () => {
    boot({ startup_status: { newerData: true }, updates_status: { ...fixture("updates_status"), phase: "off", managed: "off" } });
    expect(await screen.findByText(t.updates.gate.off)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: new RegExp(t.updates.gate.now) })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(t.profiles.newerData.quit) })).toBeInTheDocument();
  });

  test("a ready update is announced over the app and can wait", async () => {
    const ready = { ...fixture("updates_status"), phase: "ready", version: "0.6.0", notes: "Notlar" };
    onCommand("updates_later", () => ({ ...ready, deferred: true }));
    boot({ updates_status: ready });
    expect(await screen.findByText(t.updates.notice.readyTitle)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.updates.notice.later }));
    await waitFor(() => expect(screen.queryByText(t.updates.notice.readyTitle)).not.toBeInTheDocument());
  });

  test(
    "the terms must be accepted once before anything else",
    inLanguages(async () => {
      const before = commandCalls("terms_accept").length;
      const view = boot({ terms_status: { acceptedVersion: null, currentVersion: APP_VERSION } });
      expect(await screen.findByText(t.legal.consent.title)).toBeInTheDocument();
      const go = screen.getByRole("button", { name: new RegExp(t.legal.consent.continue) });
      expect(go).toBeDisabled();
      await user.click(screen.getByRole("checkbox"));
      await user.click(go);
      expect(await screen.findByText(t.profiles.users.title)).toBeInTheDocument();
      expect(commandCalls("terms_accept")).toHaveLength(before + 1);
      view.unmount();
    }),
  );

  test("the terms can be read before accepting", async () => {
    boot({ terms_status: { acceptedVersion: null, currentVersion: APP_VERSION } });
    const statement = (await screen.findByRole("checkbox")).closest("label") as HTMLElement;
    await user.click(within(statement).getAllByRole("button")[0]);
    expect(await screen.findByRole("dialog", { name: new RegExp(t.legal.reader.terms) })).toBeInTheDocument();
  });

  test("terms that cannot be read say why and can be tried again", async () => {
    let fail = true;
    boot({ terms_status: () => {
      if (fail) throw { code: "io", message: "Ayarlar okunamadı." };
      return { acceptedVersion: APP_VERSION, currentVersion: APP_VERSION };
    } });
    expect(await screen.findByText("Ayarlar okunamadı.")).toBeInTheDocument();
    expect(screen.queryByText(/BackendError/)).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findByText(t.profiles.users.title)).toBeInTheDocument();
  });

  test("terms accepted for an older version with no listed changes are carried over silently", async () => {
    boot({ terms_status: { acceptedVersion: "0.0.1", currentVersion: APP_VERSION } });
    expect(await screen.findByText(t.profiles.users.title)).toBeInTheDocument();
    expect(commandCalls("terms_accept")).toHaveLength(1);
  });

  test("a failed silent carry-over is reported instead of spinning forever", async () => {
    boot({
      terms_status: { acceptedVersion: "0.0.1", currentVersion: APP_VERSION },
      terms_accept: () => {
        throw { code: "io", message: "Kabul kaydedilemedi." };
      },
    });
    expect(await screen.findByText("Kabul kaydedilemedi.")).toBeInTheDocument();
  });

  test("a failure to read the signed-in user can be retried", async () => {
    let fail = true;
    boot({
      active_profile: () => {
        if (fail) throw { code: "io", message: "Kasa açılamadı." };
        return null;
      },
    });
    expect(await screen.findByText("Kasa açılamadı.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findByText(t.profiles.users.title)).toBeInTheDocument();
  });
});

describe("users", () => {
  test(
    "lists users and signs one in with a password",
    inLanguages(async () => {
      let tries = 0;
      onCommand("sign_in", (a: { password: string }) => {
        tries += 1;
        if (a.password !== "Admin12345!") throw { code: "validation", message: "Şifre yanlış." };
        return elif;
      });
      const view = boot();
      await user.click((await screen.findAllByRole("button", { name: new RegExp(elif.displayName) }))[0]);
      const dialog = await screen.findByRole("dialog");
      await user.type(within(dialog).getByPlaceholderText(t.profiles.signIn.password), "yanlis{Enter}");
      expect(await within(dialog).findByText("Şifre yanlış.")).toBeInTheDocument();
      await user.clear(within(dialog).getByPlaceholderText(t.profiles.signIn.password));
      await user.type(within(dialog).getByPlaceholderText(t.profiles.signIn.password), "Admin12345!{Enter}");
      expect(await screen.findByRole("navigation", { name: t.shell.navLabel }, { timeout: 5000 })).toBeInTheDocument();
      expect(tries).toBe(2);
      view.unmount();
      expectProfile("signed-out");
    }),
  );

  test("a user signed in elsewhere opens the app", async () => {
    boot();
    await screen.findByText(t.profiles.users.title);
    await fire("account://signed-in", elif);
    expect(await screen.findByRole("navigation", { name: t.shell.navLabel }, { timeout: 5000 })).toBeInTheDocument();
  });

  test("a new user needs a name, a birth date, a gender and a matching password", async () => {
    onCommands({ create_profile: { ...elif, id: "9".repeat(32), displayName: "Deniz Kaya" }, sign_in: { ...elif, id: "9".repeat(32), displayName: "Deniz Kaya" } });
    boot();
    await screen.findByText(t.profiles.users.title);
    const create = screen.getByRole("button", { name: new RegExp(t.profiles.create.submit) });
    expect(create).toBeDisabled();
    await user.type(screen.getByLabelText(t.profiles.create.name), "Deniz Kaya");
    await user.click(screen.getByRole("button", { name: t.profiles.create.birthDate }));
    const picker = screen.getByRole("dialog", { name: t.profiles.create.birthDate });
    await user.click(within(picker).getAllByRole("gridcell").find((c) => !(c as HTMLButtonElement).disabled)!);
    await user.click(screen.getByRole("radio", { name: t.common.genders.female }));
    const [first, second] = screen.getAllByPlaceholderText(/./).filter((el) => el.getAttribute("type") === "password");
    await user.type(first, "GucluSifre12!");
    await user.type(second, "GucluSifre12!");
    await waitFor(() => expect(create).toBeEnabled());
    await user.click(create);
    await waitFor(() => expect(commandCalls("create_profile")[0]?.args).toMatchObject({ name: "Deniz Kaya", gender: "female", password: "GucluSifre12!", language: "tr" }));
    expect(commandCalls("sign_in")[0]?.args).toEqual({ profileId: "9".repeat(32), password: "GucluSifre12!" });
  });

  test("with no users yet it invites to create the first one", async () => {
    boot({ list_profiles: [] });
    expect(await screen.findByText(t.profiles.users.emptyTitle)).toBeInTheDocument();
  });

  test("a failed user list is shown as an error", async () => {
    boot({
      list_profiles: () => {
        throw { code: "io", message: "Kullanıcılar okunamadı." };
      },
    });
    expect(await screen.findByText("Kullanıcılar okunamadı.")).toBeInTheDocument();
    expect(screen.getByText(t.profiles.users.loadFailed)).toBeInTheDocument();
    expect(screen.queryByText(t.profiles.users.emptyTitle)).not.toBeInTheDocument();
  });
});
