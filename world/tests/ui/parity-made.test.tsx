import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { stageKey } from "../../src/panel/made";
import { madeOf } from "../../src/panel/work";
import { metaFor } from "../../src/ui/chat/media";
import { seriousViolations } from "./axe";
import { msg, rig, SETUP, settle, snapshot, named } from "./rig";

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "agent_run", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });

async function withSteps(records: Record<string, unknown>[], over: Record<string, unknown> = {}) {
  const r = await rig({ messages: [msg({ message_id: 2, text: "Tamam.", job_id: "j9", ...over })] });
  r.api.activity.mockResolvedValue({ total: records.length, offset: 0, next_offset: null, hidden_idle: 0, records });
  r.push(snapshot(named("Deniz")));
  await act(() => r.c.select(1));
  await settle();
  return r;
}

const REPORT_TEXT = "(Yardımcıların işini bitirdi; bu mesaj kişinin sözleri değil, onların raporlarını taşıyor. Bunları kullanarak devam et: çıkan sonucu kişiye kendi sözlerinle anlat.)\n\n### Kaynak bul (done)\nüç kaynak buldum.\n\n### Dağ (error)\nBulamadım.\n\nBu robotları kendiliğinden uyandığında başlattın. Ona yazmak istersen cevabın olduğu gibi ona gider; istemezsen stay_silent çağır.";
const REPORT_VIEW = { quiet: false, items: [{ title: "Kaynak bul", status: "done", text: "üç kaynak buldum." }, { title: "Dağ", status: "error", text: "Bulamadım." }] };
const NOTE_TEXT = "(Yardımcılarından biri çalışırken sana bir mesaj gönderdi; bu kişiden değil. Hesaba kat ve devam et. Raporu yine işini bitirince gelecek.)\n\n### Kaynak bul\nAz kaldı.";

describe("where an answer came from", () => {
  it("marks answers it wrote on its own and those a trigger brought", async () => {
    const r = await rig({
      messages: [
        msg({ message_id: 1, seq: 1, text: "Aklıma geldin.", origin: "reach_out" }),
        msg({ message_id: 2, seq: 2, text: "Sabah özeti hazır.", origin: "trigger", origin_title: "Sabah özeti", created_at: Date.now() + 600_000 }),
        msg({ message_id: 3, seq: 3, text: "Uyandım.", origin: "wake", created_at: Date.now() + 1_200_000 }),
      ],
    });
    r.push(snapshot());
    expect(r.$$("[data-origin]").map((e) => e.textContent!.trim())).toEqual(["Kendiliğinden yazdı", "Tetikleyici · Sabah özeti", "Uyanınca yazdı"]);
  });

  it("opens what each robot reported and never shows the instructions written for the agent", async () => {
    const r = await rig({ messages: [msg({ message_id: 5, role: "robots", origin: "robot_report", text: REPORT_TEXT, robots: REPORT_VIEW })] });
    r.push(snapshot());
    expect(r.$("[data-robots-label]")!.textContent).toBe("2 robot raporunu getirdi");
    expect(r.$("[data-robots-report]")).toBeNull();
    act(() => fireEvent.click(screen.getByRole("button", { name: /Raporu göster/ })));
    const report = r.$("[data-robots-report]")!.textContent!;
    expect(report).toContain("Kaynak bul");
    expect(report).toContain("Bitti");
    expect(report).toContain("üç kaynak");
    expect(report).toContain("Başaramadı");
    expect(report).not.toMatch(/Yardımcıların|stay_silent|\(done\)/);
    act(() => r.c.setLang("en"));
    expect(r.$("[data-robots-label]")!.textContent).toBe("2 robots brought their reports");
    expect(r.$("[data-robots-report]")!.textContent).not.toMatch(/Yardımcıların|helpers have finished/);
    expect(await seriousViolations()).toEqual([]);
  });
});

describe("notifications by kind", () => {
  it("titles them with the persona's name and words each kind", async () => {
    const r = await rig();
    r.push(snapshot(named("Deniz")));
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    try {
      r.push({ type: "message", ...msg({ message_id: 40, conversation_id: 1, text: "Hava güzel olacak.", origin: "trigger", origin_title: "Hava" }) });
      r.push({ type: "message", ...msg({ message_id: 39, conversation_id: 1, role: "robots", origin: "robot_message", text: NOTE_TEXT, robots: { quiet: false, items: [{ title: "Kaynak bul", status: null, text: "Az kaldı." }] } }) });
      r.push({ type: "message", ...msg({ message_id: 41, conversation_id: 1, role: "robots", origin: "robot_report", text: REPORT_TEXT, robots: REPORT_VIEW }) });
      r.push({ type: "message", ...msg({ message_id: 41, conversation_id: 1, role: "robots", origin: "robot_report", text: REPORT_TEXT, robots: REPORT_VIEW }) });
      r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null, input: null, conversation_id: 1, robot: null });
      expect(r.notified).toEqual([
        ["Deniz", "“Hava” tetikleyicisi: Hava güzel olacak."],
        ["Deniz", "Robotlar işini bitirdi (2)"],
        ["Deniz", "Onay bekliyor: Komut çalıştırma"],
      ]);
      r.c.alerts = { waiting: false, triggers: true, proactive: true, robots: false };
      r.push({ type: "message", ...msg({ message_id: 42, conversation_id: 1, role: "robots", origin: "robot_report", text: REPORT_TEXT, robots: REPORT_VIEW }) });
      r.push({ type: "approval", actor: "agent", job_id: "k", call_id: "d", tool: "shell_run", state: "waiting", item: null, input: null, conversation_id: 1, robot: null });
      expect(r.notified).toHaveLength(3);
    } finally {
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
    }
  });

  it("lets each kind be turned off in the settings", async () => {
    const r = await rig({ setup: SETUP });
    r.push(snapshot());
    act(() => r.c.openSettings("notifications"));
    await waitFor(() => expect(document.querySelector("[data-alerts]")).not.toBeNull());
    await settle();
    const dialog = document.querySelector("[data-settings]")!.closest('[role="dialog"]') as HTMLElement;
    act(() => fireEvent.click(within(dialog).getByRole("switch", { name: /Robotlar bitirince/ })));
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" })));
    await settle();
    expect(r.api.changePreferences).toHaveBeenCalledWith({ alerts: { waiting: true, triggers: true, proactive: true, robots: false } });
    expect(r.c.alerts.robots).toBe(false);
  });
});

describe("robots and long work show their progress", () => {
  it("lists the robots an answer sent, with status, time and report", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Robotlar döndü.", job_id: "j9" })] });
    r.api.activity.mockImplementation(async (q: { job: string }) =>
      q.job === "j9" ? { total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ id: 1, input: JSON.stringify({ tasks: [{ title: "A" }, { title: "B" }] }) })] } : { total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ id: 9, job_id: q.job, name: "web_search", input: '{"query":"fener"}' })] },
    );
    r.api.robots.mockResolvedValue([
      { job_id: "r1", title: "Kaynak bul", index: 0, status: "done", started_at: 1_000, ended_at: 61_000, report: "Üç kaynak buldum." },
      { job_id: "r2", title: "", index: 1, status: "running", started_at: 2_000, ended_at: null, report: null },
    ]);
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    expect(r.api.robots).toHaveBeenCalledWith("j9");
    expect(r.$("[data-crew-title]")!.textContent).toBe("2 robot paralel çalışıyor");
    expect(r.$$("[data-robot]").map((b) => b.getAttribute("data-robot"))).toEqual(["done", "running"]);
    expect(r.$$("[data-robot]")[1].textContent).toContain("Robot 2");
    expect(await seriousViolations()).toEqual([]);
    act(() => fireEvent.click(screen.getByRole("button", { name: /Kaynak bul robotunun/ })));
    await settle();
    const dialog = r.$("[data-robot-dialog]")!;
    expect(dialog.textContent).toContain("Üç kaynak buldum.");
    expect(r.api.activity).toHaveBeenCalledWith({ job: "r1", kind: "tool", sort: "oldest", limit: 100, offset: 0 });
  });

  it("finds the robots while they work and follows them until they finish", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "", status: "streaming", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ id: 1, status: "running", ended_at: null, input: JSON.stringify({ tasks: [{ title: "A" }] }) })] });
    r.api.robots.mockResolvedValueOnce([]).mockResolvedValue([{ job_id: "r1", title: "A", index: 0, status: "running", started_at: 1_000, ended_at: null, report: null }]);
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [] } }));
    await act(() => r.c.select(1));
    await settle();
    expect(r.$$("[data-robot]").map((b) => [b.getAttribute("data-robot"), b.hasAttribute("disabled")])).toEqual([["running", true]]);
    await act(async () => {
      await new Promise((ok) => setTimeout(ok, 2_700));
    });
    expect(r.$$("[data-robot]").map((b) => [b.getAttribute("data-robot"), b.hasAttribute("disabled")])).toEqual([["running", false]]);
    r.api.robots.mockResolvedValue([{ job_id: "r1", title: "A", index: 0, status: "done", started_at: 1_000, ended_at: 5_000, report: "Tamam." }]);
    await act(async () => {
      await new Promise((ok) => setTimeout(ok, 2_700));
    });
    expect(r.$("[data-crew-title]")!.textContent).toBe("1 robot bitirdi");
  }, 15_000);

  it("shows a drawing's stage and percent while it is being drawn", async () => {
    const r = await withSteps([record({ id: 3, name: "draw", status: "running", ended_at: null, input: JSON.stringify({ title: "Deniz feneri", prompt: "gece" }) })], { status: "streaming", text: "" });
    expect(r.$('[data-made-pending="draw"]')!.textContent).toContain("Çizime başlıyor…");
    r.push({ type: "progress", job_id: "j9", call_id: "c3", tool: "draw", stage: "draw", progress: 0.4 });
    const card = r.$('[data-made-pending="draw"]')!;
    expect(card.textContent).toContain("Deniz feneri");
    expect(card.textContent).toContain("Çiziyor…");
    expect(card.getAttribute("aria-label")).toBe("Çiziyor… 40%");
    expect([stageKey("compose", "sing"), stageKey("compose", "load"), stageKey("draw", "save")]).toEqual(["songSinging", "songLoading", "drawSaving"]);
  });

  it("adds tempo, key and length to a song and opens its details", async () => {
    const compose = record({ id: 4, name: "compose", input: JSON.stringify({ title: "Akşam", style: "lo-fi", lyrics: "Gün biter" }), result: JSON.stringify({ song_id: "s1", title: "Akşam", length: "3:12", bpm: 96, key: "C minor", time_signature: "4/4" }) });
    const r = await withSteps([compose], { text: "**Akşam**: [MP3](/api/files/s1)", files: [{ file_id: "s1", url: "/api/files/s1", kind: "audio", name: "Akşam.mp3", mime: "audio/mpeg", size: 3_000_000 }] });
    const card = r.$("[data-song]")!;
    expect(card.textContent).toContain("03:12 · 96 BPM · C minor");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Akşam şarkısının ayrıntılarını aç" })));
    const dialog = r.$("[data-made-dialog]")!;
    expect(dialog.textContent).toContain("lo-fi");
    expect(dialog.textContent).toContain("Gün biter");
    expect(dialog.textContent).toContain("4/4");
  });

  it("matches metadata to the card by title", () => {
    const made = madeOf([record({ name: "draw", input: JSON.stringify({ title: "Fener", prompt: "gece" }), result: JSON.stringify({ title: "Fener", width: 1024, height: 768 }) }), record({ name: "draw", input: JSON.stringify({ title: "Deniz" }), result: JSON.stringify({ title: "Deniz" }) })] as never);
    expect(metaFor(made, "draw", "fener.png")?.width).toBe(1024);
    expect(metaFor(made, "draw", "başka.png")).toBeNull();
  });
});
