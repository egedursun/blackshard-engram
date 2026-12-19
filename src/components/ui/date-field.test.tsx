import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { formatMemoryDate } from "@/lib/format";
import { inLanguages } from "@/test/backend";
import { DateField } from "./date-field";

const user = userEvent.setup({ delay: null, advanceTimers: (ms) => vi.advanceTimersByTime(ms) });

function Field(props: Partial<Parameters<typeof DateField>[0]> & { start?: string; onPicked?: (v: string) => void }) {
  const [value, setValue] = useState(props.start ?? "");
  return (
    <DateField
      label="Doğum günü"
      {...props}
      value={value}
      onChange={(v) => {
        setValue(v);
        props.onPicked?.(v);
      }}
    />
  );
}

const panel = () => screen.getByRole("dialog", { name: "Doğum günü" });
const day = (iso: string) => within(panel()).getByRole("gridcell", { name: new RegExp(`^${formatMemoryDate(iso)}`) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0));
  setDeviceLanguage("tr");
});

afterEach(() => vi.useRealTimers());

describe("date field", () => {
  test(
    "opens on the selected month, picks a day and shows it",
    inLanguages(async () => {
      const onPicked = vi.fn();
      const view = render(<Field start="2026-12-03" onPicked={onPicked} />);
      await user.click(screen.getByRole("button", { name: `Doğum günü: ${formatMemoryDate("2026-12-03")}` }));
      expect(day("2026-12-03")).toHaveAttribute("aria-selected", "true");
      expect(day("2026-12-19")).toHaveAttribute("aria-current", "date");
      await user.click(day("2026-12-24"));
      expect(onPicked).toHaveBeenCalledWith("2026-12-24");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: `Doğum günü: ${formatMemoryDate("2026-12-24")}` })).toHaveFocus();
      view.unmount();
    }),
  );

  test("the keyboard moves through days and months and Enter picks", async () => {
    const onPicked = vi.fn();
    render(<Field start="2026-01-31" onPicked={onPicked} />);
    const trigger = screen.getByRole("button", { name: /Doğum günü/ });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const grid = within(panel()).getByRole("grid");
    fireEvent.keyDown(grid, { key: "PageDown" });
    expect(grid).toHaveAccessibleName(/2026/);
    expect(within(panel()).getByRole("combobox", { name: t.ui.dateField.month })).toHaveValue("1");
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "ArrowRight" });
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "ArrowDown" });
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "Home" });
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "End" });
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "ArrowUp" });
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "ArrowLeft" });
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "PageUp", shiftKey: true });
    fireEvent.keyDown(within(panel()).getByRole("grid"), { key: "Enter" });
    expect(onPicked).toHaveBeenCalledTimes(1);
    expect(onPicked.mock.calls[0][0]).toMatch(/^2025-0[23]-\d\d$/);
  });

  test("days outside the allowed range cannot be picked and the month arrows stop at the edges", async () => {
    render(<Field min="2026-12-10" max="2026-12-20" />);
    await user.click(screen.getByRole("button", { name: "Doğum günü" }));
    expect(day("2026-12-09")).toBeDisabled();
    expect(day("2026-12-21")).toBeDisabled();
    expect(day("2026-12-15")).toBeEnabled();
    expect(within(panel()).getByRole("button", { name: t.ui.dateField.previousMonth })).toBeDisabled();
    expect(within(panel()).getByRole("button", { name: t.ui.dateField.nextMonth })).toBeDisabled();
  });

  test("a field that only allows future dates offers the coming years", async () => {
    const onPicked = vi.fn();
    render(<Field min="2026-12-19" onPicked={onPicked} />);
    await user.click(screen.getByRole("button", { name: "Doğum günü" }));
    const year = within(panel()).getByRole("combobox", { name: t.ui.dateField.year });
    const years = within(year).getAllByRole("option").map((o) => Number(o.getAttribute("value")));
    expect(years).toContain(2027);
    expect(years).not.toContain(2025);
    await user.selectOptions(year, "2027");
    expect(year).toHaveValue("2027");
    await user.click(day("2027-12-01"));
    expect(onPicked).toHaveBeenCalledWith("2027-12-01");
  });

  test("moving past the last listed year keeps the year shown in the list", async () => {
    render(<Field start="2026-12-30" />);
    await user.click(screen.getByRole("button", { name: /Doğum günü/ }));
    await user.click(within(panel()).getByRole("button", { name: t.ui.dateField.nextMonth }));
    const year = within(panel()).getByRole("combobox", { name: t.ui.dateField.year });
    expect(year).toHaveValue("2027");
  });

  test("Escape and a click outside close it without picking", async () => {
    const onPicked = vi.fn();
    render(
      <div>
        <Field onPicked={onPicked} />
        <p>dışarı</p>
      </div>,
    );
    await user.click(screen.getByRole("button", { name: "Doğum günü" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Doğum günü" }));
    fireEvent.mouseDown(screen.getByText("dışarı"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onPicked).not.toHaveBeenCalled();
  });

  test("today can be picked with the shortcut and a clearable value can be cleared", async () => {
    const onPicked = vi.fn();
    render(<Field start="2026-01-02" clearable onPicked={onPicked} />);
    await user.click(screen.getByRole("button", { name: /Doğum günü:/ }));
    await user.click(within(panel()).getByRole("button", { name: t.ui.dateField.today }));
    expect(onPicked).toHaveBeenLastCalledWith("2026-12-19");
    await user.click(screen.getByRole("button", { name: t.ui.dateField.clear("Doğum günü") }));
    expect(onPicked).toHaveBeenLastCalledWith("");
    expect(screen.getByText(t.ui.dateField.placeholder)).toBeInTheDocument();
  });

  test("a disabled field does not open", async () => {
    render(<Field disabled />);
    await user.click(screen.getByRole("button", { name: "Doğum günü" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
