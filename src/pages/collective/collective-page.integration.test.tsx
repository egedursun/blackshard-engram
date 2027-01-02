import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { DELETE_COUNTDOWN_SECONDS } from "@/lib/constants";

import { setDeviceLanguage, t } from "@/i18n";
import { CollectivePage } from "@/pages/collective-page";
import { collectiveBackend, PROFILE_ID } from "@/test/collective-backend";
import giftVectors from "../../../crates/collective-protocol/vectors/gift-codes.json";

const C = () => t.collective;
const testPassword = "kopya-şifresi";

beforeEach(() => {
  setDeviceLanguage("en");
  localStorage.clear();
});

async function page(extra: Record<string, unknown> = {}, search = "") {
  const backend = await collectiveBackend({ engram_estimate: { bytes: 1_200_000_000, files: 10 }, engrave_status: null, model_status: { ready: true }, ...extra }, search);
  const user = userEvent.setup();
  render(<CollectivePage profileId={PROFILE_ID} onNavigate={() => undefined} />);
  await screen.findAllByRole("tab");
  return { backend, user };
}

afterEach(() => vi.useRealTimers());

describe("the Collective page", () => {
  test("a first sync makes a key by email, buys credits and starts Cloud Sync", { timeout: 30_000 }, async () => {
    const { backend, user } = await page();
    await user.click(await screen.findByRole("button", { name: C().sync.start }));
    const wizard = await screen.findByRole("dialog");
    await user.click(within(wizard).getByText(C().key.create));
    await user.type(within(wizard).getByLabelText(C().key.email), "deniz@example.test");
    await user.click(within(wizard).getByRole("button", { name: C().key.sendCode }));
    expect(backend.called("collective_credit_key_new")[0]).toEqual({ email: "deniz@example.test" });
    await user.type(await within(wizard).findByLabelText(C().key.code), "123456");
    await waitFor(() => expect(backend.called("collective_credit_key_verify")).toHaveLength(1));
    expect(await within(wizard).findByText(C().key.added.created)).toBeInTheDocument();
    await user.click(within(wizard).getByRole("button", { name: C().buy.title }));
    const dialogs = () => screen.getAllByRole("dialog");
    const buy = await waitFor(() => dialogs().find((d) => within(d).queryByText(C().buy.description))!);
    await user.click(within(buy).getByRole("checkbox"));
    await user.click(within(buy).getByRole("button", { name: /Pay/ }));
    await user.click(await within(buy).findByRole("button", { name: new RegExp(C().buy.checkout.approve) }));
    await user.click(within(buy).getByRole("button", { name: C().buy.checkout.bank.verify }));
    expect(await within(buy).findByText(C().buy.paid.title)).toBeInTheDocument();
    await user.click(within(buy).getByRole("button", { name: C().buy.done }));
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    await user.type(await within(wizard).findByLabelText(t.collective.setup.password), "şifre");
    await user.click(within(wizard).getByRole("button", { name: t.collective.setup.start }));
    await waitFor(() => expect(backend.called("collective_start")).toEqual([{ password: "şifre" }]));
    expect(await screen.findByText(C().sync.state.syncing)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: C().sync.stop }));
    await waitFor(() => expect(backend.called("collective_cancel_sync")).toHaveLength(1));
  });

  test("a synced copy syncs on demand, and deleting it waits, asks for the password and counts the copies", { timeout: 30_000 }, async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { backend, user } = await page({}, "sync=on");
    await user.click(await screen.findByRole("button", { name: C().sync.syncNow }));
    await waitFor(() => expect(backend.called("collective_sync_now")).toHaveLength(1));
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    await user.click(screen.getByRole("button", { name: C().sync.danger.action }));
    const dialog = await screen.findByRole("dialog");
    const proceed = within(dialog).getByRole("button", { name: new RegExp(C().remove.check) });
    if (/\(\d+s\)/.test(proceed.textContent ?? "")) expect(proceed).toBeDisabled();
    await act(async () => vi.advanceTimersByTimeAsync(DELETE_COUNTDOWN_SECONDS * 1000 + 100));
    await user.type(within(dialog).getByPlaceholderText(C().remove.passwordPlaceholder), testPassword);
    await user.click(within(dialog).getByRole("button", { name: C().remove.check }));
    expect(await within(dialog).findByText(C().remove.confirm(2), {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(backend.called("collective_open")[0]).toMatchObject({ id: PROFILE_ID, password: testPassword });
    await user.click(within(dialog).getByRole("button", { name: C().remove.action }));
    await waitFor(() => expect(backend.called("collective_open_delete")).toEqual([{ id: PROFILE_ID }]), { timeout: 5_000 });
    expect(await screen.findByText(C().remove.done, {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: C().sync.start }, { timeout: 5_000 })).toBeInTheDocument();
  });

  test("the credits tab shows the key, pages the ledger, withdraws earnings and changes the recovery email", { timeout: 30_000 }, async () => {
    const { backend, user } = await page({}, "sync=on");
    await user.click(screen.getByRole("tab", { name: /Credits/ }));
    expect(await screen.findByText("BSC-••••-••••-••••-••••-••••-8FJC")).toBeInTheDocument();
    const show = screen.getByRole("button", { pressed: false, name: /Show/ });
    await user.click(show);
    expect(show).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(document.body.textContent).toContain("BSC-7K2M-Q9XD-4HTR-WB6N-3PZA-8FJC"));
    await user.click(screen.getAllByRole("button", { name: "2" })[0]);
    await waitFor(() => expect(backend.called("collective_credits").some((a) => a.offset === 10)).toBe(true));

    await user.click(screen.getByRole("button", { name: C().earnings.mature }));
    await waitFor(() => expect(backend.called("collective_simulate_mature")).toHaveLength(1));
    await user.click(screen.getAllByRole("button", { name: C().earnings.withdraw })[0]);
    const withdraw = await screen.findByRole("dialog");
    await user.click(within(withdraw).getByRole("button", { name: C().withdraw.account.start }));
    await user.click(await within(withdraw).findByRole("button", { name: C().withdraw.onboarding.approve }));
    await user.click(await within(withdraw).findByRole("button", { name: /All/ }));
    await waitFor(() => expect(backend.called("collective_payout_quote").length).toBeGreaterThan(0));
    await waitFor(() => expect(within(withdraw).getByRole("button", { name: /Withdraw/ })).toBeEnabled());
    await user.click(within(withdraw).getByRole("button", { name: /Withdraw/ }));
    expect(await within(withdraw).findByRole("button", { name: /Done/ })).toBeInTheDocument();
    expect(backend.called("collective_withdraw")).toHaveLength(1);
    await user.click(within(withdraw).getByRole("button", { name: /Done/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getAllByRole("button", { name: C().emailChange.change })[0]);
    const email = await screen.findByRole("dialog");
    await user.click(within(email).getByRole("button", { name: C().emailChange.sendCurrent }));
    await user.type(await within(email).findByLabelText(C().key.code), "111111");
    await user.type(await within(email).findByLabelText(C().emailChange.newEmail), "yeni@example.test");
    await user.click(within(email).getByRole("button", { name: C().emailChange.sendNext }));
    await user.type(await within(email).findByLabelText(C().key.code), "222222");
    await waitFor(() => expect(backend.called("collective_email_change_confirm")).toHaveLength(1));
    expect(await within(email).findByText(C().emailChange.done)).toBeInTheDocument();
    expect(backend.called("collective_email_change")[0]).toMatchObject({ email: "yeni@example.test" });
  });

  test("a gift code is redeemed from the top-up window, the balance grows and the ledger names it", { timeout: 30_000 }, async () => {
    const { backend, user } = await page({}, "sync=on");
    const code = giftVectors[4].code;
    await user.click(screen.getByRole("tab", { name: /Credits/ }));
    const available = async () => (await screen.findAllByText(C().credit.available))[0].parentElement?.textContent ?? "";
    const before = await available();
    await user.click(screen.getAllByRole("button", { name: C().credit.topUp })[0]);
    const buy = await screen.findByRole("dialog");
    await user.click(await within(buy).findByRole("button", { name: C().buy.gift.link }));
    await user.type(within(buy).getByLabelText(C().buy.gift.label), code.toLowerCase().replace(/-/g, ""));
    await user.click(within(buy).getByRole("button", { name: C().buy.gift.redeem }));
    expect(await within(buy).findByRole("status")).toHaveTextContent(C().buy.gift.added("25"));
    expect(backend.called("collective_gift_redeem")).toEqual([{ code, key: null }]);
    expect(backend.called("collective_purchase")).toHaveLength(0);
    await user.click(within(buy).getByRole("button", { name: C().buy.gift.link }));
    await user.type(within(buy).getByLabelText(C().buy.gift.label), code);
    await user.click(within(buy).getByRole("button", { name: C().buy.gift.redeem }));
    expect(await within(buy).findByRole("alert")).toHaveTextContent("You've already added this gift code to your credits.");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(async () => expect(await available()).not.toBe(before));
    expect(await screen.findByText(C().credit.kinds.gift)).toBeInTheDocument();
  });

  test("specters pause, turn on and change their settings one by one", { timeout: 30_000 }, async () => {
    const { backend, user } = await page({}, "sync=on&engrave=done");
    await user.click(screen.getByRole("tab", { name: /Specters/ }));
    const pause = await screen.findByRole("switch", { name: /Pause Specters/ });
    await user.click(pause);
    await waitFor(() => expect(backend.called("specters_set_paused")).toEqual([{ paused: true }]));
    await user.click(pause);
    await user.click(screen.getByRole("switch", { name: "Turn on the Legacy Specter" }));
    await waitFor(() => expect(backend.called("specters_set_on")).toEqual([{ id: "legacy", on: true }]));
    expect(await screen.findByText(/Legacy is on/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bond settings" }));
    const settings = await screen.findByRole("dialog");
    await user.click(within(settings).getByText("Everyone"));
    await user.click(within(settings).getByText("People I choose"));
    await user.type(within(settings).getByLabelText("Their BlackShard ID"), "ab".repeat(16));
    await user.click(within(settings).getByRole("button", { name: /Add$/ }));
    const price = within(settings).getByLabelText("Price per reply: Bond");
    await user.clear(price);
    await user.type(price, "2.5");
    await user.tab();
    await user.click(within(settings).getByRole("radio", { name: /Hide them/ }));
    await user.click(within(settings).getByRole("button", { name: /Show the card/ }));
    await user.click(within(settings).getByRole("switch", { name: "Workspace" }));
    await waitFor(() => expect(backend.called("specters_update").map((a) => a.patch)).toEqual([{ everyone: true }, { everyone: false }, { people: [{ id: "ab".repeat(16), priceMicro: null }] }, { priceMicro: 2_500_000 }, { mode: "hard" }, { workspace: true }]));
    expect(within(settings).getByText("Elif Kaya")).toBeInTheDocument();
    expect(backend.called("specters_lookup")).toEqual([{ id: "ab".repeat(16) }]);
    await user.click(within(settings).getAllByRole("button", { name: "Close" })[0]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("the pricing guide is there only while the Specter's workspace is on", { timeout: 30_000 }, async () => {
    const { user } = await page({}, "sync=on&engrave=done");
    await user.click(screen.getByRole("tab", { name: /Specters/ }));
    await user.click(await screen.findByRole("button", { name: "Probe settings" }));
    const settings = await screen.findByRole("dialog");
    const label = C().specters.pricing.label("Probe");
    const workspace = within(settings).getByRole("switch", { name: "Workspace" });
    if (workspace.getAttribute("aria-checked") === "true") {
      await user.click(workspace);
      await waitFor(() => expect(within(settings).getByRole("switch", { name: "Workspace" })).toHaveAttribute("aria-checked", "false"));
    }
    expect(within(settings).queryByRole("textbox", { name: label })).toBeNull();
    expect(within(settings).queryByText(C().specters.pricing.title)).toBeNull();
    await user.click(within(settings).getByRole("switch", { name: "Workspace" }));
    expect(await within(settings).findByRole("textbox", { name: label })).toBeInTheDocument();
    await user.click(within(settings).getByRole("switch", { name: "Workspace" }));
    await waitFor(() => expect(within(settings).queryByRole("textbox", { name: label })).toBeNull());
    expect(within(settings).queryByText(C().specters.pricing.title)).toBeNull();
  });

  test("a Custom Specter is made from a template with its own name and description", { timeout: 30_000 }, async () => {
    const { backend, user } = await page({}, "sync=on&engrave=done");
    await user.click(screen.getByRole("tab", { name: /Specters/ }));
    await user.click(screen.getByRole("button", { name: /New Custom Specter/ }));
    const create = await screen.findByRole("dialog");

    await user.click(within(create).getByLabelText(/^Name/));
    await user.paste("Kitap kulübü");
    await user.click(within(create).getByLabelText(/^Description/));
    await user.paste("Okuduğum kitaplar, sevdiğim yazarlar ve kitaplar üzerine düşüncelerim. Kitap kulübündeki arkadaşlar için; iş ve sağlık kapalı.");
    await user.click(within(create).getAllByText("Expert")[0]);
    await user.click(within(create).getByLabelText("Search sections or fields"));
    await user.paste("Money");
    await user.click(within(create).getByRole("radio", { name: /Hide them/ }));
    await waitFor(() => expect(within(create).getByRole("button", { name: "Create" })).toBeEnabled());
    await user.click(within(create).getByRole("button", { name: "Create" }));
    const confirm = await screen.findByRole("dialog", { name: /Write a card for Kitap kulübü/ });
    expect(within(confirm).getByText(/Kitap kulübü/, { selector: "p,span,strong,div" })).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(backend.called("specters_create")).toHaveLength(1));
    const made = backend.called("specters_create")[0] as { name: string; description: string; fields: number[]; mode: string };
    expect(made.name).toBe("Kitap kulübü");
    expect(made.mode).toBe("hard");
    expect(made.fields.length).toBe(96);
    expect(await screen.findByText(C().specters.custom.created("Kitap kulübü"))).toBeInTheDocument();
  });

  test("the server can be switched to an organization's address after a connection test", { timeout: 30_000 }, async () => {
    const { backend, user } = await page();
    await user.click(await screen.findByRole("button", { name: C().server.change }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByText(C().server.custom));
    const address = within(dialog).getByPlaceholderText(C().server.placeholder);
    await user.type(address, "http://collective.kurum.example");
    await user.click(within(dialog).getByRole("button", { name: C().server.test }));
    expect(await within(dialog).findByText(C().server.err.insecure)).toBeInTheDocument();
    await user.clear(address);
    await user.type(address, "https://collective.kurum.example");
    await user.click(within(dialog).getByRole("button", { name: C().server.test }));
    expect(await within(dialog).findByText(C().server.ok.internal)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: C().server.save }));
    await waitFor(() => expect(backend.called("collective_server_set")).toEqual([{ url: "https://collective.kurum.example" }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("collective.kurum.example")).toBeInTheDocument();
  });

  test("a lost key is found by the recovery email and renewed, and a failed entry still shows the new key", { timeout: 30_000 }, async () => {
    const R = () => C().recovery;
    const { backend, user } = await page({ collective_recovery_rotate: { key: "BSC-W4NE-W7KE-Y2RE-NEW3-D9XA-5TQM", adopted: false, adoptError: "Couldn't reach Collective.", balance: { balanceMicro: 0, reservedMicro: 0, availableMicro: 0, copies: 1, bytes: 0, indexBytes: 0, purchasedMicro: 0, withdrawableMicro: 0, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0 } } }, "sync=on");
    await user.click(screen.getByRole("tab", { name: /Credits/ }));
    await user.click(await screen.findByRole("button", { name: R().open }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(R().email), "deniz@example.test");
    await user.click(within(dialog).getByRole("button", { name: C().key.sendCode }));
    await user.type(await within(dialog).findByLabelText(C().key.code), "123456");
    expect(await within(dialog).findByText(R().keysBody)).toBeInTheDocument();
    expect(within(dialog).getByText(R().inThisProfile)).toBeInTheDocument();
    await user.click(within(dialog).getAllByRole("button", { name: new RegExp(`^${R().renew}`) })[0]);
    expect(await within(dialog).findByText(R().renewTitle)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: R().renewConfirm }));
    expect(await within(dialog).findByText(R().renewedNotEntered("Couldn't reach Collective."))).toBeInTheDocument();
    expect(dialog.textContent).toContain("BSC-W4NE-W7KE-Y2RE-NEW3-D9XA-5TQM");
    expect(backend.called("collective_recovery_start")[0]).toMatchObject({ email: "deniz@example.test" });
  });

  test("while the status loads the tiles never say not started or no key", async () => {
    await collectiveBackend({ collective_status: () => new Promise(() => undefined), specters_get: () => new Promise(() => undefined), engrave_status: null, model_status: { ready: true } });
    render(<CollectivePage profileId={PROFILE_ID} onNavigate={() => undefined} />);
    await screen.findAllByRole("tab");
    expect(screen.queryByText(C().tiles.sync.off)).not.toBeInTheDocument();
    expect(screen.queryByText(C().tiles.credits.noKey)).not.toBeInTheDocument();
    expect(screen.queryByText(C().tiles.specters.off)).not.toBeInTheDocument();
    expect(screen.getAllByRole("status", { name: t.common.loading }).length).toBeGreaterThanOrEqual(3);
  });

  test("when the server cannot be reached the tiles show a dash and the panel does not keep loading", async () => {
    await collectiveBackend({
      collective_status: () => {
        throw { code: "io", message: "connection refused" };
      },
      engrave_status: null,
      model_status: { ready: true },
    });
    render(<CollectivePage profileId={PROFILE_ID} onNavigate={() => undefined} />);
    expect(await screen.findByText(C().states.unreachable.title)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText(t.ui.loadError.valueUnknown).length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText(C().tiles.sync.off)).not.toBeInTheDocument();
    expect(within(screen.getByRole("tabpanel")).queryByRole("status", { name: t.common.loading })).not.toBeInTheDocument();
  });

  test("while the server is being checked its row says so in the status slot", async () => {
    await collectiveBackend({ collective_server_test: () => new Promise(() => undefined), engram_estimate: { bytes: 1, files: 1 }, engrave_status: null, model_status: { ready: true } });
    render(<CollectivePage profileId={PROFILE_ID} onNavigate={() => undefined} />);
    expect(await screen.findByText(C().server.status.checking)).toBeInTheDocument();
  });
});
