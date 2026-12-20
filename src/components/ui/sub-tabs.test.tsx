import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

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
