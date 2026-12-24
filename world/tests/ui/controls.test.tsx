import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ControllerContext, usePanel } from "../../src/panel/hooks";
import { RobotControls } from "../../src/panel/background";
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

const HELPER = { run_id: "run-1", index: 0, title: "Kaynak araştırması", prompt: "Deniz feneri üzerine üç kaynak bul", status: "running", steps: 2, tool: "web_search", report: null, started_at: NOW - 30_000, finished_at: null };
const JOB = { id: "job-1", command: "npm test\n--watch", cwd: "/Users/deniz/proje", status: "running", exit_code: null, started_at: NOW - 20_000, finished_at: null, bytes: 12 };

function Lang({ children }: { children: ReactNode }) {
  const lang = usePanel((p) => p.ui.lang);
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

describe("background work above the composer", () => {
  it("lists the world's helpers and commands, shows a command's output and stops it after asking", async () => {
    const calls = stub({
      "GET /api/background": () => json({ helpers: [HELPER], jobs: [JOB] }),
      "GET /api/shells/job-1/output": () => json({ job: JOB, output: "3 test geçti\n", offset: 13, more: false }),
      "POST /api/shells/job-1/stop": () => json({ stopped: true }),
    });
    const r = await rig();
    r.push(snapshot());
    await settle();
    const panel = r.$("[data-background]")!;
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain("2 iş arka planda");
    await act(async () => fireEvent.click(within(panel).getByRole("button", { name: "Arka plandaki işleri göster ya da gizle" })));
    expect(r.$("[data-background-helper=running]")!.textContent).toContain("Kaynak araştırması");
    expect(r.$("[data-background-job=running]")!.textContent).toContain("npm test");
    expect(r.$("[data-background-job=running]")!.textContent).not.toContain("--watch");
    expect(panel.textContent).not.toContain("job-1");
    expect(panel.textContent).not.toContain("run-1");
    expect(await seriousViolations(panel)).toEqual([]);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Çıktısını göster: npm test" })));
    await settle();
    const dialog = r.$("[data-job-dialog]")!;
    expect(r.$("[data-job-output]")!.textContent).toContain("3 test geçti");
    expect(dialog.textContent).toContain("/Users/deniz/proje");
    expect(dialog.textContent).toContain("Çalışıyor");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Durdur" })));
    const confirm = r.$("[data-confirm-stop=job]")!;
    expect(confirm.textContent).toContain("Komut durdurulsun mu?");
    expect(confirm.textContent).toContain("“npm test” hemen sonlandırılır.");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/shells/job-1/stop")).toBe(true);
  });

  it("opens a helper's transcript, sends it a note and stops it", async () => {
    const calls = stub({
      "GET /api/background": () => json({ helpers: [HELPER], jobs: [] }),
      "GET /api/helpers/run-1/0": () =>
        json({
          helper: HELPER,
          blocks: [
            { kind: "text", text: "İlk kaynağı buldum.", name: null, status: null, summary: null, from: null },
            { kind: "tool", text: null, name: "web_search", status: "done", summary: "deniz feneri tarihi", from: null },
            { kind: "steer", text: "Yalnızca Türkçe kaynaklar", name: null, status: null, summary: null, from: "person" },
          ],
        }),
      "POST /api/helpers/run-1/0/message": () => json({ state: "running" }),
      "POST /api/helpers/run-1/0/stop": () => json({ stopped: 1 }),
    });
    const r = await rig();
    r.push(snapshot());
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Arka plandaki işleri göster ya da gizle" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Aç: Kaynak araştırması" })));
    await settle();
    const dialog = r.$("[data-helper-dialog]")!;
    expect(dialog.textContent).toContain("İlk kaynağı buldum.");
    expect(dialog.textContent).toContain("deniz feneri tarihi");
    expect(r.$("[data-helper-note]")!.textContent).toContain("Notun");
    expect(r.$("[data-helper-brief]")!.textContent).toContain("Ondan istenen");
    expect(r.$("[data-helper-line]")!.textContent).toContain("2 adım");
    const field = within(dialog).getByRole("textbox", { name: "Yardımcıya not" });
    fireEvent.change(field, { target: { value: "Fotoğraf da ekle" } });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Gönder" })));
    await settle();
    expect(calls.find((c) => c.path === "/api/helpers/run-1/0/message")?.body).toEqual({ text: "Fotoğraf da ekle" });
    expect((field as HTMLInputElement).value).toBe("");
    await act(async () => fireEvent.click(r.$("[data-helper-stop]")!));
    expect(r.$("[data-confirm-stop=helper]")!.textContent).toContain("Yardımcı durdurulsun mu?");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/helpers/run-1/0/stop")).toBe(true);
  });

  it("stays out of the way when nothing works in the background or BlackShard can't be read", async () => {
    stub({ "GET /api/background": () => json({ helpers: [], jobs: [] }) });
    const r = await rig();
    r.push(snapshot());
    await settle();
    expect(r.$("[data-background]")).toBeNull();
  });

  it("lets a robot of a message's crew be messaged and stopped", async () => {
    const calls = stub({ "POST /api/helpers/run-9/2/message": () => json({ state: "resumed" }), "POST /api/helpers/run-9/2/stop": () => json({ stopped: 1 }) });
    const r = await rig();
    render(
      <ControllerContext.Provider value={r.c}>
        <Lang>
          <RobotControls run="run-9" index={2} running title="Arşiv robotu" />
        </Lang>
      </ControllerContext.Provider>,
    );
    const form = r.$("[data-helper-form]")!;
    fireEvent.change(within(form).getByRole("textbox", { name: "Yardımcıya not" }), { target: { value: "Sonra özetle" } });
    await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Gönder" })));
    await settle();
    expect(calls.find((c) => c.path === "/api/helpers/run-9/2/message")?.body).toEqual({ text: "Sonra özetle" });
    await act(async () => fireEvent.click(r.$("[data-robot-stop]")!));
    expect(r.$("[data-confirm-stop=helper]")!.textContent).toContain("“Arşiv robotu”");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.some((c) => c.path === "/api/helpers/run-9/2/stop")).toBe(true);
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
    await settle();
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
    expect(r.$("[data-confirm-stop=task]")!.textContent).toContain("“Raporu bitir” iptal edilir ve ajan artık bunun için çalışmaz.");
    await act(async () => fireEvent.click(r.$("[data-confirm-stop-action]")!));
    await settle();
    expect(calls.filter((c) => c.path === "/api/tasks/t1/status").at(-1)?.body).toEqual({ status: "cancelled" });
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
    sound: true,
    language: null,
    alerts: { waiting: true, triggers: true, proactive: true, robots: true },
    effort: null,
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
    r.api.preferences.mockResolvedValue(prefs);
    r.api.changePreferences.mockImplementation(async (p: object) => ({ ...prefs, ...p }));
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
    expect(within(dialog).getByRole("radio", { name: /Mentor/ }).textContent).toContain("İş ve kariyer");
    act(() => fireEvent.click(within(dialog).getByRole("radio", { name: /Expert/ })));
    expect(r.$("[data-specter-while]")!.textContent).toContain("Expert seçiliyken");
    expect(r.$("[data-specter-while]")!.textContent).toContain("Çalışma alanı kapalı");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" })));
    await settle();
    expect(r.api.changePreferences).toHaveBeenCalledWith({ specter: "expert" });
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
    expect(r.api.changePreferences).toHaveBeenCalledWith({ chat: { max_turns: 24, query_count: 5, retrieval_size: 10, association: false, association_size: 5 } });
  });

  it("shows the lasting permissions read-only and says where they are changed", async () => {
    const { dialog } = await openAnswering();
    await waitFor(() => expect(document.querySelector("[data-rules=commands]")).not.toBeNull());
    expect(document.querySelector("[data-rules=commands]")!.textContent).toContain("git status *");
    expect(document.querySelector("[data-rules=commands]")!.textContent).toContain("Komut");
    expect(document.querySelector("[data-rules=apps]")!.textContent).toContain("Notes");
    expect(document.querySelector("[data-rules=blocked]")!.textContent).toContain("1Password");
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
    expect(document.querySelector("[data-artifact-meta]")!.textContent).toContain("Sürüm 2");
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
    const cell = document.querySelector('[data-cell="B2"]')!;
    await act(async () => fireEvent.doubleClick(cell));
    const input = screen.getByRole("textbox", { name: "B2 hücresi" });
    fireEvent.change(input, { target: { value: "250" } });
    await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
    await settle();
    expect(setCell).toHaveBeenCalledWith("s1", 1, 1, "250");
    expect(document.querySelector('[data-cell="B2"]')!.textContent).toBe("250");
  });

  it("stays read-only for writing that isn't this world's", async () => {
    view(doc, { latest: async () => "# Fener", exportUrl: () => "/x", save: vi.fn(), remove: vi.fn() }, false);
    await settle();
    expect(screen.queryByRole("button", { name: "Düzenle" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sil" })).toBeNull();
  });
});
