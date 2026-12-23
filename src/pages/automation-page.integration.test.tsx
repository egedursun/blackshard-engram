import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { AgentTask, AgentTrigger } from "@/lib/api";
import { AutomationPage } from "@/pages/automation-page";
import { CARDS_PAGE, PEOPLE_PAGE } from "@/pages/automation/proactive-runs";
import { cardPage } from "@/lib/api/automation";
import { fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

const TODAY = new Date(2026, 11, 19, 12, 0).getTime();
const tasks = fixture("tasks_list") as AgentTask[];
const triggers = fixture("triggers_list") as AgentTrigger[];

function renderPage(onOpenChat = vi.fn()) {
  render(<AutomationPage name="Elif" onOpenChat={onOpenChat} />);
  return onOpenChat;
}

async function openTab(name: string) {
  await userEvent.click(screen.getByRole("tab", { name: new RegExp(name) }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TODAY);
  localStorage.clear();
  setDeviceLanguage("tr");
  installBackend({ cron_preview: fixture("cron_preview") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("tasks", () => {
  test(
    "the summary counts open work and the list shows what is still to do, nearest first",
    inLanguages(async () => {
      const view = render(<AutomationPage name="Elif" onOpenChat={() => undefined} />);
      const L = t.automation;
      expect(await screen.findByText(L.tiles.tasks.value(2))).toBeInTheDocument();
      const list = await screen.findAllByRole("checkbox");
      expect(list).toHaveLength(3);
      const rows = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
      expect(rows[0]).toContain("Deniz'in doğum günü hediyesini bul");
      expect(rows[0]).toContain(L.tasks.dueTomorrow);
      expect(rows.some((r) => r.includes("Rendeyi teşekkürle iade et"))).toBe(false);
      view.unmount();
    }),
  );

  test("ticking a task marks it done and a status filter shows finished ones", async () => {
    onCommand("task_set_status", null);
    renderPage();
    const [first] = await screen.findAllByRole("checkbox", { name: t.automation.tasks.markDone });
    await userEvent.click(first);
    expect(commandCalls("task_set_status")[0]?.args).toEqual({ id: tasks[0].id, status: "done" });
    await userEvent.click(screen.getByRole("button", { name: new RegExp(t.common.filters) }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: t.automation.tasks.statusLabel }), "done");
    expect((await screen.findAllByText("Rendeyi teşekkürle iade et")).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  });

  test("a search with no match says so and can be cleared", async () => {
    renderPage();
    await screen.findAllByRole("checkbox");
    await userEvent.type(screen.getByRole("searchbox", { name: t.automation.tasks.search }), "uzay gemisi");
    expect(await screen.findByText(t.ui.noResults.searched(t.common.nouns.task))).toBeInTheDocument();
    expect(screen.getByText(t.ui.noResults.total(3, t.common.nouns.task))).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: t.ui.noResults.clearSearch }).at(-1)!);
    expect(await screen.findAllByRole("checkbox")).toHaveLength(3);
  });

  test("the notes in a task are searched too", async () => {
    renderPage();
    await screen.findAllByRole("checkbox");
    await userEvent.type(screen.getByRole("searchbox", { name: t.automation.tasks.search }), "ahşap kutu");
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(2));
    expect(screen.getAllByText("Deniz'in doğum günü hediyesini bul").length).toBeGreaterThan(0);
  });

  test("a task's details show its notes and lead to its chat", async () => {
    const onOpenChat = renderPage();
    await screen.findAllByRole("checkbox");
    expect(await screen.findByText("Ahşap kutu fikri daha iyi.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: new RegExp(t.automation.tasks.openChat) }));
    expect(onOpenChat).toHaveBeenCalledWith("c".repeat(32));
  });

  test("deleting a task asks first", async () => {
    onCommand("task_delete", null);
    renderPage();
    await screen.findAllByRole("checkbox");
    await userEvent.click(screen.getByRole("button", { name: t.automation.tasks.delete }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(t.automation.tasks.deleteTitle);
    await userEvent.click(within(dialog).getByRole("button", { name: t.automation.tasks.delete }));
    expect(commandCalls("task_delete")[0]?.args).toEqual({ id: tasks[0].id });
  });

  test("a failed action is shown at the top of the page", async () => {
    onCommand("task_set_status", () => {
      throw { code: "io", message: "Görev kaydedilemedi." };
    });
    renderPage();
    const [first] = await screen.findAllByRole("checkbox", { name: t.automation.tasks.markDone });
    await userEvent.click(first);
    expect(await screen.findByRole("alert")).toHaveTextContent("Görev kaydedilemedi.");
  });

  test("while tasks load the list says it is loading, not that there are none", async () => {
    let release: (list: AgentTask[]) => void = () => undefined;
    onCommand("tasks_list", () => new Promise<AgentTask[]>((resolve) => (release = resolve)));
    renderPage();
    expect((await screen.findAllByRole("status", { name: t.common.loading })).length).toBeGreaterThan(0);
    expect(screen.queryByText(t.automation.tasks.empty)).not.toBeInTheDocument();
    expect(screen.queryByText(t.automation.tiles.tasks.value(0))).not.toBeInTheDocument();
    expect(screen.queryByText(t.automation.tasks.count(0))).not.toBeInTheDocument();
    release(tasks);
    expect(await screen.findAllByRole("checkbox")).toHaveLength(3);
  });

  test("tasks that fail to load show the reason with a retry instead of an empty list", async () => {
    let fail = true;
    onCommand("tasks_list", () => {
      if (fail) throw { code: "io", message: "Görevler okunamadı." };
      return tasks;
    });
    renderPage();
    expect(await screen.findByText("Görevler okunamadı.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(t.automation.loadFailed.tasks);
    expect(screen.queryByText(t.automation.tasks.empty)).not.toBeInTheDocument();
    expect(screen.queryByText(t.automation.tiles.tasks.value(0))).not.toBeInTheDocument();
    expect(screen.getAllByText(t.ui.loadError.valueUnknown).length).toBeGreaterThan(0);
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findAllByRole("checkbox")).toHaveLength(3);
    expect(screen.queryByText("Görevler okunamadı.")).not.toBeInTheDocument();
  });

  test("a change event reloads the tasks", async () => {
    renderPage();
    await screen.findAllByRole("checkbox");
    onCommand("tasks_list", [...tasks, { ...tasks[1], id: "t9".repeat(16), title: "Yeni görev" }]);
    await fire("tasks://changed", null);
    expect(await screen.findByText("Yeni görev")).toBeInTheDocument();
  });

  test("with no tasks at all it explains what tasks are", async () => {
    onCommand("tasks_list", []);
    renderPage();
    expect((await screen.findAllByText(t.automation.tasks.empty)).length).toBeGreaterThan(0);
  });
});

describe("triggers", () => {
  beforeEach(() => {
    onCommand("trigger_runs", fixture("trigger_runs"));
  });

  test(
    "lists triggers with the next run and the runs of the selected one",
    inLanguages(async () => {
      const view = render(<AutomationPage name="Elif" onOpenChat={() => undefined} />);
      await openTab(t.automation.tiles.triggers.label);
      expect((await screen.findAllByText("Sabah özeti")).length).toBeGreaterThan(0);
      expect(screen.getByText("Kapı zili")).toBeInTheDocument();
      await waitFor(() => expect(commandCalls("trigger_runs").length).toBeGreaterThan(0));
      expect(localStorage.getItem("blackshard.automation.tab")).toBe("triggers");
      view.unmount();
    }),
  );

  test("runs of an earlier trigger that arrive late never show under the one now selected", async () => {
    const slow: Record<string, (v: unknown) => void> = {};
    onCommand("trigger_runs", (a: { id: string }) => new Promise((resolve) => (slow[a.id] = resolve)));
    renderPage();
    await openTab(t.automation.tiles.triggers.label);
    await waitFor(() => expect(Object.keys(slow)).toHaveLength(1));
    const firstId = Object.keys(slow)[0];
    const other = triggers.find((x) => x.id !== firstId && x.enabled)!;
    await userEvent.click(screen.getAllByRole("button", { name: new RegExp(other.name) })[0]);
    await waitFor(() => expect(slow[other.id]).toBeDefined());
    slow[other.id]({ items: [], nextOffset: null });
    expect(await screen.findByText(t.automation.triggers.noRuns)).toBeInTheDocument();
    slow[firstId](fixture("trigger_runs"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(t.automation.triggers.noRuns)).toBeInTheDocument();
  });

  test("a trigger can be run now, paused and deleted", async () => {
    onCommands({ trigger_run: null, trigger_set_enabled: (a: { id: string; enabled: boolean }) => ({ ...triggers[0], enabled: a.enabled }), trigger_delete: null });
    renderPage();
    await openTab(t.automation.tiles.triggers.label);
    await screen.findAllByText("Sabah özeti");
    await userEvent.click(screen.getByRole("button", { name: new RegExp(t.automation.triggers.runNow) }));
    expect(commandCalls("trigger_run")[0]?.args).toEqual({ id: triggers[0].id });
    await userEvent.click(screen.getByRole("switch", { name: t.automation.triggers.pause }));
    expect(commandCalls("trigger_set_enabled")[0]?.args).toEqual({ id: triggers[0].id, enabled: false });
    await userEvent.click(screen.getByRole("button", { name: t.automation.triggers.delete }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.automation.triggers.delete }));
    expect(commandCalls("trigger_delete")[0]?.args).toEqual({ id: triggers[0].id });
  });

  test("a new scheduled trigger is created from the easy schedule", async () => {
    const created = { ...triggers[0], id: "n1".repeat(16), name: "Akşam özeti" };
    onCommand("trigger_create", created);
    renderPage();
    await openTab(t.automation.tiles.triggers.label);
    await screen.findAllByText("Sabah özeti");
    await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${t.automation.triggers.addShort}`) }));
    const dialog = await screen.findByRole("dialog");
    const D = t.automation.dialog;
    await userEvent.type(within(dialog).getByLabelText(D.name), "Akşam özeti");
    await userEvent.type(within(dialog).getByLabelText(D.prompt), "Günü özetle.");
    expect(await within(dialog).findByText(new RegExp(D.schedule.next))).toBeInTheDocument();
    const create = within(dialog).getByRole("button", { name: D.create });
    await waitFor(() => expect(create).toBeEnabled());
    await userEvent.click(create);
    await waitFor(() => expect(commandCalls("trigger_create")[0]?.args).toMatchObject({ input: { name: "Akşam özeti", kind: "cron", cron: "0 9 * * 1-5", prompt: "Günü özetle." } }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("an invalid schedule keeps the create button off and says what is wrong", async () => {
    onCommand("cron_preview", (a: { expr: string }) => (a.expr.trim().split(/\s+/).length === 5 ? fixture("cron_preview") : { next: [], error: "bad" }));
    renderPage();
    await openTab(t.automation.tiles.triggers.label);
    await screen.findAllByText("Sabah özeti");
    await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${t.automation.triggers.addShort}`) }));
    const dialog = await screen.findByRole("dialog");
    const D = t.automation.dialog;
    await userEvent.type(within(dialog).getByLabelText(D.name), "Bozuk");
    await userEvent.type(within(dialog).getByLabelText(D.prompt), "x");
    await userEvent.click(within(dialog).getByRole("radio", { name: D.schedule.modes.expr }));
    const expr = within(dialog).getByRole("textbox", { name: D.schedule.modes.expr });
    await userEvent.clear(expr);
    await userEvent.type(expr, "0 9 *");
    expect(await within(dialog).findByText(new RegExp(D.schedule.fieldCount(3)))).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: D.create })).toBeDisabled();
  });

  test("a new web-address trigger shows its address once it is made", async () => {
    const hook = triggers.find((x) => x.kind === "webhook")!;
    onCommand("trigger_create", hook);
    onCommand("serve_status", { ...fixture("serve_status"), running: true, address: "http://127.0.0.1:7731/v1" });
    renderPage();
    await openTab(t.automation.tiles.triggers.label);
    await screen.findAllByText("Sabah özeti");
    await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${t.automation.triggers.addShort}`) }));
    const dialog = await screen.findByRole("dialog");
    const D = t.automation.dialog;
    await userEvent.type(within(dialog).getByLabelText(D.name), "Kapı zili");
    await userEvent.click(within(dialog).getByRole("radio", { name: t.automation.triggers.kinds.webhook }));
    await userEvent.type(within(dialog).getByLabelText(D.prompt), "Haber ver.");
    await userEvent.click(within(dialog).getByRole("button", { name: D.create }));
    expect(await within(dialog).findByText(D.createdTitle)).toBeInTheDocument();
    expect(within(dialog).getAllByText(hook.url!, { exact: false }).length).toBeGreaterThan(0);
  });

  test("triggers that fail to load show the reason with a retry", async () => {
    let fail = true;
    onCommand("triggers_list", () => {
      if (fail) throw { code: "io", message: "Tetikleyiciler okunamadı." };
      return triggers;
    });
    renderPage();
    await openTab(t.automation.tiles.triggers.label);
    expect(await screen.findByText("Tetikleyiciler okunamadı.")).toBeInTheDocument();
    expect(screen.queryByText(t.automation.triggers.emptyTitle)).not.toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    expect((await screen.findAllByText("Sabah özeti")).length).toBeGreaterThan(0);
  });
});

describe("reaching out", () => {
  test(
    "shows the settings, the reasons it stayed quiet and its conversations",
    inLanguages(async () => {
      onCommand("proactive_conversations", fixture("proactive_conversations"));
      const onOpenChat = vi.fn();
      const view = render(<AutomationPage name="Elif" onOpenChat={onOpenChat} />);
      await openTab(t.automation.tiles.proactive.label);
      const P = t.automation.proactive;
      expect(await screen.findByRole("switch", { name: P.enable })).not.toBeChecked();
      expect(screen.getByRole("region", { name: P.reasonsTitle })).toBeInTheDocument();
      await userEvent.click(await screen.findByRole("button", { name: /Deniz/ }));
      expect(onOpenChat).toHaveBeenCalledWith("s-pro-deniz");
      view.unmount();
    }),
  );

  test(
    "the reasons it stayed quiet for 25 people come on numbered pages",
    inLanguages(async () => {
      const lastReasons = Array.from({ length: 25 }, (_, i) => ({ person: `Kişi ${i + 1}`, reason: `Sebep ${i + 1}` }));
      onCommands({ proactive_conversations: fixture("proactive_conversations"), proactive_get: { ...fixture("proactive_get"), lastReasons } });
      const view = render(<AutomationPage name="Elif" onOpenChat={() => undefined} />);
      await openTab(t.automation.tiles.proactive.label);
      const P = t.automation.proactive;
      const region = await screen.findByRole("region", { name: P.reasonsTitle });
      const shown = () => within(region).queryAllByText(/^Sebep \d+$/).map((el) => el.textContent);
      const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `Sebep ${from + i}`);
      expect(shown()).toEqual(range(1, PEOPLE_PAGE));
      const pages = within(region).getByRole("navigation", { name: t.ui.pagination.label });
      await userEvent.click(within(pages).getByRole("button", { name: t.ui.pagination.next }));
      expect(shown()).toEqual(range(PEOPLE_PAGE + 1, PEOPLE_PAGE * 2));
      const last = Math.ceil(25 / PEOPLE_PAGE);
      await userEvent.click(within(pages).getByRole("button", { name: String(last) }));
      expect(shown()).toEqual(range(PEOPLE_PAGE * (last - 1) + 1, 25));
      view.unmount();
    }),
  );

  test("turning it on saves, and a bad interval is refused before saving", async () => {
    onCommands({
      proactive_conversations: fixture("proactive_conversations"),
      proactive_save: (a: { settings: unknown }) => ({ ...fixture("proactive_get"), settings: a.settings }),
    });
    renderPage();
    await openTab(t.automation.tiles.proactive.label);
    const P = t.automation.proactive;
    await userEvent.click(await screen.findByRole("switch", { name: P.enable }));
    await waitFor(() => expect(commandCalls("proactive_save")[0]?.args).toMatchObject({ settings: { enabled: true } }));
    const count = screen.getByRole("spinbutton", { name: P.everyCount });
    await userEvent.clear(count);
    await userEvent.type(count, "0{Enter}");
    expect(await screen.findByText(P.invalidEvery)).toBeInTheDocument();
    expect(commandCalls("proactive_save")).toHaveLength(1);
    await userEvent.clear(count);
    await userEvent.type(count, "6{Enter}");
    await waitFor(() => expect(commandCalls("proactive_save")[1]?.args).toMatchObject({ settings: { every: 6 } }));
  });

  test("a failed save rolls back to what the backend has", async () => {
    onCommands({
      proactive_conversations: fixture("proactive_conversations"),
      proactive_save: () => {
        throw { code: "io", message: "Ayar kaydedilemedi." };
      },
    });
    renderPage();
    await openTab(t.automation.tiles.proactive.label);
    await userEvent.click(await screen.findByRole("switch", { name: t.automation.proactive.enable }));
    expect(await screen.findByText("Ayar kaydedilemedi.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("switch", { name: t.automation.proactive.enable })).not.toBeChecked());
  });

  test("when the settings cannot be read the tab says so instead of staying blank", async () => {
    let fail = true;
    onCommands({
      proactive_conversations: fixture("proactive_conversations"),
      proactive_get: () => {
        if (fail) throw { code: "io", message: "Ayarlar okunamadı." };
        return fixture("proactive_get");
      },
    });
    renderPage();
    await openTab(t.automation.tiles.proactive.label);
    expect(await screen.findByText("Ayarlar okunamadı.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findByRole("switch", { name: t.automation.proactive.enable })).toBeInTheDocument();
  });
});

describe("on a phone", () => {
  test("the people a wake-up checked come on the one set of page numbers", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) => ({ matches: query.includes("max-width: 767px"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
    );
    const checks = Array.from({ length: 25 }, (_, i) => ({ person: `Kişi ${i + 1}`, sessionId: `s-${i}`, status: "silent" as const, blocks: [], text: null, reason: null, error: null }));
    onCommands({ proactive_conversations: fixture("proactive_conversations"), proactive_run_cards: (args: { offset: number; limit: number }) => cardPage([{ id: "rp".padEnd(32, "0"), startedAt: TODAY - 60_000, finishedAt: TODAY, status: "silent" as const, error: null, checks }], args.offset, args.limit) });
    renderPage();
    await userEvent.click(within(await screen.findByRole("radiogroup", { name: t.automation.title })).getByRole("radio", { name: t.automation.tiles.proactive.short }));
    const P = t.automation.proactive;
    const runs = await screen.findByRole("region", { name: P.runs.title });
    await within(runs).findByText("Kişi 1");
    expect(within(runs).queryByText(`Kişi ${CARDS_PAGE + 1}`)).toBeNull();
    expect(within(runs).getAllByRole("navigation", { name: t.ui.pagination.label })).toHaveLength(1);
    await userEvent.click(within(runs).getByRole("button", { name: "2" }));
    expect(await within(runs).findByText(`Kişi ${CARDS_PAGE + 1}`)).toBeInTheDocument();
  });

  test("the three summary tiles become one segmented switch", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) => ({ matches: query.includes("max-width: 767px"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
    );
    renderPage();
    const group = await screen.findByRole("radiogroup", { name: t.automation.title });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    await userEvent.click(within(group).getByRole("radio", { name: new RegExp(t.automation.tiles.triggers.label) }));
    expect(within(group).getByRole("radio", { name: new RegExp(t.automation.tiles.triggers.label) })).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem("blackshard.automation.tab")).toBe("triggers");
  });
});
