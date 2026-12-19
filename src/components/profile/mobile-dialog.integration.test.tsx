import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { MobileDialog } from "@/components/profile/mobile-dialog";
import { collectiveBackend } from "@/test/collective-backend";

beforeEach(() => {
  setDeviceLanguage("en");
  localStorage.clear();
});

describe("the phone dialog", () => {
  test("a new phone gets a one-time link, the connection mode changes and a paired phone is unpaired", { timeout: 30_000 }, async () => {
    const backend = await collectiveBackend({}, "sync=on");
    render(<MobileDialog open onClose={() => undefined} />);
    const dialog = await screen.findByRole("dialog");
    const user = userEvent.setup();
    await user.click(await within(dialog).findByText("Android"));
    await user.click(within(dialog).getByRole("button", { name: "Copy the link" }));
    await user.click(within(dialog).getByText("Managed"));
    await waitFor(() => expect(backend.called("mobile_set_mode")).toEqual([{ mode: "managed" }]));
    expect(await within(dialog).findByText(/Your phone can connect from any network/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Point the camera or Chrome at the code/)).toBeInTheDocument();
    expect(backend.called("mobile_invite").length).toBeGreaterThan(0);
    await user.click(within(dialog).getByText("Paired phones"));
    expect(await within(dialog).findByText("iPhone · Safari")).toBeInTheDocument();
    expect(within(dialog).getByText("Connected now")).toBeInTheDocument();
    await user.click(within(dialog).getAllByRole("button", { name: /Unpair/ })[1]);
    expect(await screen.findByText("Unpair Android · Chrome?")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: /Unpair/ });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(backend.called("mobile_unpair")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Android · Chrome")).toBeNull());
  });
});
