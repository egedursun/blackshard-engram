import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { SubTabs } from "./sub-tabs";
import { Segmented } from "./segmented";

describe("sub tabs and segmented controls", () => {
  test("sub tabs select by click and arrow keys and show counts", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SubTabs label="Liste" value="a" onChange={onChange} tabs={[{ value: "a", label: "Kişiler", count: 1200 }, { value: "b", label: "Anekdotlar" }]} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveTextContent(/1[.,]?200/);
    await user.click(tabs[1]);
    expect(onChange).toHaveBeenLastCalledWith("b");
    tabs[0].focus();
    await user.keyboard("{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith("b");
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith("b");
  });

  test("a segmented control has equal segments, fills on request and wraps when long", () => {
    const options = [{ value: "a", label: "Kısa" }, { value: "b", label: "Çok daha uzun bir etiket" }];
    const { rerender } = render(<Segmented label="x" value="a" onChange={() => undefined} options={options} />);
    expect(screen.getByRole("radiogroup").className).toContain("inline-grid");
    rerender(<Segmented label="x" value="a" onChange={() => undefined} options={options} fill />);
    expect(screen.getByRole("radiogroup").className).toContain("w-full");
    const many = ["a", "b", "c", "d", "e"].map((v) => ({ value: v, label: v }));
    rerender(<Segmented label="x" value="a" onChange={() => undefined} options={many} fill />);
    expect(screen.getByRole("radiogroup").className).toContain("flex w-full");
    expect(screen.getAllByRole("radio")[0].className).toContain("flex-1");
  });
});

describe("sub tabs with icons and count states", () => {
  test("a count still loading shows a skeleton, a failed one says so, Home and End jump", () => {
    setDeviceLanguage("tr");
    const onChange = vi.fn();
    const { getAllByRole, getByRole } = render(
      <SubTabs size="lg" label="Taraf" value="a" onChange={onChange} idPrefix="side" controls="panel" tabs={[{ value: "a", label: "A", count: null }, { value: "b", label: "B", countFailed: true }, { value: "c", label: "C", count: 3 }]} />,
    );
    const tabs = getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("id", "side-a");
    expect(tabs[0]).toHaveAttribute("aria-controls", "panel");
    expect(tabs[0].textContent).toBe("A");
    expect(tabs[1]).toHaveTextContent(t.ui.loadError.valueUnknown);
    expect(tabs[2]).toHaveTextContent("3");
    fireEvent.keyDown(getByRole("tablist"), { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("c");
    fireEvent.keyDown(getByRole("tablist"), { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("a");
  });
});
