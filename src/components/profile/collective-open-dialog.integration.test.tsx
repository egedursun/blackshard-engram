import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { CollectiveOpenDialog } from "@/components/profile/collective-open-dialog";
import { collectiveBackend } from "@/test/collective-backend";

const O = () => t.collective.open;

beforeEach(() => {
  setDeviceLanguage("en");
  localStorage.clear();
});

describe("opening a copy from Collective", () => {
  test("a copy opens with its ID and password, is paid for and comes down as a new profile", { timeout: 30_000 }, async () => {
    const backend = await collectiveBackend({ sign_in: (args: unknown) => ({ id: "1".repeat(32), displayName: "Deniz Aksu", args }) });
    const onImported = vi.fn();
    const user = userEvent.setup();
    render(<CollectiveOpenDialog open onClose={() => undefined} onImported={onImported} />);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(O().id), "ab".repeat(16));
    await user.type(within(dialog).getByLabelText(O().password), "kopya-şifresi");
    await user.click(within(dialog).getByRole("button", { name: "Open" }));
    await waitFor(() => expect(backend.called("collective_open")).toHaveLength(1));
    expect(await within(dialog).findByText("Deniz Aksu")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /^Download/ })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: /Add credits/ }));
    const buy = await waitFor(() => screen.getAllByRole("dialog").find((d) => within(d).queryByText(t.collective.buy.description))!);
    await user.click(within(buy).getByRole("checkbox"));
    await user.click(within(buy).getByRole("button", { name: /Pay/ }));
    await user.click(await within(buy).findByRole("button", { name: new RegExp(t.collective.buy.checkout.approve) }));
    await user.click(within(buy).getByRole("button", { name: t.collective.buy.checkout.bank.verify }));
    fireEvent.click(await within(buy).findByRole("button", { name: t.collective.buy.done }));
    expect(backend.called("collective_open_purchase").length).toBe(1);
    await waitFor(() => expect(within(dialog).getByRole("button", { name: /^Download/ })).toBeEnabled());
    await user.click(within(dialog).getByRole("button", { name: /^Download/ }));
    expect(await screen.findByText(/Downloading/)).toBeInTheDocument();
    expect(await screen.findByText(O().downloaded("Deniz Aksu"), {}, { timeout: 15_000 })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: O().enterNew }));
    await waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(backend.called("sign_in")[0]).toMatchObject({ password: "kopya-şifresi" });
    expect(backend.called("collective_open")[0]).toMatchObject({ id: "ab".repeat(16), password: "kopya-şifresi" });
  });
});
