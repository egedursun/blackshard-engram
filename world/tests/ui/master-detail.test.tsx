import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LangContext } from "../../src/ui/i18n";
import { DETAIL_MIN, ListRow, MasterDetail } from "../../src/ui/master-detail";

const scope = globalThis as Record<string, unknown>;
const real = scope.ResizeObserver;

function sized(width: number) {
  scope.ResizeObserver = class {
    constructor(private fire: (entries: { contentRect: { width: number } }[]) => void) {}
    observe() {
      this.fire([{ contentRect: { width } }]);
    }
    unobserve() {}
    disconnect() {}
  };
}

function Screen() {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <LangContext.Provider value="tr">
      <MasterDetail
        listWidth={420}
        onListWidth={() => undefined}
        toolbar={<input aria-label="ara" />}
        list={
          <ul>
            {["Bir", "İki"].map((name) => (
              <ListRow key={name} selected={chosen === name} onSelect={() => setChosen(name)}>
                {name}
              </ListRow>
            ))}
          </ul>
        }
        detail={<p data-detail-body>{chosen ? `Seçilen: ${chosen}` : "Bir kayıt seç"}</p>}
      />
    </LangContext.Provider>
  );
}

afterEach(() => {
  scope.ResizeObserver = real;
});

describe("the master-detail layout", () => {
  it("shows both panes side by side when there is room for the list and the detail", () => {
    sized(420 + DETAIL_MIN + 40);
    const { container } = render(<Screen />);
    expect(container.querySelector("[data-master-detail]")!.getAttribute("data-master-detail")).toBe("both");
    expect(container.querySelector("[data-master-list]")!.className).not.toContain("hidden");
    expect(container.querySelector("[data-master-detail-pane]")!.className).not.toContain("hidden");
    expect(container.querySelector("[data-splitter]")).not.toBeNull();
    expect(container.querySelector("[data-master-back]")).toBeNull();
  });

  it("turns into one pane when narrow: the list, then the detail with a way back", () => {
    sized(420 + DETAIL_MIN - 1);
    const { container } = render(<Screen />);
    const root = container.querySelector("[data-master-detail]")!;
    expect(root.getAttribute("data-master-detail")).toBe("list");
    expect(container.querySelector("[data-master-detail-pane]")!.className).toContain("hidden");
    expect(container.querySelector("[data-splitter]")).toBeNull();
    act(() => fireEvent.click(screen.getByRole("button", { name: "İki" })));
    expect(root.getAttribute("data-master-detail")).toBe("detail");
    expect(container.querySelector("[data-master-list]")!.className).toContain("hidden");
    expect(container.querySelector("[data-detail-body]")!.textContent).toBe("Seçilen: İki");
    const back = screen.getByRole("button", { name: /Listeye dön/ });
    expect(document.activeElement).toBe(back);
    act(() => fireEvent.keyDown(back, { key: "Escape" }));
    expect(root.getAttribute("data-master-detail")).toBe("list");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "İki" }));
    act(() => fireEvent.keyDown(screen.getByRole("button", { name: "Bir" }), { key: "Enter" }));
    expect(root.getAttribute("data-master-detail")).toBe("detail");
    act(() => fireEvent.click(screen.getByRole("button", { name: /Listeye dön/ })));
    expect(root.getAttribute("data-master-detail")).toBe("list");
  });
});
