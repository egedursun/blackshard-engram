import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ProactiveRun } from "@/lib/api";
import { fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { onPage, PEOPLE_PAGE, ProactiveRuns, RUNS_PAGE, stepsOf } from "./proactive-runs";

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
    expect(onPage([run], { ...run, status: "silent" }, true)).toEqual({ list: [{ ...run, status: "silent" }], added: false });
    expect(onPage([run], { ...run, id: "other" }, true).list[0].id).toBe("other");
    expect(onPage([run], { ...run, id: "other" }, false)).toEqual({ list: [run], added: true });
  });

  test(
    "a wake-up that checked 25 people shows them on numbered pages in the backend's order",
    inLanguages(async () => {
      installBackend({ proactive_runs: { items: [crowded(25)], total: 1, nextOffset: null } });
      render(<ProactiveRuns />);
      const section = await screen.findByRole("region", { name: L().title });
      await within(section).findByText("Kişi 1");
      expect(shownPeople(section)).toEqual(people(1, PEOPLE_PAGE));
      const pages = within(section).getByRole("navigation", { name: t.ui.pagination.label });
      expect(within(pages).getByRole("button", { name: t.ui.pagination.previous })).toBeDisabled();
      await user.click(within(pages).getByRole("button", { name: "2" }));
      expect(shownPeople(section)).toEqual(people(PEOPLE_PAGE + 1, PEOPLE_PAGE * 2));
      const last = Math.ceil(25 / PEOPLE_PAGE);
      await user.click(within(pages).getByRole("button", { name: String(last) }));
      expect(shownPeople(section)).toEqual(people(PEOPLE_PAGE * (last - 1) + 1, 25));
      expect(within(pages).getByRole("button", { name: t.ui.pagination.next })).toBeDisabled();
      await user.click(within(pages).getByRole("button", { name: t.ui.pagination.previous }));
      expect(shownPeople(section)).toEqual(people(PEOPLE_PAGE * (last - 2) + 1, PEOPLE_PAGE * (last - 1)));
      cleanup();
    }),
  );

  test("a wake-up with only a few people shows them all with no pages", async () => {
    installBackend({ proactive_runs: { items: [crowded(PEOPLE_PAGE)], total: 1, nextOffset: null } });
    render(<ProactiveRuns />);
    const section = await screen.findByRole("region", { name: L().title });
    await within(section).findByText(`Kişi ${PEOPLE_PAGE}`);
    expect(shownPeople(section)).toEqual(people(1, PEOPLE_PAGE));
    expect(within(section).queryByRole("navigation")).toBeNull();
  });

  test("each wake-up pages its own people", async () => {
    installBackend({ proactive_runs: { items: [crowded(9), { ...crowded(8), id: "rd".padEnd(32, "0"), checks: crowded(8).checks.map((c, i) => ({ ...c, person: `Kişi ${101 + i}` })) }], total: 2, nextOffset: null } });
    render(<ProactiveRuns />);
    const section = await screen.findByRole("region", { name: L().title });
    await within(section).findByText("Kişi 101");
    const [, second] = within(section).getAllByRole("navigation", { name: t.ui.pagination.label });
    await user.click(within(second).getByRole("button", { name: "2" }));
    expect(within(section).getByText(`Kişi ${101 + PEOPLE_PAGE}`)).toBeInTheDocument();
    expect(within(section).getByText("Kişi 1")).toBeInTheDocument();
    expect(within(section).queryByText(`Kişi ${PEOPLE_PAGE + 1}`)).toBeNull();
  });

  test(
    "a hundred wake-ups come a numbered page at a time and never pile up",
    inLanguages(async () => {
      const all = Array.from({ length: 100 }, (_, i) => ({ ...crowded(1), id: `r${i}`.padEnd(32, "0"), checks: [{ ...crowded(1).checks[0], person: `Uyanış ${i + 1}` }] }));
      const asked: number[] = [];
      installBackend({
        proactive_runs: (args: { offset: number; limit: number }) => {
          asked.push(args.offset);
          return { items: all.slice(args.offset, args.offset + args.limit), total: all.length, nextOffset: args.offset + args.limit < all.length ? args.offset + args.limit : null };
        },
      });
      render(<ProactiveRuns />);
      const section = await screen.findByRole("region", { name: L().title });
      await within(section).findByText("Uyanış 1");
      const shown = () => within(section).queryAllByText(/^Uyanış \d+$/).map((el) => el.textContent);
      expect(shown()).toEqual(Array.from({ length: RUNS_PAGE }, (_, i) => `Uyanış ${i + 1}`));
      const pages = within(section).getByRole("navigation", { name: t.ui.pagination.label });
      const lastPage = Math.ceil(100 / RUNS_PAGE);
      expect(within(pages).getByRole("button", { name: String(lastPage) })).toBeInTheDocument();
      await user.click(within(pages).getByRole("button", { name: t.ui.pagination.next }));
      expect(await within(section).findByText(`Uyanış ${RUNS_PAGE + 1}`)).toBeInTheDocument();
      expect(shown()).toEqual(Array.from({ length: RUNS_PAGE }, (_, i) => `Uyanış ${RUNS_PAGE + i + 1}`));
      await user.click(within(pages).getByRole("button", { name: String(lastPage) }));
      expect(await within(section).findByText("Uyanış 100")).toBeInTheDocument();
      expect(shown()).toHaveLength(RUNS_PAGE);
      expect(asked).toEqual([0, RUNS_PAGE, (lastPage - 1) * RUNS_PAGE]);
      cleanup();
    }),
  );

  test("a new wake-up appears on the first page without growing it, and only counts on later pages", async () => {
    const all = Array.from({ length: RUNS_PAGE * 2 }, (_, i) => ({ ...crowded(1), id: `r${i}`.padEnd(32, "0"), startedAt: Date.now() - (i + 1) * 60_000, checks: [{ ...crowded(1).checks[0], person: `Uyanış ${i + 1}` }] }));
    installBackend({ proactive_runs: (args: { offset: number; limit: number }) => ({ items: all.slice(args.offset, args.offset + args.limit), total: all.length, nextOffset: null }) });
    render(<ProactiveRuns />);
    const section = await screen.findByRole("region", { name: L().title });
    await within(section).findByText("Uyanış 1");
    await fire("proactive://run", { ...crowded(1), id: "new".padEnd(32, "0"), status: "running", checks: [{ ...crowded(1).checks[0], person: "Yeni" }] });
    expect(await within(section).findByText("Yeni")).toBeInTheDocument();
    expect(within(section).queryAllByText(/^(Uyanış \d+|Yeni)$/)).toHaveLength(RUNS_PAGE);
    const pages = within(section).getByRole("navigation", { name: t.ui.pagination.label });
    expect(within(pages).getByRole("button", { name: "3" })).toBeInTheDocument();
  });
});
