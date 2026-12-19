import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { inLanguages } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";
import { CronField, cronOf, describeCron, planOf } from "./cron-field";

const user = userEvent.setup({ delay: null });
const S = () => t.automation.dialog.schedule;

function Field({ start, onValid }: { start: string; onValid?: (v: boolean) => void }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <CronField value={value} onChange={setValue} onValidity={onValid ?? (() => undefined)} />
      <output data-testid="value">{value}</output>
    </>
  );
}

const value = () => screen.getByTestId("value").textContent;

beforeEach(() => {
  setDeviceLanguage("tr");
  onCommand("cron_preview", (a: { expr: string }) => (planOf(a.expr) || a.expr === "*/5 * * * *" ? { next: [1_797_746_400_000, 1_797_832_800_000], error: null } : { next: [], error: "bad" }));
});

describe("schedules", () => {
  test("plans and cron expressions convert both ways", () => {
    expect(cronOf({ every: "day", time: "07:30", days: [], minute: 0, date: 1 })).toBe("30 7 * * *");
    expect(cronOf({ every: "weekends", time: "10:00", days: [], minute: 0, date: 1 })).toBe("0 10 * * 0,6");
    expect(cronOf({ every: "days", time: "08:05", days: [5, 1, 3], minute: 0, date: 1 })).toBe("5 8 * * 1,3,5");
    expect(cronOf({ every: "hour", time: "x", days: [], minute: 15, date: 1 })).toBe("15 * * * *");
    expect(cronOf({ every: "month", time: "bozuk", days: [], minute: 0, date: 31 })).toBe("0 9 31 * *");
    expect(planOf("0 9 * * 1-5")).toMatchObject({ every: "weekdays", time: "09:00" });
    expect(planOf("0 9 * * 6,0")).toMatchObject({ every: "weekends" });
    expect(planOf("30 22 * * 7,1")).toMatchObject({ every: "days", days: [0, 1] });
    expect(planOf("45 * * * *")).toMatchObject({ every: "hour", minute: 45 });
    expect(planOf("0 8 15 * *")).toMatchObject({ every: "month", date: 15 });
    for (const bad of ["*/5 * * * *", "0 9 * 1 *", "60 9 * * *", "0 24 * * *", "0 * 1 * *", "0 9 32 * *", "0 9 1 * 1", "0 9 * * 1-3", "0 9 * *"]) expect(planOf(bad), bad).toBeNull();
  });

  test(
    "schedules are described in words",
    inLanguages(() => {
      expect(describeCron("0 9 * * 1-5")).toBe(`${S().plans.weekdays} · 09:00`);
      expect(describeCron("15 * * * *")).toBe(S().minuteOption("15"));
      expect(describeCron("0 8 15 * *")).toBe(`${S().dateOption(15)} · 08:00`);
      expect(describeCron("0 8 * * 1,3")).toMatch(/· 08:00$/);
      expect(describeCron("*/5 * * * *")).toBeNull();
    }),
  );

  test("the easy editor builds the expression from choices and previews the next runs", async () => {
    const onValid = vi.fn();
    render(<Field start="0 9 * * 1-5" onValid={onValid} />);
    expect(await screen.findByText(new RegExp(S().next))).toBeInTheDocument();
    await waitFor(() => expect(onValid).toHaveBeenLastCalledWith(true));
    const every = screen.getByRole("combobox", { name: new RegExp(S().every) });
    await user.selectOptions(every, "days");
    const days = screen.getByRole("group", { name: S().days });
    const pressed = within(days).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true");
    for (const b of pressed) await user.click(b);
    expect(screen.getByText(S().pickDay)).toBeInTheDocument();
    await waitFor(() => expect(onValid).toHaveBeenLastCalledWith(false));
    await user.click(within(days).getAllByRole("button")[2]);
    expect(value()).toBe("0 9 * * 3");
    await user.selectOptions(every, "hour");
    await user.selectOptions(screen.getByRole("combobox", { name: new RegExp(S().minute) }), "30");
    expect(value()).toBe("30 * * * *");
    await user.selectOptions(every, "month");
    await user.selectOptions(screen.getByRole("combobox", { name: new RegExp(S().date) }), "12");
    expect(value()).toBe("0 9 12 * *");
  });

  test("an expression that the easy editor can't show opens in expression mode, and switching back simplifies it", async () => {
    render(<Field start="*/5 * * * *" />);
    expect(screen.getByRole("textbox", { name: S().modes.expr })).toHaveValue("*/5 * * * *");
    await user.click(screen.getByRole("radio", { name: S().modes.easy }));
    expect(value()).toBe("0 9 * * 1-5");
  });

  test("a preview that fails can be retried", async () => {
    let fail = true;
    onCommand("cron_preview", () => {
      if (fail) throw { code: "io", message: "Takvim hesaplanamadı." };
      return { next: [1_797_746_400_000], error: null };
    });
    render(<Field start="0 9 * * *" />);
    expect(await screen.findByText(new RegExp("Takvim hesaplanamadı."))).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findByText(new RegExp(S().next))).toBeInTheDocument();
    expect(commandCalls("cron_preview").length).toBeGreaterThanOrEqual(2);
  });
});
