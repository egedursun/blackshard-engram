import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ProactiveRun } from "@/lib/api";
import { fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { merge, PEOPLE_PAGE, ProactiveRuns, stepsOf } from "./proactive-runs";

const user = userEvent.setup({ delay: null });
const L = () => t.automation.proactive.runs;
const P = () => t.automation.proactive;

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
    expect(merge([run], { ...run, status: "silent" })).toHaveLength(1);
    expect(merge([run], { ...run, id: "other" })[0].id).toBe("other");
  });

  test(
    "a wake-up that checked 25 people shows them a page at a time in the backend's order, then folds back",
    inLanguages(async () => {
      installBackend({ proactive_runs: { items: [crowded(25)], total: 1, nextOffset: null } });
      render(<ProactiveRuns />);
      const section = await screen.findByRole("region", { name: L().title });
      await within(section).findByText("Kişi 1");
      expect(shownPeople(section)).toEqual(people(1, PEOPLE_PAGE));
      expect(within(section).queryByRole("button", { name: P().showLess })).toBeNull();
      for (let page = 2; PEOPLE_PAGE * (page - 1) < 25; page++) {
        const next = Math.min(PEOPLE_PAGE, 25 - PEOPLE_PAGE * (page - 1));
        const more = within(section).getByRole("button", { name: P().showMore(next) });
        expect(more).toHaveAttribute("aria-expanded", "false");
        await user.click(more);
        expect(shownPeople(section)).toEqual(people(1, Math.min(25, PEOPLE_PAGE * page)));
      }
      const less = within(section).getByRole("button", { name: P().showLess });
      expect(less).toHaveAttribute("aria-expanded", "true");
      await user.click(less);
      expect(shownPeople(section)).toEqual(people(1, PEOPLE_PAGE));
      expect(within(section).getByRole("button", { name: P().showMore(PEOPLE_PAGE) })).toBeInTheDocument();
      cleanup();
    }),
  );

  test("a wake-up with only a few people shows them all with no paging button", async () => {
    installBackend({ proactive_runs: { items: [crowded(PEOPLE_PAGE)], total: 1, nextOffset: null } });
    render(<ProactiveRuns />);
    const section = await screen.findByRole("region", { name: L().title });
    await within(section).findByText(`Kişi ${PEOPLE_PAGE}`);
    expect(shownPeople(section)).toEqual(people(1, PEOPLE_PAGE));
    expect(within(section).queryByRole("button", { name: /Kişi|kişi|more|less|göster/ })).toBeNull();
  });

  test("each wake-up pages its own people", async () => {
    installBackend({ proactive_runs: { items: [crowded(9), { ...crowded(8), id: "rd".padEnd(32, "0"), checks: crowded(8).checks.map((c, i) => ({ ...c, person: `Kişi ${101 + i}` })) }], total: 2, nextOffset: null } });
    render(<ProactiveRuns />);
    const section = await screen.findByRole("region", { name: L().title });
    await within(section).findByText("Kişi 101");
    const [first, second] = within(section).getAllByRole("button", { name: /kişi daha göster/ });
    expect(first).toHaveAccessibleName(P().showMore(Math.min(PEOPLE_PAGE, 9 - PEOPLE_PAGE)));
    expect(second).toHaveAccessibleName(P().showMore(Math.min(PEOPLE_PAGE, 8 - PEOPLE_PAGE)));
    await user.click(second);
    expect(within(section).getByText(`Kişi ${100 + Math.min(8, PEOPLE_PAGE * 2)}`)).toBeInTheDocument();
    expect(within(section).queryByText(`Kişi ${PEOPLE_PAGE + 1}`)).toBeNull();
  });
});
