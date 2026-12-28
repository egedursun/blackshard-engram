import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { askedOf } from "../../src/panel/approvals";
import { previewLine } from "../../src/panel/conversation-list";
import { kindKey } from "../../src/panel/composer";
import { usageLine } from "../../src/panel/message-row";
import { t } from "../../src/panel/strings";
import { artifactsOf, exportFormats, insertAfter, replaceOnce, sourceFormat } from "../../src/ui/chat/artifact";
import { seriousViolations } from "./axe";
import { ApiError, C1, C2, msg, rig, settle, snapshot, text, named } from "./rig";

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "web_search", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j1", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });
const tr = (k: Parameters<typeof t>[1], v?: Record<string, string | number>) => t("tr", k, v);
const file = (name: string, type: string) => new File([new Uint8Array(8)], name, { type });

describe("the chat follows new messages", () => {
  it("jumps to the bottom when the person sends, even after scrolling up", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, seq: 1, text: "Eski" }), msg({ message_id: 2, seq: 2, text: "Daha eski" })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    const box = r.$("[data-messages]")!;
    Object.defineProperty(box, "scrollHeight", { value: 5000, configurable: true });
    Object.defineProperty(box, "clientHeight", { value: 600, configurable: true });
    box.scrollTop = 1200;
    act(() => {
      fireEvent.scroll(box);
    });
    expect(r.$("[data-jump]")).not.toBeNull();
    expect(box.className).toContain("mb-12");
    r.push({ type: "message", ...msg({ message_id: 3, seq: 3, role: "person", text: "Yeni soru" }) });
    await settle();
    expect(box.scrollTop).toBe(5000);
  });
});

describe("the unread count stays true", () => {
  it("takes the count from the server after changes instead of adding up events", async () => {
    const r = await rig();
    r.push(snapshot());
    await settle();
    const far = { conversation_id: 40, title: "Eski", self_started: false, created_at: 1, updated_at: Date.now(), preview: null, unread: true };
    r.api.conversations.mockResolvedValue({ conversations: [], total: 30, next_offset: 1, unread: 1 });
    r.push({ type: "conversation", ...far });
    r.push({ type: "conversation", ...far, updated_at: Date.now() + 1 });
    r.push({ type: "message", ...msg({ message_id: 90, conversation_id: 40, seq: 3, text: "yeni" }) });
    await act(async () => {
      await new Promise((ok) => setTimeout(ok, 400));
    });
    expect(r.c.state.unread).toBe(1);
    expect(r.api.conversations).toHaveBeenLastCalledWith({ offset: 0, limit: 1 });
  });
});

describe("drafts keep their files in their own conversation", () => {
  it("leaves a file attached in one conversation out of another and brings it back", async () => {
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    await act(() => r.c.select(null));
    await act(() => r.c.attach([file("not.txt", "text/plain")]));
    await settle();
    expect(r.$$("[data-chip]")).toHaveLength(1);
    await act(() => r.c.select(1));
    await settle();
    expect(r.$$("[data-chip]")).toHaveLength(0);
    await act(() => r.c.select(null));
    await settle();
    expect(r.$$("[data-chip-name]").map((e) => e.textContent)).toEqual(["not.txt"]);
  });

  it("finishes an upload into the conversation it started in, even after switching away", async () => {
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    await act(() => r.c.select(1));
    let finish!: () => void;
    r.api.upload.mockImplementationOnce((f: File) => new Promise((ok) => (finish = () => ok({ attachment_id: 9, name: f.name, mime: f.type, size: f.size }))));
    const going = r.c.attach([file("plan.pdf", "application/pdf")]);
    await settle();
    await act(() => r.c.select(2));
    await act(async () => {
      finish();
      await going;
    });
    expect(r.$$("[data-chip]")).toHaveLength(0);
    await act(() => r.c.select(1));
    await settle();
    expect(r.c.ui.pending.map((p) => [p.name, p.view?.attachment_id])).toEqual([["plan.pdf", 9]]);
  });

  it("keeps a failed upload as a red chip with its own reason that can be removed", async () => {
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    r.api.upload.mockRejectedValueOnce(new ApiError(413, text("files_too_large", "Bu dosya çok büyük.")));
    await act(() => r.c.attach([file("büyük.mov", "video/quicktime"), file("ses.mp3", "audio/mpeg")]));
    await settle();
    const chips = r.$$("[data-chip]");
    expect(chips[0].hasAttribute("data-chip-failed")).toBe(true);
    expect(chips[0].querySelector("[data-chip-note]")!.textContent).toBe("Bu dosya çok büyük.");
    expect(chips[1].querySelector("[data-chip-note]")!.textContent).toBe("Ses kaydı · 8 B");
    expect(r.c.canSend()).toBe(true);
    act(() => fireEvent.click(chips[0].querySelector("button")!));
    expect(r.$$("[data-chip]")).toHaveLength(1);
  });

  it("names the kind of each file", () => {
    expect(["a.png:image/png", "a.mp4:video/mp4", "a.mp3:audio/mpeg", "a.zip:application/zip", "a.pdf:application/pdf", "a.bin:application/octet-stream"].map((x) => kindKey(x.split(":")[0], x.split(":")[1]))).toEqual(["chipImage", "chipVideo", "chipAudio", "chipPackage", "chipDocument", "chipFile"]);
  });

  it("says why sending is off in the placeholder", async () => {
    const r = await rig();
    r.push(snapshot());
    const box = () => r.$("[data-composer] textarea") as HTMLTextAreaElement;
    expect(box().placeholder).toBe("Bir şey sor ya da anlat…");
    r.setSocket("closed");
    expect(box().placeholder).toBe(tr("placeholderOffline"));
    r.setSocket("open");
    r.push({ type: "world_state", world_id: 1, name: "", open: false, reason: null });
    expect(box().placeholder).toBe(tr("placeholderClosed"));
    expect(r.$("[data-composer-status]")!.textContent).toBe(tr("blockClosed"));
    expect(box().getAttribute("aria-label")).toBe("Bir şey sor ya da anlat…");
  });
});

describe("notifications", () => {
  it("asks for notification permission on the first send only", async () => {
    const asks: number[] = [];
    const r = await rig({ deps: { askPermission: () => asks.push(1) } });
    r.push(snapshot());
    for (const said of ["bir", "iki"]) {
      fireEvent.change(r.$("[data-composer] textarea")!, { target: { value: said } });
      act(() => {
        r.c.send(false);
      });
    }
    expect(asks).toHaveLength(1);
    expect(r.sent.filter((m) => (m as { type: string }).type === "send")).toHaveLength(2);
  });
});

describe("sent media plays in the chat", () => {
  it("shows a video thumbnail that opens a player and an audio player for recordings", async () => {
    const r = await rig({
      messages: [
        msg({ message_id: 3, role: "person", text: "Bak", attachments: [{ attachment_id: 5, name: "klip.mp4", mime: "video/mp4", size: 12, chars: null }, { attachment_id: 6, name: "ses.mp3", mime: "audio/mpeg", size: 3, chars: null }] }),
      ],
    });
    r.push(snapshot());
    expect(r.$('[data-sent] [data-video-card] video')!.getAttribute("src")).toBe("/api/attachments/5#t=0.1");
    expect(r.$('[data-sent] [data-audio-player] audio')!.getAttribute("src")).toBe("/api/attachments/6");
    act(() => fireEvent.click(screen.getByRole("button", { name: "klip.mp4 videosunu oynat" })));
    expect((await screen.findByRole("dialog", { name: "klip.mp4" })).querySelector("[data-video-player]")!.getAttribute("src")).toBe("/api/attachments/5");
    expect(await seriousViolations()).toEqual([]);
  });
});

describe("each answer tells how long it took and what it cost", () => {
  it("shows seconds and tokens with the in and out split", async () => {
    const m = msg({ message_id: 7, text: "Tamam.", usage: { prompt: 1200, completion: 34, total: 1234 }, took_ms: 4200 });
    expect(usageLine(m, "tr", tr)).toEqual({ seconds: "4,2 sn", tokens: "1.234 token", tip: "1.200 girdi · 34 çıktı token" });
    expect(usageLine({ ...m, usage: null }, "en", (k, v) => t("en", k, v))).toEqual({ seconds: "4.2s", tokens: null, tip: null });
    expect(usageLine({ ...m, usage: null, took_ms: null }, "tr", tr)).toBeNull();
    expect(usageLine({ ...m, took_ms: 12_340 }, "tr", tr)!.seconds).toBe("12,3 sn");
    expect(usageLine({ ...m, took_ms: 40 }, "tr", tr)).toEqual({ seconds: null, tokens: "1.234 token", tip: "1.200 girdi · 34 çıktı token" });
    const r = await rig({ messages: [m] });
    r.push(snapshot());
    expect(r.$("[data-usage]")!.textContent).toBe("4,2 sn·1.234 token");
  });
});

describe("the conversation list shows what's new", () => {
  it("writes a preview line, marks unread answers in bold with a dot and counts them", async () => {
    const unread = { ...C2, unread: true, preview: { role: "agent" as const, text: "Yeni bir haber var", status: "done" as const, files: 0 } };
    const mine = { ...C1, preview: { role: "person" as const, text: "", status: "done" as const, files: 2 } };
    document.title = "Engram World";
    const r = await rig({ conversations: [mine, unread] });
    r.push(snapshot());
    const row = r.$('li[data-conversation="2"]')!;
    expect(row.querySelector("[data-preview]")!.textContent).toBe("Yeni bir haber var");
    expect(row.querySelector("[data-unread]")).not.toBeNull();
    expect(row.querySelector("[data-title]")!.className).toContain("font-semibold");
    expect(r.$('li[data-conversation="1"] [data-preview]')!.textContent).toBe("Sen: 2 dosya");
    expect(r.$("[data-unread-count]")!.textContent).toBe("1 okunmamış sohbet");
    expect(document.title).toBe("(1) Engram World");
    await act(() => r.c.select(2));
    await settle();
    expect(r.sent).toContainEqual({ type: "read", conversation_id: 2 });
    expect(r.$('li[data-conversation="2"] [data-unread]')).toBeNull();
    expect(r.$("[data-unread-count]")).toBeNull();
    expect(document.title).toBe("Engram World");
  });

  it("marks a new answer in another conversation unread and updates its preview", async () => {
    const r = await rig();
    r.push(snapshot());
    await act(() => r.c.select(1));
    r.push({ type: "message", ...msg({ message_id: 40, conversation_id: 2, seq: 9, text: "Kendim yazdım", status: "done" }) });
    expect(r.$('li[data-conversation="2"] [data-unread]')).not.toBeNull();
    expect(r.$('li[data-conversation="2"] [data-preview]')!.textContent).toBe("Kendim yazdım");
    r.push({ type: "message", ...msg({ message_id: 41, conversation_id: 1, seq: 9, text: "Burada", status: "done" }) });
    expect(r.sent).toContainEqual({ type: "read", conversation_id: 1 });
    expect(r.$('li[data-conversation="1"] [data-unread]')).toBeNull();
    expect(r.c.state.unread).toBe(1);
  });

  it("tells silence, writing and failure apart in the preview", () => {
    const c = (p: object) => ({ ...C1, preview: { role: "agent", text: "", status: "done", files: 0, ...p } }) as typeof C1;
    expect([previewLine(c({ status: "silent" }), tr), previewLine(c({ status: "streaming" }), tr), previewLine(c({ status: "error" }), tr), previewLine({ ...C1, preview: null }, tr)]).toEqual(["Sessiz kaldı", "Yazıyor…", "Cevap verilemedi", "Henüz mesaj yok"]);
  });

  it("puts a waiting hand on the conversation whose answer waits for approval", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"ls"}', conversation_id: 2, robot: null });
    expect(r.$('li[data-conversation="2"] [data-waiting]')!.getAttribute("aria-label")).toBe("1 işlem iznini bekliyor");
    expect(r.$('li[data-conversation="1"] [data-waiting]')).toBeNull();
  });
});

describe("approvals say exactly what waits", () => {
  it("names the engram from its profile, and reads naturally in English before the name is known", async () => {
    const r = await rig();
    r.push(snapshot({ ...named("Deniz"), world: { world_id: 1, name: "", open: true, reason: null } }));
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"ls"}', conversation_id: null, robot: null });
    expect(r.$("[data-approval-title]")!.textContent).toBe("Deniz bir komut çalıştırmak istiyor");
    r.push(snapshot({ approvals: [{ actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"ls"}', conversation_id: null, robot: null }] }));
    act(() => r.c.setLang("en"));
    expect(r.$("[data-approval-title]")!.textContent).toBe("Your engram wants to run a command");
  });

  it("shows the command, its folder, the robot that asked and how many wait", async () => {
    const r = await rig();
    r.push(snapshot(named("Deniz")));
    await act(() => r.c.select(1));
    r.push({ type: "approval", actor: "robot:1", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"ls -la /tmp","cwd":"/Users/a/iş"}', conversation_id: 1, robot: "Araştırmacı" });
    r.push({ type: "approval", actor: "agent", job_id: "k", call_id: "d", tool: "file_create", state: "waiting", item: null, input: '{"path":"/tmp/x.md"}', conversation_id: 2, robot: null });
    const bar = r.$("[data-approval]")!;
    expect(bar.querySelector("[data-approval-title]")!.textContent).toBe("Deniz bir komut çalıştırmak istiyor");
    expect(bar.querySelector("[data-approval-detail]")!.textContent).toBe("ls -la /tmp");
    expect(bar.querySelector("[data-approval-cwd]")!.textContent).toBe("Klasör: /Users/a/iş");
    expect(bar.querySelector("[data-approval-robot]")!.textContent).toBe("“Araştırmacı” robotu adına");
    expect(bar.querySelector("[data-approval-count]")!.textContent).toBe("2 işlem iznini bekliyor");
    expect(bar.querySelector("[data-approval-elsewhere]")!.textContent).toContain("“Kendiliğinden” sohbetinde bekliyor");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Sohbete git" })));
    await settle();
    expect(r.c.state.selected).toBe(2);
    expect(r.$("[data-approval-detail]")!.textContent).toBe("/tmp/x.md");
    expect(await seriousViolations()).toEqual([]);
  });

  it("answers the approval in this conversation with BlackShard's buttons and offers only the way to one waiting elsewhere", async () => {
    const r = await rig();
    r.push(snapshot());
    await act(() => r.c.select(1));
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"ls"}', conversation_id: 1, robot: null });
    r.push({ type: "approval", actor: "agent", job_id: "k", call_id: "d", tool: "web_fetch", state: "waiting", item: null, input: '{"url":"https://x.dev"}', conversation_id: 2, robot: null });
    const labels = r.$$("[data-approval] button").map((b) => b.textContent?.trim());
    expect(labels).toEqual(["Reddet", "Bu sohbette hep izin ver", "İzin ver", "Sohbete git"]);
    const bar = screen.getByRole("alertdialog", { name: "Engram bir komut çalıştırmak istiyor" });
    expect([...bar.querySelectorAll("button")].map((b) => b.textContent?.trim())).toEqual(["Reddet", "Bu sohbette hep izin ver", "İzin ver"]);
    expect(bar.querySelector("[data-approval-elsewhere]")).toBeNull();
    expect(r.$("[data-approval] [data-approval-elsewhere]")!.textContent).toContain("“Kendiliğinden” sohbetinde bekliyor");
  });

  it("reads the path, the address and the screen from the tool's input", () => {
    expect(askedOf({ tool: "file_move", input: '{"path":"a.md","new_path":"b.md"}' })).toEqual({ scope: "move", detail: "a.md → b.md", cwd: null });
    expect(askedOf({ tool: "web_fetch", input: '{"url":"https://x.dev"}' }).detail).toBe("https://x.dev");
    expect(askedOf({ tool: "computer", input: '{"action":"screenshot"}' }).scope).toBe("screen");
    expect(askedOf({ tool: "shell_run", input: null })).toEqual({ scope: "shell", detail: null, cwd: null });
  });
});

describe("artifacts follow their edits", () => {
  const steps = [
    { name: "artifact_create", input: JSON.stringify({ title: "Notlar", kind: "document", content: "ilk sürüm v1\nikinci satır" }), result: JSON.stringify({ artifact: { id: "a1", title: "Notlar", kind: "document", version: 1 } }), status: "done", at: 1 },
    { name: "artifact_str_replace", input: JSON.stringify({ id: "a1", old_str: "v1", new_str: "v2 düzeltildi" }), result: JSON.stringify({ artifact: { id: "a1", title: "Notlar", kind: "document", version: 2 } }), status: "done", at: 2 },
    { name: "artifact_insert", input: JSON.stringify({ id: "a1", insert_line: 1, text: "araya" }), result: JSON.stringify({ artifact: { id: "a1", title: "Notlar", kind: "document", version: 3 } }), status: "done", at: 3 },
  ];

  it("applies replacements and inserts to the written content and keeps the latest version", () => {
    expect(replaceOnce("a b a", "a", "c")).toBe("c b a");
    expect(insertAfter("x\ny", 0, "s")).toBe("s\nx\ny");
    expect(insertAfter("", 0, "s")).toBe("s");
    const [a] = artifactsOf(steps);
    expect(a).toMatchObject({ id: "a1", version: 3, op: "insert", content: "ilk sürüm v2 düzeltildi\naraya\nikinci satır" });
    expect(artifactsOf([steps[1]])).toEqual([expect.objectContaining({ id: "a1", content: null, version: 2, op: "replace" })]);
    expect(exportFormats("sheet", null)).toEqual(["xlsx", "csv"]);
    expect(exportFormats("slides", null)).toEqual(["pptx", "md"]);
    expect(sourceFormat("code", "Python")).toBe("py");
  });

  it("shows one card at its newest version and opens the latest content from BlackShard", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Yazdım.", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 3, offset: 0, next_offset: null, hidden_idle: 0, records: steps.map((s, i) => record({ id: i + 1, job_id: "j9", name: s.name, input: s.input, result: s.result })) });
    r.api.artifact.mockResolvedValue("BlackShard'daki son hâl");
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    const cards = r.$$("[data-artifact]");
    expect(cards).toHaveLength(1);
    expect(cards[0].querySelector("[data-artifact-meta]")!.textContent).toBe("Belge · 3 satır · Sürüm 3");
    act(() => fireEvent.click(cards[0]));
    await settle();
    expect(r.api.artifact).toHaveBeenCalledWith("a1", "md");
    const viewer = r.$("[data-artifact-viewer]")!;
    expect(viewer.getAttribute("data-artifact-state")).toBe("fresh");
    expect(viewer.textContent).toContain("BlackShard'daki son hâl");
    expect(viewer.querySelector("[data-artifact-meta]")!.textContent).toBe("Belge · 1 satır");
    const clicked: string[] = [];
    const spy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href") ?? "");
    });
    act(() => fireEvent.click(within(viewer).getByRole("button", { name: "İndir" })));
    spy.mockRestore();
    expect(clicked).toEqual(["/api/artifacts/a1?format=md&download=1"]);
    expect(within(viewer).getByRole("button", { name: "Kopyala" })).toBeTruthy();
  });

  it("falls back to the content in the chat when BlackShard can't be reached and offers XLSX for sheets", async () => {
    const sheet = { name: "artifact_create", input: JSON.stringify({ title: "Bütçe", kind: "sheet", content: "Kalem,Tutar\nCam,4200" }), result: JSON.stringify({ artifact: { id: "s1", title: "Bütçe", kind: "sheet", version: 1 } }), status: "done" };
    const r = await rig({ messages: [msg({ message_id: 2, text: "Tablo.", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ id: 1, job_id: "j9", ...sheet })] });
    r.api.artifact.mockRejectedValue(new ApiError(502, null));
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    act(() => fireEvent.click(r.$("[data-artifact]")!));
    await settle();
    const viewer = r.$("[data-artifact-viewer]")!;
    expect(viewer.getAttribute("data-artifact-state")).toBe("stale");
    await waitFor(() => expect([...viewer.querySelectorAll('[role="gridcell"]')].map((c) => c.textContent)).toContain("Cam"));
    act(() => fireEvent.click(within(viewer).getByRole("button", { name: "İndir" })));
    expect(within(viewer).getByRole("menuitem", { name: /Excel/ })).toBeTruthy();
  });
});
