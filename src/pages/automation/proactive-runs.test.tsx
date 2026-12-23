import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ProactiveRun } from "@/lib/api";
import { fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { cardPage } from "@/lib/api/automation";
import { formatDateTime } from "@/lib/format";
import { CARDS_PAGE, ProactiveRuns, stepsOf } from "./proactive-runs";

const user = userEvent.setup({ delay: null });
const L = () => t.automation.proactive.runs;

function crowded(n: number): ProactiveRun {
  return {
    id: "rc".padEnd(32, "0"),
    startedAt: Date.now() - 60_000,
    finishedAt: Date.now(),
    status: "silent",
    error: null,
    checks: Array.from({ length: n }, (_, i) => ({ person: `Kişi ${i + 1}`, sessionId: `s-${i}`, status: "silent" as const, blocks: [], text: null, reason: `Sebep ${i + 1}`, error: null })),
  };
}

function shownPeople(section: HTMLElement): string[] {
  return within(section).queryAllByText(/^Kişi \d+$/).map((el) => el.textContent ?? "");
}

function people(from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, i) => `Kişi ${from + i}`);
}

beforeEach(() => {
  setDeviceLanguage("tr");
  installBackend({ proactive_run_cards: fixture("proactive_run_cards") });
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
    let runs = fixture("proactive_runs").items as ProactiveRun[];
    installBackend({ proactive_run_cards: (args: { offset: number; limit: number }) => cardPage(runs, args.offset, args.limit) });
    render(<ProactiveRuns />);
    await screen.findByText("Sınavın nasıl geçti?");
    const live: ProactiveRun = { id: "r3".padEnd(32, "0"), startedAt: Date.now(), finishedAt: null, status: "running", error: null, checks: [{ person: "Ayşe", sessionId: "s-a", status: "running", blocks: [{ type: "tool", id: "x", name: "web_search", input: { query: "hava" }, status: "running" }], text: null, reason: null, error: null }] };
    runs = [live, ...runs];
    await fire("proactive://run", live);
    expect(await screen.findByText("Ayşe")).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(L().running)).length).toBeGreaterThan(0);
    const done: ProactiveRun = { ...live, status: "spoke", finishedAt: Date.now(), checks: [{ ...live.checks[0], status: "spoke", text: "Hava güzelmiş, yürüyelim mi?", blocks: [{ ...live.checks[0].blocks[0], status: "done" }] }] };
    runs = [done, ...runs.slice(1)];
    await fire("proactive://run", done);
    expect(await screen.findByText("Hava güzelmiş, yürüyelim mi?")).toBeInTheDocument();
  });

  test("steps map to the chat trace and updates replace the same wake-up", () => {
    const run = fixture("proactive_runs").items[0] as ProactiveRun;
    expect(stepsOf(run.checks[0]).map((b) => b.type)).toEqual(["note", "tool"]);
    const quiet = { ...run, id: "q".padEnd(32, "0"), checks: [] };
    expect(cardPage([run, quiet], 0, 10).total).toBe(run.checks.length + 1);
    expect(cardPage([run, quiet], run.checks.length, 10).items).toEqual([quiet]);
  });

  test(
    "every wake-up's people are one list under one set of page numbers, a thousand wake-ups included",
    inLanguages(async () => {
      const runs = Array.from({ length: 1000 }, (_, w) => ({ ...crowded(3), id: `r${w}`.padEnd(32, "0"), startedAt: Date.now() - w * 60_000, checks: crowded(3).checks.map((c, i) => ({ ...c, person: `Kişi ${w * 3 + i + 1}` })) }));
      const asked: number[] = [];
      installBackend({ proactive_run_cards: (args: { offset: number; limit: number }) => (asked.push(args.offset), cardPage(runs, args.offset, args.limit)) });
      render(<ProactiveRuns />);
      const section = await screen.findByRole("region", { name: L().title });
      await within(section).findByText("Kişi 1");
      expect(shownPeople(section)).toEqual(people(1, CARDS_PAGE));
      const bars = within(section).getAllByRole("navigation", { name: t.ui.pagination.label });
      expect(bars).toHaveLength(1);
      const lastPage = Math.ceil(3000 / CARDS_PAGE);
      expect(within(bars[0]).getByRole("button", { name: String(lastPage) })).toBeInTheDocument();
      expect(within(bars[0]).getAllByRole("button").length).toBeLessThanOrEqual(9);
      await user.click(within(bars[0]).getByRole("button", { name: t.ui.pagination.next }));
      await within(section).findByText(`Kişi ${CARDS_PAGE + 1}`);
      expect(shownPeople(section)).toEqual(people(CARDS_PAGE + 1, CARDS_PAGE * 2));
      await user.click(within(section).getByRole("button", { name: String(lastPage) }));
      await within(section).findByText("Kişi 3000");
      expect(shownPeople(section)).toEqual(people(3000 - CARDS_PAGE + 1, 3000));
      expect(within(section).getAllByRole("navigation", { name: t.ui.pagination.label })).toHaveLength(1);
      expect(asked).toEqual([0, CARDS_PAGE, (lastPage - 1) * CARDS_PAGE]);
      cleanup();
    }),
  );

  test("a wake-up split across two pages shows its time on both, and a short list has no page numbers", async () => {
    const runs = [{ ...crowded(CARDS_PAGE + 2), id: "ra".padEnd(32, "0") }];
    installBackend({ proactive_run_cards: (args: { offset: number; limit: number }) => cardPage(runs, args.offset, args.limit) });
    render(<ProactiveRuns />);
    const section = await screen.findByRole("region", { name: L().title });
    await within(section).findByText("Kişi 1");
    await user.click(within(section).getByRole("button", { name: "2" }));
    await within(section).findByText(`Kişi ${CARDS_PAGE + 1}`);
    expect(shownPeople(section)).toEqual(people(CARDS_PAGE + 1, CARDS_PAGE + 2));
    expect(within(section).getByText(formatDateTime(runs[0].startedAt), { exact: false })).toBeInTheDocument();
    cleanup();
    installBackend({ proactive_run_cards: (args: { offset: number; limit: number }) => cardPage([crowded(2)], args.offset, args.limit) });
    render(<ProactiveRuns />);
    const short = await screen.findByRole("region", { name: L().title });
    await within(short).findByText("Kişi 2");
    expect(within(short).queryByRole("navigation")).toBeNull();
  });

  test("a new or changing wake-up reloads the page you are on", async () => {
    let runs = [crowded(2)];
    installBackend({ proactive_run_cards: (args: { offset: number; limit: number }) => cardPage(runs, args.offset, args.limit) });
    render(<ProactiveRuns />);
    const section = await screen.findByRole("region", { name: L().title });
    await within(section).findByText("Kişi 1");
    const fresh = { ...crowded(1), id: "new".padEnd(32, "0"), startedAt: Date.now(), status: "running" as const, checks: [{ ...crowded(1).checks[0], person: "Yeni", status: "running" as const }] };
    runs = [fresh, ...runs];
    await fire("proactive://run", fresh);
    expect(await within(section).findByText("Yeni")).toBeInTheDocument();
    expect(shownPeople(section)).toEqual(people(1, 2));
  });
});
