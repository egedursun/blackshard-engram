import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ProactiveRun } from "@/lib/api";
import { fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { merge, ProactiveRuns, stepsOf } from "./proactive-runs";

const user = userEvent.setup({ delay: null });
const L = () => t.automation.proactive.runs;

beforeEach(() => {
  setDeviceLanguage("tr");
  installBackend({ proactive_runs: fixture("proactive_runs") });
});

afterEach(cleanup);

describe("wake-ups", () => {
  test(
    "each wake-up shows its steps like a chat turn, what it wrote and why it stayed silent",
    inLanguages(async () => {
      render(<ProactiveRuns />);
      const section = await screen.findByRole("region", { name: L().title });
      expect(await within(section).findByText("Sınavın nasıl geçti?")).toBeInTheDocument();
      expect(within(section).getByText("Daha yeni konuştuk.")).toBeInTheDocument();
      expect(within(section).getByText(L().wrote)).toBeInTheDocument();
      expect(within(section).getByText(L().silent)).toBeInTheDocument();
      const traces = within(section).getAllByRole("button", { expanded: false });
      await user.click(traces[0]);
      expect(within(section).getByText("Deniz'in sınavı vardı.")).toBeInTheDocument();
      cleanup();
    }),
  );

  test("a wake-up in progress appears and fills in live", async () => {
    render(<ProactiveRuns />);
    await screen.findByText("Sınavın nasıl geçti?");
    const live: ProactiveRun = { id: "r3".padEnd(32, "0"), startedAt: Date.now(), finishedAt: null, status: "running", error: null, checks: [{ person: "Ayşe", sessionId: "s-a", status: "running", blocks: [{ type: "tool", id: "x", name: "web_search", input: { query: "hava" }, status: "running" }], text: null, reason: null, error: null }] };
    await fire("proactive://run", live);
    expect(await screen.findByText("Ayşe")).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(L().running)).length).toBeGreaterThan(0);
    await fire("proactive://run", { ...live, status: "spoke", finishedAt: Date.now(), checks: [{ ...live.checks[0], status: "spoke", text: "Hava güzelmiş, yürüyelim mi?", blocks: [{ ...live.checks[0].blocks[0], status: "done" }] }] });
    expect(await screen.findByText("Hava güzelmiş, yürüyelim mi?")).toBeInTheDocument();
  });

  test("steps map to the chat trace and updates replace the same wake-up", () => {
    const run = fixture("proactive_runs").items[0] as ProactiveRun;
    expect(stepsOf(run.checks[0]).map((b) => b.type)).toEqual(["note", "tool"]);
    expect(merge([run], { ...run, status: "silent" })).toHaveLength(1);
    expect(merge([run], { ...run, id: "other" })[0].id).toBe("other");
  });
});
