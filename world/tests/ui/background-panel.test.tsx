import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changed } from "../../src/panel/controls-api";
import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot } from "./rig";

const NOW = Date.now();

type Call = { method: string; path: string; body: unknown };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function stub(routes: Record<string, (call: Call) => Response | Promise<Response>>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(String(input), "http://world.test");
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ method, path: url.pathname + url.search, body });
      const route = routes[`${method} ${url.pathname}`];
      if (route) return route({ method, path: url.pathname + url.search, body });
      if (url.pathname === "/api/background/wait") return new Promise<Response>(() => {});
      if (url.pathname === "/api/made") return json({ kind: "tasks", items: [], total: 0, next_offset: null });
      return json({ error: null }, 404);
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const JOB = { id: "job-1", command: "npm test", cwd: "/work", status: "running", exit_code: null, started_at: NOW - 20_000, ended_at: null, output: "", seen_at: NOW };
const JOB2 = { ...JOB, id: "job-2", command: "cargo build" };
const ROBOT = { job_id: "w-robot", title: "Kaynak araştırması", index: 0, status: "running", started_at: NOW - 30_000, ended_at: null, report: null, run_id: "run-1", prompt: "Üç kaynak bul", steps: 2, tool: "web_search", background: true };
const WAITING = { actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"ls"}', conversation_id: null, robot: null };

async function mounted(background: ReturnType<typeof vi.fn>) {
  const r = await rig({ messages: [msg({ message_id: 2, text: "Çalışıyorum.", job_id: "j9" })] });
  (r.api as unknown as { background: typeof background }).background = background;
  r.push(snapshot());
  await act(() => r.c.select(1));
  await refresh();
  return r;
}

async function refresh() {
  act(() => changed("background"));
  await act(async () => await new Promise((x) => setTimeout(x, 450)));
  await settle();
}

const toggle = (r: Awaited<ReturnType<typeof rig>>) => r.$("[data-background] > button")!;

describe("the background panel above the composer, as in BlackShard", () => {
  it("says when the background work can't be read and reads it again on retry", async () => {
    stub({});
    const background = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue({ robots: [], jobs: [JOB], tasks: [] });
    const r = await mounted(background);
    expect(r.$("[data-background]")).toBeNull();
    const alert = r.$$('[role="alert"]').find((a) => a.textContent!.includes("Arka plandaki işler şu an okunamadı."))!;
    expect(alert).toBeTruthy();
    await act(async () => fireEvent.click(within(alert).getByRole("button", { name: /Yeniden dene/ })));
    await act(async () => await new Promise((x) => setTimeout(x, 450)));
    await settle();
    expect(r.$('[data-background-job="running"]')).not.toBeNull();
    expect(r.$$('[role="alert"]').some((a) => a.textContent!.includes("okunamadı"))).toBe(false);
  });

  it("keeps the work it has and shows the error under the header when the tasks can't be read", async () => {
    stub({ "GET /api/made": () => json({ error: null }, 503) });
    const r = await mounted(vi.fn(async () => ({ robots: [], jobs: [JOB], tasks: [] })));
    const panel = r.$("[data-background]")!;
    expect(within(panel).getByRole("alert").textContent).toContain("Arka plandaki işler şu an okunamadı.");
    expect(within(panel).getByRole("button", { name: /Yeniden dene/ })).toBeTruthy();
    expect(r.$('[data-background-job="running"]')).not.toBeNull();
  });

  it("lists the tasks made in this chat first, ticks one off, cancels after asking and opens all tasks", async () => {
    const tasks = [
      { id: "t1", title: "Deniz feneri raporunu bitir ve kaynakçayı ekle", details: "", status: "in_progress", due: "2026-12-30", updated_at: NOW - 60_000, own: true },
      { id: "t2", title: "Kaynakları topla", details: "", status: "done", due: null, updated_at: NOW - 30_000, own: true },
      { id: "t3", title: "Başka sohbetin görevi", details: "", status: "open", due: null, updated_at: NOW - 30_000, own: true },
    ];
    const calls = stub({
      "GET /api/made": () => json({ kind: "tasks", items: tasks, total: tasks.length, next_offset: null }),
      "POST /api/tasks/t1/status": (c) => {
        tasks[0].status = (c.body as { status: string }).status;
        return json({ task: tasks[0] });
      },
    });
    const r = await mounted(vi.fn(async () => ({ robots: [ROBOT], jobs: [], tasks: ["t1", "t2"] })));
    expect(r.$("[data-background-tasks]")!.textContent!.trim()).toBe("Görevler 1/2");
    if (toggle(r).getAttribute("aria-expanded") !== "true") act(() => fireEvent.click(toggle(r)));
    expect(r.$$("[data-background-task]").map((t) => t.getAttribute("data-background-task"))).toEqual(["in_progress", "done"]);
    expect(r.$('[data-background-task="in_progress"]')!.textContent).toContain("son gün");
    expect(r.$('[data-background-task="done"]')!.querySelector("[data-task-check]")).not.toBeNull();
    expect(r.$("[data-background]")!.textContent).toContain("Bu sohbetin görevleri");
    expect(r.$("[data-background]")!.textContent).not.toContain("Başka sohbetin görevi");
    expect(await seriousViolations(r.$("[data-background]")!)).toEqual([]);
    await act(async () => fireEvent.click(r.$('[data-background-task="in_progress"] [data-task-check]')!));
    await settle();
    expect(calls.find((c) => c.path === "/api/tasks/t1/status")?.body).toEqual({ status: "done" });
    expect(r.$("[data-background-tasks]")!.textContent!.trim()).toBe("Görevler 2/2");
    tasks[0].status = "open";
    await act(async () => fireEvent.click(r.$("[data-background-all-tasks]")!));
    await settle();
    expect(r.$("[data-tasks]") ?? r.$("[data-dialog-pending]")).not.toBeNull();
  });

  it("reads the tasks again when this chat makes a new one", async () => {
    const tasks: unknown[] = [];
    stub({ "GET /api/made": () => json({ kind: "tasks", items: tasks, total: tasks.length, next_offset: null }) });
    let view = { robots: [] as unknown[], jobs: [JOB] as unknown[], tasks: [] as string[] };
    const r = await mounted(vi.fn(async () => view));
    expect(r.$("[data-background-tasks]")).toBeNull();
    tasks.push({ id: "t7", title: "Yeni görev", details: "", status: "open", due: null, updated_at: NOW, own: true });
    view = { ...view, tasks: ["t7"] };
    await refresh();
    expect(r.$("[data-background-tasks]")!.textContent!.trim()).toBe("Görevler 0/1");
  });

  it("stops a running robot and command from its row after asking", async () => {
    const calls = stub({
      "POST /api/helpers/run-1/0/stop": () => json({ stopped: 1 }),
      "POST /api/shells/job-1/stop": () => json({ stopped: true }),
    });
    const r = await mounted(vi.fn(async () => ({ robots: [ROBOT], jobs: [JOB], tasks: [] })));
    if (toggle(r).getAttribute("aria-expanded") !== "true") act(() => fireEvent.click(toggle(r)));
    await act(async () => fireEvent.click(r.$('[aria-label="Durdur: Kaynak araştırması"]')!));
    expect(r.$("[data-confirm-stop=helper]")!.textContent).toContain("“Kaynak araştırması”");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/helpers/run-1/0/stop")).toBe(true);
    await act(async () => fireEvent.click(r.$('[aria-label="Durdur: npm test"]')!));
    expect(r.$("[data-confirm-stop=job]")!.textContent).toContain("“npm test”");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/shells/job-1/stop")).toBe(true);
  });

  it("closes while an approval or a question is waiting and does not open over it when new work starts", async () => {
    stub({});
    let view = { robots: [] as unknown[], jobs: [JOB] as unknown[], tasks: [] as string[] };
    const r = await mounted(vi.fn(async () => view));
    expect(toggle(r).getAttribute("aria-expanded")).toBe("true");
    act(() => r.push({ type: "approval", ...WAITING }));
    await settle();
    expect(toggle(r).getAttribute("aria-expanded")).toBe("false");
    view = { robots: [ROBOT], jobs: [JOB, JOB2], tasks: [] };
    await refresh();
    expect(r.$("[data-background-working]")!.textContent!.trim()).toBe("3 iş arka planda");
    expect(toggle(r).getAttribute("aria-expanded")).toBe("false");
    act(() => r.push({ type: "approval", ...WAITING, state: "allowed" }));
    await settle();
    expect(toggle(r).getAttribute("aria-expanded")).toBe("false");
    view = { robots: [ROBOT], jobs: [JOB], tasks: [] };
    await refresh();
    expect(toggle(r).getAttribute("aria-expanded")).toBe("true");
    act(() =>
      r.push({
        type: "question",
        question_id: "q1",
        job_id: "j",
        call_id: "c2",
        conversation_id: 1,
        state: "waiting",
        asked_at: NOW,
        questions: [{ question: "Hangisi?", header: "Seçim", multi_select: false, options: [{ label: "Bu", description: null }, { label: "Şu", description: null }] }],
      }),
    );
    await settle();
    expect(r.$("[data-question-bar]")).not.toBeNull();
    expect(toggle(r).getAttribute("aria-expanded")).toBe("false");
  });
});
