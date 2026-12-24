import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { buttonVariants } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";

function Harness({ run, onClosed }: { run: () => unknown; onClosed: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmAction
      open={open}
      copy={{ title: "Delete this?", body: "“A very long title that keeps going”", action: "Delete", cancel: "Cancel" }}
      run={run}
      onClose={() => {
        setOpen(false);
        onClosed();
      }}
    />
  );
}

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

describe("ConfirmAction, the one confirm both apps use", () => {
  it("is busy while it works, stays open with the error when it fails, and closes once it works", async () => {
    let finish!: () => void;
    let fail!: (e: Error) => void;
    const run = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => new Promise<void>((_, no) => (fail = no)))
      .mockImplementationOnce(() => new Promise<void>((ok) => (finish = ok)));
    const closed = vi.fn();
    render(<Harness run={run} onClosed={closed} />);
    const dialog = screen.getByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "Delete" });
    const cancel = within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
    fireEvent.click(confirm);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    expect(cancel.disabled).toBe(true);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await flush();
    expect(screen.getByRole("alertdialog")).toBe(dialog);
    await act(async () => fail(new Error("The database is locked.")));
    await flush();
    expect(screen.getByRole("alertdialog")).toBe(dialog);
    expect(within(dialog).getByRole("alert").textContent).toBe("The database is locked.");
    expect(closed).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await flush();
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await act(async () => finish());
    await flush();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("paints a destructive confirm with the one solid destructive button", () => {
    render(<Harness run={() => undefined} onClosed={() => {}} />);
    const confirm = screen.getByRole("button", { name: "Delete" });
    for (const c of buttonVariants({ variant: "destructive-solid" }).split(" ")) expect(confirm.classList.contains(c)).toBe(true);
    expect(confirm.classList.contains("bg-destructive-deep")).toBe(true);
  });
});
