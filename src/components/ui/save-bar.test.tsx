import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";

import { SaveBar, isSaveShortcut } from "./save-bar";

function Harness({ tall }: { tall: boolean }) {
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  return (
    <div>
      <div
        data-testid="scroller"
        style={{ overflowY: "auto" }}
        ref={(el) => {
          if (!el) return;
          Object.defineProperty(el, "clientHeight", { configurable: true, value: 500 });
          Object.defineProperty(el, "scrollHeight", { configurable: true, value: tall ? 900 : 300 });
        }}
      >
        <form>
          <SaveBar state="saved" message="Tüm değişiklikler kaydedildi" short="Kaydedildi" saveLabel="Kaydet" saving={false} canSave={false} onSave={() => undefined} dock={dock} />
        </form>
      </div>
      <div data-testid="dock" ref={setDock} />
    </div>
  );
}

describe("save bar", () => {
  test("a form taller than its pane docks the bar below the scroll area, a short one keeps it after the last field", () => {
    const observe = vi.fn();
    vi.stubGlobal("ResizeObserver", class { observe = observe; unobserve() {} disconnect() {} });
    const { unmount } = render(<Harness tall />);
    expect(screen.getByTestId("dock").querySelector("[data-save-bar]")).not.toBeNull();
    expect(screen.getByTestId("scroller").querySelector("[data-save-bar]")).toBeNull();
    expect(observe).toHaveBeenCalled();
    unmount();
    render(<Harness tall={false} />);
    expect(screen.getByTestId("scroller").querySelector("[data-save-bar]")).not.toBeNull();
    vi.unstubAllGlobals();
  });

  test("shows the reason, discards, removes and saves", async () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const onRemove = vi.fn();
    const user = userEvent.setup();
    render(<SaveBar state="dirty" message="Kaydedilmemiş değişiklikler var" short="Kaydedilmedi" shortcut={(k) => `${k} ile kaydet`} saveLabel="Kaydet" saving={false} canSave onSave={onSave} discardLabel="At" onDiscard={onDiscard} removeLabel="Sil" onRemove={onRemove} />);
    expect(screen.getByText("Kaydedilmemiş değişiklikler var")).toBeInTheDocument();
    expect(screen.getByText("Kaydedilmedi")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Kaydet/ }));
    await user.click(screen.getByRole("button", { name: /At/ }));
    await user.click(screen.getByRole("button", { name: /Sil/ }));
    expect(onSave).toHaveBeenCalled();
    expect(onDiscard).toHaveBeenCalled();
    expect(onRemove).toHaveBeenCalled();
    expect(isSaveShortcut({ key: "S", metaKey: true, ctrlKey: false })).toBe(true);
    expect(isSaveShortcut({ key: "s", metaKey: false, ctrlKey: false })).toBe(false);
  });
});
