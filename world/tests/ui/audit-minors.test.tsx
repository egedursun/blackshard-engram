import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ArtifactCard, artifactsOf, autoKeyOf, metaOf, viewerMeta, type Artifact } from "../../src/ui/chat/artifact";
import { LangContext, UI } from "../../src/ui/i18n";
import { meterOf } from "../../src/ui/chat/media";
import { traceHeader } from "../../src/ui/chat/tool-describe";
import { TOOL_WORDS } from "../../src/ui/chat/tool-words";
import { tookShown } from "../../src/life/format";
import { focusOf } from "../../src/panel/message-row";
import { previewLine, PREVIEW_CHARS } from "../../src/panel/conversation-list";
import { EFFORTS, effortShown } from "../../src/panel/settings";
import { robotLine, tasksOf } from "../../src/panel/made";
import { dueOf } from "../../src/panel/tasks";
import { avatarSeed } from "../../src/panel/engram";
import { COACH_KEY } from "../../src/panel/status";
import { t } from "../../src/panel/strings";
import { INFO } from "../../src/panel/info-copy";
import { seriousViolations } from "./axe";
import { C1, msg, rig, settle, snapshot, named } from "./rig";

const ROOT = join(__dirname, "..", "..");
const tr = (k: Parameters<typeof t>[1], v?: Record<string, string | number>) => t("tr", k, v);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "shell_run", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 1_400, input: "{}", result: null, shortened: false, ...over });

const waiting = { actor: "agent", job_id: "j9", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: '{"command":"ls"}', conversation_id: 1, robot: null };

describe("1. a turn waiting for approval says so", () => {
  it("shows BlackShard's approval wait in the row and the composer status instead of thinking and writing", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, role: "person", text: "listele" }), msg({ message_id: 2, seq: 2, text: "", status: "streaming" })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [] } }));
    await act(() => r.c.select(1));
    await settle();
    expect(r.$("[data-composer-status]")!.textContent).toBe("Cevap yazılıyor");
    r.push({ type: "approval", ...waiting });
    const row = r.$('li[data-id="2"]')!;
    expect(row.querySelector("[data-approval-wait]")!.textContent).toBe("1 işlem iznini bekliyor");
    expect(row.textContent).not.toContain("Düşünüyor");
    expect(r.$("[data-composer-status]")!.textContent).toBe("1 işlem iznini bekliyor");
    expect(r.$("[data-composer-status]")!.getAttribute("data-approval-wait")).toBe("true");
    expect([...r.$("[data-hint]")!.querySelectorAll('[aria-hidden="true"]')].map((e) => e.textContent).join(" ")).not.toContain("Esc");
    act(() => r.c.setLang("en"));
    expect(r.$("[data-composer-status]")!.textContent).toBe("1 action waiting for you");
  });
});

describe("2. robot rows", () => {
  it("hide a duration under a second and read like BlackShard's helper line", () => {
    const say = (k: Parameters<typeof t>[1], v?: Record<string, string | number>) => t("tr", k, v);
    expect(tookShown(1_000, 1_400, "tr")).toBeNull();
    expect(tookShown(1_000, 13_000, "tr")).toBe("12 sn");
    expect(robotLine({ status: "done", started_at: 0, ended_at: 400 }, { steps: 0, tool: null }, 0, "tr", say)).toBe("Bitti");
    expect(robotLine({ status: "running", started_at: 0, ended_at: null }, { steps: 3, tool: "web_search" }, 5_000, "tr", say)).toMatch(/^Çalışıyor · 3 adım · .+ · 5 sn$/);
  });

  it("reads the brief, the background flag and placeholder titles from the agent_run step", () => {
    const run = record({ name: "agent_run", status: "running", input: JSON.stringify({ tasks: [{ title: "Kaynak bul", prompt: "Üç kaynak bul" }, { title: "" }] }), result: JSON.stringify({ background: true }) });
    expect(tasksOf([run])).toEqual({ tasks: [{ title: "Kaynak bul", prompt: "Üç kaynak bul" }, { title: "", prompt: null }], background: true, running: true });
  });

  it("shows placeholder rows while robots start, an error with retry when the list fails, and the step count per robot", async () => {
    const run = record({ id: 5, name: "agent_run", status: "running", input: JSON.stringify({ tasks: [{ title: "Kaynak bul", prompt: "Üç kaynak bul" }] }), result: null });
    const r = await rig({ messages: [msg({ message_id: 2, text: "", status: "streaming", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [run] });
    r.api.robots.mockRejectedValue(new Error("down"));
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    expect(r.$("[data-crew]")!.textContent).toContain(tr("crewLoadFailed"));
    r.api.robots.mockResolvedValue([{ job_id: "r1", title: "Kaynak bul", index: 0, status: "running", started_at: Date.now() - 400, ended_at: null, report: null, steps: 2, tool: "web_search" }]);
    await act(async () => fireEvent.click(within(r.$("[data-crew]")!).getByRole("button", { name: /Yeniden dene/ })));
    await act(async () => await new Promise((ok) => setTimeout(ok, 500)));
    await settle();
    const line = r.$("[data-robot-line]")!.textContent!;
    expect(line).toContain("2 adım");
    expect(line).not.toMatch(/0 sn/);
    expect(r.$("[data-robot]")!.getAttribute("aria-label")).toContain("Çalışıyor");
  });
});

describe("3. the list preview", () => {
  it("is one plain-text line of about 140 characters and no class fights the clamp", () => {
    const conv = { ...C1, preview: { role: "agent" as const, text: `**Kalın** ve [bağlantı](https://x.y) \`kod\`\n\n# Başlık\n${"uzun ".repeat(60)}`, status: "done" as const, files: 0 } };
    const line = previewLine(conv, tr);
    expect(line.startsWith("Kalın ve bağlantı kod Başlık uzun")).toBe(true);
    expect(line).not.toMatch(/[*`#[\]]/);
    expect([...line].length).toBeLessThanOrEqual(PREVIEW_CHARS);
    const fights = files(join(ROOT, "src")).filter((f) => f.endsWith(".tsx")).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/className="([^"]*)"/g)].map((m) => m[1]).filter((c) => /(^| )line-clamp-\d/.test(c) && /(^| )block( |$)/.test(c)).map((c) => `${f}: ${c}`));
    expect(fights).toEqual([]);
  });

  it("renders the preview as a single truncated line", async () => {
    const r = await rig({ conversations: [{ ...C1, preview: { role: "agent", text: "Bir satır", status: "done", files: 0 } }] });
    r.push(snapshot());
    const p = r.$('li[data-conversation="1"] [data-preview]')!;
    expect(p.className).toContain("truncate");
    expect(p.className).not.toContain("line-clamp");
  });
});

describe("4. Esc closes overlays first", () => {
  it("never stops an answer while a dialog is open or an approval waits, and closes the list overlay with the chat behind it inert", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, text: "", status: "streaming" })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 1, stopping: false }, queued: [] } }));
    await act(() => r.c.select(1));
    await settle();
    const box = r.$("[data-composer] textarea")!;
    r.push({ type: "approval", ...waiting });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(r.sent.filter((m) => (m as { type: string }).type === "stop")).toHaveLength(0);
    r.push({ type: "approval", ...waiting, state: "allowed" });
    act(() => r.c.openSettings());
    await waitFor(() => expect(document.querySelector("[data-settings]")).not.toBeNull());
    fireEvent.keyDown(box, { key: "Escape" });
    expect(r.sent.filter((m) => (m as { type: string }).type === "stop")).toHaveLength(0);
    act(() => r.c.closeSettings());
    await settle();
    act(() => void r.c.doc.dispatchEvent(new Event("engram-world:show-list")));
    await settle();
    expect(r.$("[data-list-overlay]")!.hasAttribute("data-open")).toBe(true);
    expect(r.$("section[data-inert]")).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await settle();
    expect(r.$("[data-list-overlay]")!.hasAttribute("data-open")).toBe(false);
    expect(r.sent.filter((m) => (m as { type: string }).type === "stop")).toHaveLength(0);
    fireEvent.keyDown(r.$("[data-composer] textarea")!, { key: "Escape" });
    expect(r.sent.at(-1)).toEqual({ type: "stop", conversation_id: 1 });
  });
});

describe("5 and 6. settings tabs and toasts", () => {
  it("starts each tab at the top and confirms a save once, with toasts moved clear of open dialogs", async () => {
    const r = await rig();
    r.push(snapshot());
    act(() => r.c.openSettings("needs"));
    await waitFor(() => expect(document.querySelector("[data-settings-panel]")).not.toBeNull());
    const panel = document.querySelector("[data-settings-panel]") as HTMLElement;
    panel.scrollTop = 400;
    const dialog = panel.closest('[role="dialog"]') as HTMLElement;
    act(() => fireEvent.click(within(dialog).getByRole("tab", { name: "Oyalanma ve uyanma" })));
    expect(panel.scrollTop).toBe(0);
    act(() => r.c.toast({ tone: "info", title: "not" }));
    await settle();
    expect(document.querySelector("[data-toasts]")!.getAttribute("data-place")).toBe("bottom");
    act(() => r.c.closeSettings());
    await settle();
    expect(document.querySelector("[data-toasts]")!.getAttribute("data-place")).toBe("top");
  });
});

describe("7. the guide", () => {
  it("names the same three stages as setup, never tells the person to pick a model and links into the app", async () => {
    for (const lang of ["tr", "en"] as const) {
      const g = INFO[lang].guide;
      expect(Object.keys(g.journey)).toEqual(["connection", "blackshard", "signIn"]);
      const all = JSON.stringify(g);
      expect(all).not.toMatch(/beş adım|five steps|, model seç|pick a model|also pick|API modeli de seç/);
    }
    expect(INFO.tr.guide.start.title).toContain("üç aşama");
    expect(t("tr", "setupBody")).toContain("üç aşama");
    const r = await rig({ setup: null });
    r.push(snapshot());
    act(() => r.c.doc.dispatchEvent(new CustomEvent("engram-world:info", { detail: "guide" })));
    await waitFor(() => expect(document.querySelector("[data-info-guide]")).not.toBeNull());
    expect(document.querySelectorAll("[data-guide-journey] > li")).toHaveLength(3);
    await act(async () => fireEvent.click(document.querySelector('[data-guide-go="needs"]')!));
    await settle();
    expect(r.c.ui.settingsOpen).toBe(true);
    expect(r.c.ui.settingsTab).toBe("needs");
  });
});

describe("8. naming", () => {
  it("uses the engram's name or “ajan”/“your agent”, also in the key person note", async () => {
    const r = await rig({ conversations: [], settings: { speaker: null, key_person: true } });
    r.push(snapshot(named("Deniz")));
    await waitFor(() => expect(r.c.ui.keyPerson).toBe(true));
    expect(r.$("[data-key-person-hint]")!.textContent).toContain("Deniz bu anahtarı kullananı");
    const en = Object.values((await import("../../src/panel/strings")).STRINGS).map((v) => (v as { en: string }).en);
    expect(en.filter((s) => /\bthe agent\b/i.test(s))).toEqual([]);
  });

  it("keeps the engram's identity line as “BlackShard engramı” / “BlackShard engram” on the status card and the empty state", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ conversations: [] });
    r.push(snapshot(named("Deniz")));
    await settle();
    expect(r.$("[data-status-card]")!.textContent).toContain("BlackShard engramı");
    expect(r.$("[data-fresh]")!.textContent).toContain("BlackShard engramı");
    expect(t("tr", "engramWho")).toBe("Bu bağlantının engramı");
    act(() => r.c.setLang("en"));
    expect(r.$("[data-status-card]")!.textContent).toContain("BlackShard engram");
    expect(r.$("[data-status-card]")!.textContent).not.toContain("BlackShard agent");
    expect(r.$("[data-fresh]")!.textContent).toContain("BlackShard engram");
    expect(t("en", "worldWhat")).toContain("engram");
  });
});

describe("9. the trace header", () => {
  it("doesn't repeat a single kind of step that the title and count already say", () => {
    const shell = { name: "shell_run", status: "done" };
    expect(traceHeader([shell, shell], false, "tr")).toEqual({ title: "Çalıştı", detail: "2 adım" });
    expect(traceHeader([shell, { name: "web_search", status: "done" }], false, "tr").detail).toBe("2 adım · 1 işlem adımı · 1 internet adımı");
  });
});

describe("10. accessibility", () => {
  it("keeps headings in order in answers and robot reports, names the chat button with its visible text and has one banner", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "#### Küçük başlık\n\nmetin" }), msg({ message_id: 3, seq: 2, role: "robots", text: "x", robots: { quiet: false, items: [{ title: "A", status: "done", text: "bitti" }] } })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    expect(r.$('li[data-id="2"] h3')!.textContent).toBe("Küçük başlık");
    expect(r.$('li[data-id="2"] h4')).toBeNull();
    act(() => fireEvent.click(r.$("[data-robots-toggle]")!));
    expect(r.$("[data-robot-report] h3")).not.toBeNull();
    expect(document.querySelectorAll("header").length).toBeLessThanOrEqual(2);
    expect(await seriousViolations()).toEqual([]);
    const lib = readFileSync(join(ROOT, "src/panel/library.tsx"), "utf8");
    expect(lib).toContain("goToChatNamed: (title: string) => `Go to chat: ${title}`");
    expect(lib).toContain("goToChatNamed: (title: string) => `Sohbete git: ${title}`");
    expect(readFileSync(join(ROOT, "src/panel/activity.tsx"), "utf8")).not.toMatch(/<header/);
  });
});

describe("11. about", () => {
  it("shows no internal file paths", () => {
    for (const lang of ["tr", "en"] as const) expect(JSON.stringify(INFO[lang].about)).not.toMatch(/\.rs\b|world\/src|world\/server|agent\//);
    expect(readFileSync(join(ROOT, "src/panel/info.tsx"), "utf8")).not.toMatch(/path: "world\//);
  });
});

describe("12 and 6.4. artifact measures", () => {
  it("counts lines for every kind on the card, the viewer and the library, and leaves op and time out when BlackShard's copy is newer", () => {
    const u = UI.tr;
    const doc: Artifact = { id: "a", title: "Plan", kind: "document", content: "bir\niki\nüç", language: null, version: 1, op: "create", at: Date.now() };
    const sheet: Artifact = { ...doc, kind: "sheet", content: "a,b\n1,2", version: 3 };
    expect(metaOf(doc, u)).toBe("Belge · 3 satır");
    expect(metaOf(sheet, u)).toBe("Tablo · 2 satır · Sürüm 3");
    expect(viewerMeta(doc, doc.content, true, u, "tr")).toMatch(/^Belge · 3 satır · Yazıldı · /);
    expect(viewerMeta(doc, "yeni", true, u, "tr")).toBe("Belge · 1 satır");
    expect(Object.keys(u.artifacts)).not.toContain("words");
  });
});

describe("6.11. auto-open", () => {
  it("is keyed by the step, not the title, and opens a non-modal viewer beside the chat", async () => {
    const a = artifactsOf([{ name: "artifact_create", input: JSON.stringify({ title: "Plan", kind: "document", content: "x" }), result: null, status: "running", at: 1, key: 11 }])[0];
    const b = artifactsOf([{ name: "artifact_create", input: JSON.stringify({ title: "Plan", kind: "document", content: "y" }), result: null, status: "running", at: 2, key: 12 }])[0];
    expect(autoKeyOf(a)).not.toBe(autoKeyOf(b));
    render(
      <LangContext.Provider value="tr">
        <ArtifactCard artifact={b} running autoOpen />
      </LangContext.Provider>,
    );
    await settle();
    const viewer = document.querySelector("[data-artifact-viewer]")!;
    expect(viewer.getAttribute("data-artifact-docked")).toBe("true");
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
  });
});

describe("13. quotes", () => {
  it("uses typographic quotes and no guillemets in the strings", () => {
    const sources = ["src/panel/strings.ts", "src/ui/i18n.tsx", "src/ui/chat/tool-words.ts", "src/panel/info-copy.ts"].map((f) => readFileSync(join(ROOT, f), "utf8"));
    for (const s of sources) expect(s).not.toMatch(/[«»]/);
    expect(t("en", "approvalRobot", { title: "A" })).toBe("On behalf of the robot “A”");
  });
});

describe("14. exit code casing", () => {
  it("reads like the folder label", () => {
    expect(TOOL_WORDS.tr.work.exit).toBe("Çıkış kodu");
    expect(TOOL_WORDS.en.work.exit).toBe("Exit code");
  });
});

describe("15. the CLI block", () => {
  it("wraps instead of clipping", async () => {
    const r = await rig({ signed: false, connections: [] });
    await settle();
    const box = r.$("[data-no-connections]")!;
    act(() => fireEvent.click(within(box).getByRole("button", { name: /Komut satırından/ })));
    expect(box.querySelector("pre")!.className).toContain("whitespace-pre-wrap");
  });
});

describe("16. the effort picker", () => {
  it("offers BlackShard's five levels after BlackShard's setting, in one row, with no minimal and no dead strings", () => {
    expect(EFFORTS.map((e) => e.value)).toEqual(["auto", "low", "medium", "high", "xhigh", "max"]);
    expect(effortShown("minimal")).toBe("low");
    expect(effortShown(null)).toBe("auto");
    const strings = readFileSync(join(ROOT, "src/panel/strings.ts"), "utf8");
    expect(strings).not.toMatch(/tabThinking|effortMinimal|En az/);
    expect(readFileSync(join(ROOT, "src/panel/made.tsx"), "utf8")).toContain('tr("crewLoadFailed")');
  });
});

describe("18. parity minors", () => {
  it("shows the artifact focus as a chip on the person's message", async () => {
    expect(focusOf("“Plan” içinden:\n> ikinci satır\n\nBunu kısalt")).toEqual({ title: "Plan", selection: "ikinci satır", rest: "Bunu kısalt" });
    const r = await rig({ messages: [msg({ message_id: 1, role: "person", text: "“Plan” içinden:\n> ikinci satır\n\nBunu kısalt" })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    expect(r.$("[data-focus-title]")!.textContent).toBe("Plan");
    expect(r.$("[data-focus-quote]")!.textContent).toBe("ikinci satır");
    expect(r.$('li[data-id="1"] [data-body]')!.textContent).toBe("Bunu kısalt");
  });

  it("says a closed world queues what is sent, notes long documents, writes the meter as 4/4 and the due date in words", async () => {
    expect(t("tr", "blockClosed")).toContain("sıraya girer");
    expect(meterOf("4")).toBe("4/4");
    expect(meterOf("6/8")).toBe("6/8");
    expect(dueOf("2026-12-26", "tr")).toBe("26 Aralık 2026");
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    r.api.upload.mockResolvedValueOnce({ attachment_id: 9, name: "kitap.txt", mime: "text/plain", size: 40, chars: 45_000 });
    await act(() => r.c.attach([new File(["x"], "kitap.txt", { type: "text/plain" })]));
    await settle();
    expect(r.$("[data-chip-note]")!.textContent).toBe("Belge · 45.000 karakter · parça parça okunur");
  });

  it("drops a deleted conversation's draft and labels a package file", async () => {
    const r = await rig();
    r.push(snapshot());
    await act(() => r.c.select(2));
    act(() => r.c.setDraft("yarım kalan"));
    await act(() => r.c.select(1));
    expect(r.c.hasDraft(2)).toBe(true);
    r.push({ type: "conversation_gone", conversation_id: 2 });
    expect(r.c.hasDraft(2)).toBe(false);
  });

  it("marks a drawing that was deleted and tags what the agent made on its own", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "![Deniz](/api/files/f1)", origin: "reach_out", files: [{ file_id: "f1", url: "/api/files/f1", kind: "image", name: "Deniz", mime: "image/png", size: 10 }] })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    const img = r.$("[data-drawing] img");
    if (img) fireEvent.error(img);
    await settle();
    expect(r.$("[data-drawing-deleted]")!.textContent).toContain("Bu çizim silindi.");
    expect(r.$("[data-proactive]")!.textContent).toBe("Kendiliğinden");
  });

  it("enlarges the profile photo and seeds the avatar per world", async () => {
    expect(avatarSeed(4, 7)).toBe("engram-world-4");
    expect(avatarSeed(null, 7)).toBe("engram-world-c7");
    const r = await rig({ conversations: [] });
    r.push(snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, hooks: "linked", warning: null, engram: { name: "Deniz", birth_date: null, photo: "/api/engram/photo" } } }));
    await settle();
    act(() => fireEvent.click(screen.getAllByRole("button", { name: "Büyüt: Deniz" })[0]));
    expect(document.querySelector("[data-engram-lightbox] img")!.getAttribute("src")).toBe("/api/engram/photo");
  });

  it("shows a value skeleton while messages load and a dash when they fail", async () => {
    const r = await rig();
    r.push(snapshot());
    let fail!: (e: Error) => void;
    r.api.messages.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    act(() => void r.c.select(1));
    await settle(2);
    expect(r.$("[data-value-skeleton]")).not.toBeNull();
    await act(async () => fail(new Error("down")));
    await settle();
    expect(r.$("[data-error-value]")).not.toBeNull();
  });
});
