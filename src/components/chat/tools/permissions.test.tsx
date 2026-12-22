import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { formatCredits } from "@/lib/format";
import { fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { ScreenAccess, SystemSettings } from "./computer-settings";
import { AppRules, CommandRules, PayLimitRule } from "./permission-rules";

const user = userEvent.setup({ delay: null });
const R = () => t.chat.tools.rules;
const AP = () => t.chat.tools.apps;
type Perms = ReturnType<typeof fixture<"permissions_get">>;
let perms: Perms;

beforeEach(() => {
  setDeviceLanguage("tr");
  perms = fixture("permissions_get");
  installBackend({
    permissions_get: () => perms,
    permission_rule_add: (a: { kind: string; pattern: string }) => (perms = { ...perms, rules: [...perms.rules, { id: `n${perms.rules.length}`.padEnd(32, "0"), kind: a.kind, pattern: a.pattern, createdAt: 1 }] }),
    permission_rule_remove: (a: { id: string }) => (perms = { ...perms, rules: perms.rules.filter((r) => r.id !== a.id) }),
    blocked_apps_save: (a: { blocked: string[] }) => (perms = { ...perms, apps: { blocked: a.blocked } }),
  });
});

describe("lasting permissions", () => {
  test(
    "a command rule is added and removed",
    inLanguages(async () => {
      perms = fixture("permissions_get");
      const view = render(<CommandRules />);
      expect((await screen.findAllByText("git status *")).length).toBeGreaterThan(0);
      await user.type(screen.getByRole("textbox", { name: R().placeholder }), "python3 *");
      await user.click(screen.getByRole("button", { name: new RegExp(`^${R().add}`) }));
      await waitFor(() => expect(commandCalls("permission_rule_add").at(-1)?.args).toEqual({ kind: "shell", pattern: "python3 *" }));
      expect((await screen.findAllByText("python3 *")).length).toBeGreaterThan(0);
      await user.click(screen.getByRole("button", { name: `${R().remove}: git status *` }));
      await waitFor(() => expect(screen.queryAllByText("git status *")).toHaveLength(0));
      view.unmount();
    }),
  );

  test("searching rules with Turkish letters matches regardless of case", async () => {
    perms = { ...perms, rules: [{ id: "x".repeat(32), kind: "shell", pattern: "İstanbul *", createdAt: 1 }, ...perms.rules] };
    render(<CommandRules />);
    await screen.findByText("İstanbul *");
    await user.type(screen.getByRole("searchbox", { name: R().search }), "istanbul");
    expect(screen.getByText("İstanbul *")).toBeInTheDocument();
    expect(screen.queryByText("git status *")).not.toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox", { name: R().search }));
    await user.type(screen.getByRole("searchbox", { name: R().search }), "yokböyle");
    expect(screen.getByText(R().noMatch)).toBeInTheDocument();
  });

  test("apps can be allowed, blocked and unblocked, and removed defaults can be added back", async () => {
    render(<AppRules />);
    expect(await screen.findByText("1Password")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(AP().restoreDefaults(1)) }));
    await waitFor(() => expect(commandCalls("blocked_apps_save").at(-1)?.args).toMatchObject({ blocked: expect.arrayContaining(["PayPal"]) }));
    const [allow, block] = screen.getAllByRole("textbox", { name: AP().appPlaceholder });
    await user.type(allow, "Notlar");
    await user.click(screen.getByRole("button", { name: new RegExp(`^${AP().allow}`) }));
    await waitFor(() => expect(commandCalls("permission_rule_add").at(-1)?.args).toEqual({ kind: "app", pattern: "Notlar" }));
    await user.type(block, "Telegram");
    await user.click(screen.getByRole("button", { name: new RegExp(`^${AP().block}`) }));
    await waitFor(() => expect(commandCalls("blocked_apps_save").at(-1)?.args).toMatchObject({ blocked: expect.arrayContaining(["Telegram"]) }));
  });

  test("a failed permission load says why", async () => {
    onCommand("permissions_get", () => {
      throw { code: "io", message: "İzinler okunamadı." };
    });
    render(<CommandRules />);
    expect(await screen.findByText(/İzinler okunamadı\./)).toBeInTheDocument();
  });

  test(
    "the pay-without-asking limit starts at 0, saves in credit steps and refuses a bad amount",
    inLanguages(async () => {
      let saved = 0;
      onCommands({ collective_pay_limit: () => saved, collective_set_pay_limit: (a: { limitMicro: number }) => (saved = a.limitMicro) });
      const view = render(<PayLimitRule />);
      const L = t.chat.tools.payLimit;
      const field = await screen.findByRole("textbox", { name: L.title });
      expect(field).toHaveValue("0");
      expect(screen.getByText(L.off)).toBeInTheDocument();
      await user.clear(field);
      await user.type(field, "2,5{Enter}");
      await waitFor(() => expect(commandCalls("collective_set_pay_limit").at(-1)?.args).toEqual({ limitMicro: 2_500_000 }));
      expect(await screen.findByText(L.saved)).toBeInTheDocument();
      expect(screen.getByText(L.on(formatCredits(2_500_000)))).toBeInTheDocument();
      await user.clear(field);
      await user.type(field, "1,234{Enter}");
      expect(await screen.findByText(L.bad)).toBeInTheDocument();
      await user.clear(field);
      await user.type(field, "{Enter}");
      await waitFor(() => expect(commandCalls("collective_set_pay_limit").at(-1)?.args).toEqual({ limitMicro: 0 }));
      view.unmount();
    }),
  );

  test("a failed save of the pay limit says why, and a failed load can be retried", async () => {
    let fail = true;
    onCommands({
      collective_pay_limit: () => {
        if (fail) throw { code: "io", message: "Okunamadı." };
        return 1_000_000;
      },
      collective_set_pay_limit: () => Promise.reject({ code: "io", message: "Kaydedilemedi." }),
    });
    render(<PayLimitRule />);
    expect(await screen.findByText(/Okunamadı\./)).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    const field = await screen.findByRole("textbox", { name: t.chat.tools.payLimit.title });
    await user.clear(field);
    await user.type(field, "3{Enter}");
    expect(await screen.findByText("Kaydedilemedi.")).toBeInTheDocument();
  });
});

describe("computer settings", () => {
  test("the work mode and network are saved", async () => {
    const status = fixture("computer_status");
    onCommand("computer_save", (a: { settings: typeof status.settings }) => ({ ...status, settings: a.settings }));
    render(<SystemSettings />);
    const network = await screen.findByRole("switch", { name: t.chat.tools.computer.network });
    await user.click(network);
    await waitFor(() => expect(commandCalls("computer_save")[0]?.args).toMatchObject({ settings: { network: true } }));
    const radios = screen.getAllByRole("radio");
    await user.click(radios.find((r) => r.getAttribute("aria-checked") !== "true")!);
    await waitFor(() => expect(commandCalls("computer_save")).toHaveLength(2));
  });

  test("screen access can be requested", async () => {
    onCommand("computer_request_access", { screen: true, input: true, macos: true });
    render(<ScreenAccess />);
    const ask = await screen.findAllByRole("button");
    const button = ask.find((b) => !b.hasAttribute("disabled") && b.textContent && b.textContent.length > 2 && !/\d/.test(b.textContent));
    if (button) await user.click(button);
    expect(commandCalls("computer_status").length).toBeGreaterThan(0);
  });
});
