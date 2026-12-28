import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changed } from "../../src/panel/controls-api";
import { LangContext } from "../../src/ui/i18n";
import { ArtifactSourceProvider, ArtifactViewer, type Artifact, type ArtifactSource } from "../../src/ui/chat/artifact";
import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot, SETUP } from "./rig";

const NOW = Date.now();

type Call = { method: string; path: string; body: unknown };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

type Routes = Record<string, (call: Call) => Response | Promise<Response>>;

function stub(routes: Routes) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(String(input), "http://world.test");
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      const call = { method, path: url.pathname + url.search, body };
      calls.push(call);
      const route = routes[`${method} ${url.pathname}`];
      if (route) return route(call);
      if (url.pathname === "/api/background/wait") return new Promise<Response>(() => {});
      return json({ error: { code: "not_this_worlds", tr: "Bu, bu evrenin işi değil.", en: "This isn't this world's work." } }, 404);
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const ROBOT = { job_id: "w-robot", title: "Kaynak araştırması", index: 0, status: "running", started_at: NOW - 30_000, ended_at: null, report: null, run_id: "run-1", prompt: "Deniz feneri üzerine üç kaynak bul", steps: 2, tool: "web_search", background: true };
const JOB = { id: "job-1", command: "npm test\n--watch", cwd: "/Users/deniz/proje", status: "running", exit_code: null, started_at: NOW - 20_000, ended_at: null, output: "görülen çıktı\n", seen_at: NOW };
const FULL = { id: "job-1", command: "npm test\n--watch", cwd: "/Users/deniz/proje", status: "running", exit_code: null, started_at: NOW - 20_000, finished_at: null, bytes: 30 };

async function withBackground(view: { robots: unknown[]; jobs: unknown[] }) {
  const r = await rig({ messages: [msg({ message_id: 2, text: "Çalışıyorum.", job_id: "j9" })] });
  (r.api as unknown as { background: () => Promise<unknown> }).background = vi.fn(async () => view);
  r.push(snapshot());
  await act(() => r.c.select(1));
  act(() => changed("background"));
  await act(async () => await new Promise((x) => setTimeout(x, 450)));
  await settle();
  const panel = r.$("[data-background]")!;
  const toggle = panel.querySelector("button")!;
  if (toggle.getAttribute("aria-expanded") !== "true") act(() => fireEvent.click(toggle));
  return { r, panel };
}

describe("background work above the composer", () => {
  it("shows a command's whole output from BlackShard and stops it after asking", async () => {
    const calls = stub({
      "GET /api/shells/job-1/output": () => json({ job: FULL, output: "3 test geçti\n", offset: 13, more: false }),
      "POST /api/shells/job-1/stop": () => json({ stopped: true }),
    });
    const { r } = await withBackground({ robots: [], jobs: [JOB] });
    await act(async () => fireEvent.click(r.$('[data-background-job="running"]')!));
    await settle();
    const dialog = r.$("[data-job-dialog]")!;
    expect(dialog.getAttribute("data-job-source")).toBe("blackshard");
    expect(r.$("[data-job-output]")!.textContent).toBe("3 test geçti\n");
    expect(dialog.textContent).toContain("Çıktı");
    expect(dialog.textContent).not.toContain("job-1");
    await act(async () => fireEvent.click(r.$("[data-job-stop]")!));
    const confirm = r.$("[data-confirm-stop=job]")!;
    expect(confirm.textContent).toContain("Komut durdurulsun mu?");
    expect(confirm.textContent).toContain("“npm test” hemen sonlandırılır.");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/shells/job-1/stop")).toBe(true);
  });

  it("falls back to the output the agent has read when BlackShard can't give the whole of it", async () => {
    stub({});
    const { r } = await withBackground({ robots: [], jobs: [JOB] });
    await act(async () => fireEvent.click(r.$('[data-background-job="running"]')!));
    await settle();
    const dialog = r.$("[data-job-dialog]")!;
    expect(dialog.getAttribute("data-job-source")).toBe("seen");
    expect(r.$("[data-job-output]")!.textContent).toBe("görülen çıktı\n");
    expect(dialog.textContent).toContain("Engramın okuduğu çıktı");
    expect(await seriousViolations(dialog)).toEqual([]);
  });

  it("sends a robot a note and stops it from its dialog", async () => {
    const calls = stub({
      "POST /api/helpers/run-1/0/message": () => json({ state: "running" }),
      "POST /api/helpers/run-1/0/stop": () => json({ stopped: 1 }),
    });
    const { r } = await withBackground({ robots: [ROBOT], jobs: [] });
    await act(async () => fireEvent.click(r.$('[data-background-robot="running"]')!));
    await settle();
    const dialog = r.$("[data-robot-dialog]")!;
    const form = dialog.querySelector("[data-helper-form]") as HTMLElement;
    const field = within(form).getByRole("textbox", { name: "Yardımcıya not" });
    expect(field.getAttribute("placeholder")).toContain("Çalışırken bir şey ekle");
    fireEvent.change(field, { target: { value: "Fotoğraf da ekle" } });
    await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Gönder" })));
    await settle();
    expect(calls.find((c) => c.path === "/api/helpers/run-1/0/message")?.body).toEqual({ text: "Fotoğraf da ekle" });
    expect((field as HTMLInputElement).value).toBe("");
    await act(async () => fireEvent.click(r.$("[data-robot-stop]")!));
    expect(r.$("[data-confirm-stop=helper]")!.textContent).toContain("“Kaynak araştırması”");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/helpers/run-1/0/stop")).toBe(true);
  });

  it("offers to pick a finished robot up again, without a stop", async () => {
    stub({});
    const { r } = await withBackground({ robots: [{ ...ROBOT, status: "done", ended_at: NOW - 1_000, report: "Üç kaynak buldum." }], jobs: [] });
    await act(async () => fireEvent.click(r.$('[data-background-robot="done"]')!));
    await settle();
    const dialog = r.$("[data-robot-dialog]")!;
    expect(r.$("[data-robot-stop]")).toBeNull();
    expect(within(dialog.querySelector("[data-helper-form]") as HTMLElement).getByRole("textbox").getAttribute("placeholder")).toContain("Kaldığı yerden devam etsin");
  });
});

describe("the agent's own tasks", () => {
  it("are ticked off, reopened and cancelled after asking, while others stay read-only", async () => {
    const tasks = [
      { id: "t1", title: "Raporu bitir", details: "", status: "open", due: null, updated_at: NOW - 60_000, own: true },
      { id: "t2", title: "Faturayı öde", details: "", status: "in_progress", due: null, updated_at: NOW - 60_000, own: false },
    ];
    const calls = stub({
      "GET /api/made": () => json({ kind: "tasks", items: tasks, total: 2, next_offset: null }),
      "POST /api/tasks/t1/status": (c) => {
        tasks[0].status = (c.body as { status: string }).status;
        return json({ task: tasks[0] });
      },
    });
    const r = await rig();
    r.push(snapshot());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Görevler" })));
    await waitFor(() => expect(r.$("[data-tasks] [data-task]")).not.toBeNull());
    const dialog = r.$("[data-tasks]")!;
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(1);
    await act(async () => fireEvent.click(within(dialog).getByRole("checkbox", { name: "Bitti olarak işaretle: Raporu bitir" })));
    await settle();
    expect(calls.find((c) => c.path === "/api/tasks/t1/status")?.body).toEqual({ status: "done" });
    act(() => fireEvent.click(within(dialog).getByRole("radio", { name: /Tümü/ })));
    await act(async () => fireEvent.click(within(dialog).getByRole("checkbox", { name: "Yeniden aç: Raporu bitir" })));
    await settle();
    expect(calls.filter((c) => c.path === "/api/tasks/t1/status").at(-1)?.body).toEqual({ status: "open" });
    expect(within(dialog).queryByRole("button", { name: "İptal et: Faturayı öde" })).toBeNull();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "İptal et: Raporu bitir" })));
    expect(r.$("[data-confirm-stop=task]")!.textContent).toContain("“Raporu bitir” iptal edilir ve engram artık bunun için çalışmaz.");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.filter((c) => c.path === "/api/tasks/t1/status").at(-1)?.body).toEqual({ status: "cancelled" });
  });
});

describe("tasks kept up to date", () => {
  it("reload while the tasks are open when BlackShard says they changed", async () => {
    let waits = 0;
    const calls = stub({
      "GET /api/made": () => json({ kind: "tasks", items: [{ id: "t1", title: "Raporu bitir", details: "", status: "open", due: null, updated_at: NOW, own: true }], total: 1, next_offset: null }),
      "GET /api/background/wait": () => {
        waits += 1;
        if (waits === 1) return json({ cursor: "5", changed: false, tasks: false });
        if (waits === 2) return json({ cursor: "6", changed: false, tasks: true });
        return new Promise<Response>(() => {});
      },
    });
    const r = await rig();
    r.push(snapshot());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Görevler" })));
    await waitFor(() => expect(r.$("[data-tasks] [data-task]")).not.toBeNull());
    await waitFor(() => expect(calls.filter((c) => c.path.startsWith("/api/made?kind=tasks")).length).toBeGreaterThanOrEqual(2));
    expect(calls.filter((c) => c.path.startsWith("/api/background/wait"))[1]?.path).toBe("/api/background/wait?after=5");
  });
});

describe("going back to a message", () => {
  const messages = [
    msg({ message_id: 1, seq: 1, role: "person", text: "Notu kısalt", created_at: NOW - 120_000 }),
    msg({ message_id: 2, seq: 2, role: "agent", text: "Kısalttım.", created_at: NOW - 110_000 }),
  ];

  it("shows what changes, goes back in the chat and the files, and puts the words back in the composer", async () => {
    const calls = stub({
      "GET /api/rewind": () => json({ files: ["/Users/deniz/notlar/not.md", "/Users/deniz/notlar/eski.md"], messages: 2 }),
      "POST /api/rewind": () => json({ text: "Notu kısalt", restored: ["/Users/deniz/notlar/not.md", "/Users/deniz/notlar/eski.md"] }),
    });
    const r = await rig({ messages });
    r.push(snapshot());
    await settle();
    await act(async () => fireEvent.click(within(r.$('li[data-id="1"]')!).getByRole("button", { name: "Buradan geri dön" })));
    await settle();
    expect(calls.some((c) => c.path === "/api/rewind?message=1")).toBe(true);
    const dialog = r.$("[data-rewind-dialog]")!;
    expect(dialog.textContent).toContain("Bu mesaja geri dönülsün mü?");
    expect(dialog.textContent).toContain("Bu mesaj ve sonrasındaki 1 mesaj sohbetten kaldırılır");
    expect(within(dialog).getByRole("radio", { name: /Sohbeti ve dosyaları geri al/ }).getAttribute("aria-checked")).toBe("true");
    expect(r.$("[data-rewind-files]")!.textContent).toContain("/Users/deniz/notlar/not.md");
    expect(dialog.textContent).toContain("Geri alınacak 2 dosya");
    const before = r.api.messages.mock.calls.length;
    await act(async () => fireEvent.click(r.$("[data-rewind-confirm]")!));
    await settle();
    expect(calls.find((c) => c.method === "POST" && c.path === "/api/rewind")?.body).toEqual({ message: 1, mode: "both" });
    expect(r.api.messages.mock.calls.length).toBeGreaterThan(before);
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).value).toBe("Notu kısalt");
    expect(document.body.textContent).toContain("2 dosya eski haline döndü.");
  });

  it("restores only the files without touching the chat when asked to", async () => {
    const calls = stub({
      "GET /api/rewind": () => json({ files: ["/Users/deniz/plan.txt"], messages: 1 }),
      "POST /api/rewind": () => json({ text: "", restored: ["/Users/deniz/plan.txt"] }),
    });
    const r = await rig({ messages });
    r.push(snapshot());
    await settle();
    await act(async () => fireEvent.click(within(r.$('li[data-id="1"]')!).getByRole("button", { name: "Buradan geri dön" })));
    await settle();
    act(() => fireEvent.click(within(r.$("[data-rewind-dialog]")!).getByRole("radio", { name: /Yalnızca dosyaları geri al/ })));
    expect(r.$("[data-rewind-confirm]")!.textContent).toContain("Dosyaları geri al");
    const before = r.api.messages.mock.calls.length;
    await act(async () => fireEvent.click(r.$("[data-rewind-confirm]")!));
    await settle();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ message: 1, mode: "files" });
    expect(r.api.messages.mock.calls.length).toBe(before);
  });

  it("can't go back while the agent is answering", async () => {
    stub({});
    const r = await rig({ messages });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 2, job_id: null }, queued: [] } }));
    await settle();
    const button = within(r.$('li[data-id="1"]')!).getByRole("button", { name: /Buradan geri dön/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-label")).toContain("Cevap bitsin, sonra geri dön.");
  });
});

describe("who answers in this world and how it researches", () => {
  const book = {
    engraved: true,
    workspace_supported: true,
    specters: [
      { id: "expert", kind: "expert", name: null, description: null, on: true, ready: true, workspace: false },
      { id: "bond", kind: "bond", name: null, description: null, on: false, ready: false, workspace: false },
      { id: "c-1", kind: "custom", name: "Mentor", description: "İş ve kariyer", on: true, ready: true, workspace: true },
    ],
  };
  const prefs = {
    chat: null,
    specter: null,
    chat_defaults: { max_turns: 24, query_count: 5, retrieval_size: 10, association: true, association_size: 5 },
    chat_limits: { max_turns_min: 1, max_turns_max: 100, query_count_min: 1, query_count_max: 10, retrieval_size_min: 3, retrieval_size_max: 50, association_size_min: 1, association_size_max: 10 },
  };

  async function openAnswering() {
    stub({
      "GET /api/specters": () => json(book),
      "GET /api/permissions": () => json({ rules: [{ id: "r1", kind: "shell", pattern: "git status *", created_at: 1 }, { id: "r2", kind: "app", pattern: "Notes", created_at: 2 }], blocked_apps: ["1Password", "Coinbase"] }),
    });
    const r = await rig({ setup: SETUP });
    r.api.answering.mockResolvedValue(prefs);
    r.api.changeAnswering.mockImplementation(async (p: object) => ({ ...prefs, ...p }));
    r.push(snapshot());
    act(() => r.c.openSettings("specter"));
    await waitFor(() => expect(document.querySelector("[data-specters]")).not.toBeNull());
    const dialog = document.querySelector("[data-answering]")!.closest('[role="dialog"]') as HTMLElement;
    return { r, dialog };
  }

  it("picks an engraved Specter, keeps the ones without a card closed, and saves it for this world", async () => {
    const { r, dialog } = await openAnswering();
    expect(within(dialog).getByRole("radio", { name: /Varsayılan/ }).getAttribute("aria-checked")).toBe("true");
    const bond = within(dialog).getByRole("radio", { name: /Bond/ }) as HTMLButtonElement;
    expect(bond.disabled).toBe(true);
    expect(bond.textContent).toContain("Kartı henüz yazılmadı");
    expect(dialog.querySelectorAll("[data-specters] [data-specter-art]")).toHaveLength(4);
    await waitFor(() => expect(dialog.querySelectorAll('[data-specters] [data-specter-art] svg[role="img"]')).toHaveLength(3));
    expect(within(dialog).getByRole("radio", { name: /Mentor/ }).textContent).toContain("İş ve kariyer");
    act(() => fireEvent.click(within(dialog).getByRole("radio", { name: /Expert/ })));
    expect(r.$("[data-specter-while]")!.textContent).toContain("Expert seçiliyken");
    expect(r.$("[data-specter-while]")!.textContent).toContain("Çalışma alanı kapalı");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" })));
    await settle();
    expect(r.api.changeAnswering).toHaveBeenCalledWith({ specter: "expert" });
    expect(r.api.changePreferences).not.toHaveBeenCalled();
  });

  it("sets BlackShard's research settings for this world only, within BlackShard's limits", async () => {
    const { r, dialog } = await openAnswering();
    const own = within(dialog).getByRole("switch", { name: "BlackShard'daki ayarları kullan" });
    expect(own.getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).queryByText("Sorgu sınırı")).toBeNull();
    act(() => fireEvent.click(own));
    expect(within(dialog).getByText("Sorgu sınırı")).toBeTruthy();
    expect(within(dialog).getByText("Tur sınırı")).toBeTruthy();
    act(() => fireEvent.click(within(dialog).getByRole("switch", { name: "Serbest çağrışım" })));
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" })));
    await settle();
    expect(r.api.changeAnswering).toHaveBeenCalledWith({ chat: { max_turns: 24, query_count: 5, retrieval_size: 10, association: false, association_size: 5 } });
    expect(r.api.changePreferences).not.toHaveBeenCalled();
  });

  it("shows the lasting permissions read-only and says where they are changed", async () => {
    const { dialog } = await openAnswering();
    await waitFor(() => expect(document.querySelector("[data-rules=commands]")).not.toBeNull());
    expect(document.querySelector("[data-rules=commands]")!.textContent).toContain("git status *");
    expect(document.querySelector("[data-rules=commands]")!.textContent).toContain("Komut");
    expect(document.querySelector("[data-rules=apps]")!.textContent).toContain("Notes");
    expect(document.querySelector("[data-rules=blocked]")!.textContent).toContain("1Password");
    expect(document.querySelector("[data-rules=commands] [data-empty]")).toBeNull();
    expect(document.querySelector("[data-permissions-note]")!.textContent).toContain("Sohbet ayarları → Araçlar");
    expect(within(document.querySelector("[data-permissions]") as HTMLElement).queryAllByRole("button", { name: /Ekle|Kaldır|Engelle/ })).toHaveLength(0);
    expect(dialog.textContent).not.toContain("r1");
  });
});

describe("editing what the agent wrote", () => {
  const doc: Artifact = { id: "a1", title: "Deniz feneri notu", kind: "document", content: "# Fener", language: null, version: 1, op: "create", at: NOW };
  const sheet: Artifact = { id: "s1", title: "Bütçe", kind: "sheet", content: "Kalem,Tutar\nKira,100", language: null, version: 1, op: "create", at: NOW };

  function view(artifact: Artifact, source: ArtifactSource, editable = true, onDeleted?: () => void) {
    return render(
      <LangContext.Provider value="tr">
        <ArtifactSourceProvider value={source}>
          <ArtifactViewer artifact={artifact} open editable={editable} onDeleted={onDeleted} onClose={() => {}} />
        </ArtifactSourceProvider>
      </LangContext.Provider>,
    );
  }

  it("saves an edited text as a new version and deletes it after asking", async () => {
    const save = vi.fn(async (_id: string, content: string) => ({ version: 2, content }));
    const remove = vi.fn(async () => undefined);
    const deleted = vi.fn();
    view(doc, { latest: async () => "# Fener\n\nen güncel", exportUrl: () => "/x", save, remove }, true, deleted);
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Düzenle" })));
    const box = screen.getByRole("textbox", { name: "Deniz feneri notu" });
    expect((box as HTMLTextAreaElement).value).toBe("# Fener\n\nen güncel");
    fireEvent.change(box, { target: { value: "# Fener\n\nyeni" } });
    expect(document.querySelector("[data-artifact-meta]")!.textContent).toBe("Kaydedilmemiş değişiklikler var");
    await act(async () => fireEvent.keyDown(box, { key: "s", metaKey: true }));
    await settle();
    expect(save).toHaveBeenCalledWith("a1", "# Fener\n\nyeni");
    expect(document.querySelector("[data-artifact-editing]")).toBeNull();
    expect(document.querySelector("[data-artifact-meta]")!.textContent).toContain("Sen düzenledin");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sil" })));
    expect(document.querySelector("[data-artifact-delete-dialog]")!.textContent).toContain("“Deniz feneri notu” bütün sürümleriyle kalıcı olarak silinir.");
    await act(async () => fireEvent.click(document.querySelector("[data-artifact-delete-confirm]")!));
    await settle();
    expect(remove).toHaveBeenCalledWith("a1");
    expect(deleted).toHaveBeenCalled();
    expect(document.querySelector("[data-artifact-gone]")!.textContent).toBe("Bu yapıt artık yok.");
  });

  it("fills a table's cell in place", async () => {
    const setCell = vi.fn(async () => ({ version: 2, content: "Kalem,Tutar\nKira,250" }));
    view(sheet, { latest: async () => "Kalem,Tutar\nKira,100", exportUrl: () => "/x", setCell, save: vi.fn() });
    await settle();
    const cell = () => screen.getAllByRole("row")[2].querySelectorAll('[role="gridcell"]')[1];
    await act(async () => fireEvent.doubleClick(cell()));
    const input = screen.getByRole("textbox", { name: "B2 hücresi" });
    fireEvent.change(input, { target: { value: "250" } });
    await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
    await settle();
    expect(setCell).toHaveBeenCalledWith("s1", 1, 1, "250");
    await waitFor(() => expect(cell().textContent).toBe("250"));
  });

  it("stays read-only for writing that isn't this world's", async () => {
    view(doc, { latest: async () => "# Fener", exportUrl: () => "/x", save: vi.fn(), remove: vi.fn() }, false);
    await settle();
    expect(screen.queryByRole("button", { name: "Düzenle" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sil" })).toBeNull();
  });
});

describe("an approval is answered from the world with BlackShard's choices", () => {
  const waiting = { type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"npm test -- --run","cwd":"/Users/deniz/proje"}', conversation_id: 1, robot: null, approval_id: "ap1", suggestion: "npm test *" };

  it("offers Always with its rule, Deny, the chat and once, and sends the choice to the world server", async () => {
    let release: (r: Response) => void = () => {};
    const calls = stub({ "POST /api/approvals/decide": () => new Promise<Response>((ok) => (release = ok)) });
    const r = await rig();
    r.push(snapshot());
    await act(() => r.c.select(1));
    r.push(waiting);
    const box = r.$("[data-approval]")!;
    expect([...box.querySelectorAll("[data-approval-choice]")].map((b) => b.getAttribute("data-approval-choice"))).toEqual(["always", "deny", "session", "once"]);
    expect(box.querySelector('[data-approval-choice="always"]')!.textContent).toBe("“npm test” komutlarına her zaman izin ver");
    expect(box.querySelector('[data-approval-choice="always"]')!.getAttribute("title")).toBe("npm test ile başlayan komutlar bundan sonra sormadan çalışır. Kuralı BlackShard'da Araçlar ayarlarından kaldırabilirsin.");
    expect(box.textContent).not.toContain("*");
    expect(within(box as HTMLElement).getByRole("alertdialog", { name: "Engram bir komut çalıştırmak istiyor" }).querySelector("[data-approval-cwd]")!.textContent).toBe("Klasör: /Users/deniz/proje");
    act(() => fireEvent.click(within(box as HTMLElement).getByRole("button", { name: "İzin ver" })));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/approvals/decide")).toBe(true));
    expect(calls.find((c) => c.path === "/api/approvals/decide")!.body).toEqual({ id: "ap1", choice: "once" });
    expect([...box.querySelectorAll<HTMLButtonElement>("[data-approval-choice]")].every((b) => b.disabled)).toBe(true);
    await act(async () => release(json({ decided: true })));
    r.push({ ...waiting, state: "allowed" });
    expect(r.$("[data-approval]")).toBeNull();
    expect(await seriousViolations(document.body)).toEqual([]);
  });

  it("stays open with the reason and its buttons back when the answer fails", async () => {
    stub({ "POST /api/approvals/decide": () => json({ error: { code: "not_this_worlds", tr: "Bu onay artık bekleyen bir onay değil.", en: "This approval is no longer waiting." } }, 404) });
    const r = await rig({ deps: { lang: "en" } });
    r.push(snapshot());
    await act(() => r.c.select(1));
    r.push(waiting);
    const box = r.$("[data-approval]")! as HTMLElement;
    act(() => fireEvent.click(within(box).getByRole("button", { name: "Deny" })));
    expect((await within(box).findByRole("alert")).textContent).toContain("This approval is no longer waiting.");
    expect([...box.querySelectorAll<HTMLButtonElement>("[data-approval-choice]")].every((b) => !b.disabled)).toBe(true);
    expect(within(box).getByRole("button", { name: "Always allow in this chat" })).not.toBeNull();
  });

  it("with a BlackShard too old to take the answer, a button says so in Turkish and English and never hangs", async () => {
    for (const [lang, said] of [
      ["tr", "Bu BlackShard sürümü onaya buradan cevap almayı bilmiyor. BlackShard'ı güncelle ya da onayı BlackShard'da ver."],
      ["en", "This version of BlackShard can't take an answer to an approval from here. Update BlackShard, or answer it in BlackShard."],
    ] as const) {
      const calls = stub({ "POST /api/approvals/decide": () => json({ error: { code: "approvals_unsupported", tr: "Bu BlackShard sürümü onaya buradan cevap almayı bilmiyor. BlackShard'ı güncelle ya da onayı BlackShard'da ver.", en: "This version of BlackShard can't take an answer to an approval from here. Update BlackShard, or answer it in BlackShard." } }, 409) });
      const r = await rig({ deps: { lang } });
      r.push(snapshot());
      await act(() => r.c.select(1));
      r.push({ ...waiting, approval_id: null, suggestion: null });
      const box = r.$("[data-approval]")! as HTMLElement;
      expect([...box.querySelectorAll("[data-approval-choice]")].map((b) => b.getAttribute("data-approval-choice")), lang).toEqual(["deny", "session", "once"]);
      act(() => fireEvent.click(box.querySelector<HTMLButtonElement>('[data-approval-choice="once"]')!));
      expect((await within(box).findByRole("alert")).textContent, lang).toContain(said);
      expect(calls.find((c) => c.path === "/api/approvals/decide")!.body, lang).toEqual({ id: null, choice: "once" });
      expect([...box.querySelectorAll<HTMLButtonElement>("[data-approval-choice]")].every((b) => !b.disabled), lang).toBe(true);
      act(() => r.mounted.controller.dispose());
      act(() => r.mounted.root.unmount());
      document.body.replaceChildren();
      vi.unstubAllGlobals();
    }
  });
});
