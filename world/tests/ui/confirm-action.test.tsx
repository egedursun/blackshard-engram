import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { buttonVariants } from "../../src/ui/button";
import { ConfirmAction } from "../../src/ui/confirm-action";
import { settle } from "./rig";

function Harness({ run, onClosed }: { run: () => unknown; onClosed: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmAction
      open={open}
      copy={{ title: "Bu kayıt silinsin mi?", body: "“Çok uzun bir başlık”", action: "Sil", cancel: "Vazgeç", content: { "data-under-test": true }, confirm: { "data-under-test-confirm": true } }}
      run={run}
      failure={(err) => (err instanceof Error ? err.message : "?")}
      onClose={() => {
        setOpen(false);
        onClosed();
      }}
    />
  );
}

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
    expect(dialog.hasAttribute("data-under-test")).toBe(true);
    const confirm = within(dialog).getByRole("button", { name: "Sil" });
    const cancel = within(dialog).getByRole("button", { name: "Vazgeç" }) as HTMLButtonElement;
    expect(confirm.hasAttribute("data-under-test-confirm")).toBe(true);
    fireEvent.click(confirm);
    await settle(2);
    expect(run).toHaveBeenCalledTimes(1);
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    expect(cancel.disabled).toBe(true);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await settle(2);
    expect(screen.getByRole("alertdialog")).toBe(dialog);
    await act(async () => fail(new Error("Sunucu şu an cevap vermiyor.")));
    await settle(2);
    expect(screen.getByRole("alertdialog")).toBe(dialog);
    expect(within(dialog).getByRole("alert").textContent).toBe("Sunucu şu an cevap vermiyor.");
    expect(confirm.hasAttribute("disabled")).toBe(false);
    expect(closed).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await settle(2);
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await act(async () => finish());
    await settle();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("treats a thrown error from a plain function the same way", async () => {
    const closed = vi.fn();
    render(
      <Harness
        run={() => {
          throw new Error("Olmadı");
        }}
        onClosed={closed}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("Olmadı");
    expect(closed).not.toHaveBeenCalled();
  });

  it("paints a destructive confirm with the one solid destructive button", () => {
    render(<Harness run={() => undefined} onClosed={() => {}} />);
    const confirm = screen.getByRole("button", { name: "Sil" });
    for (const c of buttonVariants({ variant: "destructive-solid" }).split(" ")) expect(confirm.classList.contains(c)).toBe(true);
    expect(confirm.classList.contains("bg-destructive-deep")).toBe(true);
    expect(confirm.classList.contains("text-white")).toBe(true);
  });
});
