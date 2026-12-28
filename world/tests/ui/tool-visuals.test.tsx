import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { linkedIn, shownInText } from "../../src/panel/made";
import { rowsOf } from "../../src/panel/crew";
import { FileCard, type MadeMeta } from "../../src/ui/chat/media";
import { frameWidth } from "../../src/ui/chat/made-cards";
import { LangContext } from "../../src/ui/i18n";
import { seriousViolations } from "./axe";
import { msg, openTrace, rig, settle, snapshot } from "./rig";

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "agent_run", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });

const robot = (over: Record<string, unknown>) => ({ job_id: "r1", title: "Kaynak bul", index: 0, status: "done", started_at: 1_000, ended_at: 61_000, report: null, run_id: "run1", prompt: null, steps: 0, tool: null, background: false, ...over });

async function withSteps(records: Record<string, unknown>[], over: Record<string, unknown> = {}, robots: Record<string, unknown>[] = []) {
  const r = await rig({ messages: [msg({ message_id: 2, text: "Tamam.", job_id: "j9", ...over })] });
  r.api.activity.mockImplementation(async (q: { job: string }) => ({ total: 0, offset: 0, next_offset: null, hidden_idle: 0, records: q.job === "j9" ? records : [] }));
  r.api.robots.mockResolvedValue(robots);
  r.push(snapshot({ world: { world_id: 1, name: "Deniz", open: true, reason: null } }));
  await act(() => r.c.select(1));
  await settle();
  return r;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("robots an answer sent (agent_run)", () => {
  it("shows one card per run with its working title, background badge and each robot's steps, tool and time", async () => {
    const run = record({ id: 3, status: "running", ended_at: null, input: JSON.stringify({ tasks: [{ title: "Kaynak bul", prompt: "Üç kaynak bul" }, { title: "Özetle" }], background: true }), result: null });
    const r = await withSteps([run], { status: "streaming", text: "" }, [
      robot({ status: "running", ended_at: null, steps: 2, tool: "web_search", prompt: "Üç kaynak bul", background: true }),
      robot({ job_id: "r2", title: "Özetle", index: 1, status: "running", ended_at: null }),
    ]);
    const card = r.$("[data-agent-run]")!;
    expect(card.querySelector("[data-crew-title]")!.textContent).toBe("2 robot paralel çalışıyor");
    expect(card.querySelector("[data-crew-background]")!.textContent).toBe("Arka planda");
    const line = card.querySelector("[data-robot-line]")!.textContent!;
    expect(line.startsWith("Çalışıyor · 2 adım · ")).toBe(true);
    expect(line.split(" · ")).toHaveLength(4);
    expect(await seriousViolations()).toEqual([]);
    act(() => fireEvent.click(screen.getByRole("button", { name: /Kaynak bul robotunun/ })));
    await settle();
    const dialog = r.$("[data-robot-dialog]")!;
    expect(dialog.textContent).not.toContain("Üç kaynak bul");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Ondan istenen" })));
    expect(r.$("[data-robot-brief]")!.textContent).toContain("Üç kaynak bul");
    expect(dialog.textContent).toContain("İşe başlıyor");
    expect(await seriousViolations(dialog)).toEqual([]);
  });

  it("says how many finished, tints the report and opens a report inline when no robot is known", async () => {
    const run = record({ id: 3, input: JSON.stringify({ tasks: [{ title: "A" }, { title: "B" }] }), result: JSON.stringify({ run_id: "gone", reports: [{ index: 0, title: "A", ok: true, report: "Birinci rapor" }, { index: 1, title: "B", ok: false, status: "stopped" }] }) });
    const r = await withSteps([run]);
    expect(r.$("[data-crew-title]")!.textContent).toBe("2 robot bitirdi");
    expect(r.$$("[data-robot]").map((b) => b.getAttribute("data-robot"))).toEqual(["done", "stopped"]);
    expect(r.$("[data-robot-inline-report]")).toBeNull();
    act(() => fireEvent.click(r.$$("[data-robot]")[0]));
    expect(r.$("[data-robot-inline-report]")!.textContent).toContain("Birinci rapor");
    expect(r.$$("[data-robot]")[1].hasAttribute("disabled")).toBe(true);
    expect(await seriousViolations()).toEqual([]);
  });

  it("tints a finished robot's report in its dialog", async () => {
    const run = record({ id: 3, input: JSON.stringify({ tasks: [{ title: "Kaynak bul" }] }), result: JSON.stringify({ run_id: "run1", reports: [] }) });
    const r = await withSteps([run], {}, [robot({ report: "Üç kaynak buldum.", status: "error" })]);
    expect(r.$("[data-crew-title]")!.textContent).toBe("1 robot bitirdi");
    act(() => fireEvent.click(screen.getByRole("button", { name: /Kaynak bul robotunun/ })));
    await settle();
    expect(r.$('[data-robot-report="error"]')!.textContent).toContain("Üç kaynak buldum.");
  });

  it("groups robots by the run they belong to", () => {
    const crew = [robot({}), robot({ job_id: "r2", run_id: "run2", title: "Başka" })] as never;
    expect(rowsOf(record({ result: JSON.stringify({ run_id: "run2" }) }) as never, crew).map((r) => r.title)).toEqual(["Başka"]);
    expect(rowsOf(record({ status: "running", input: JSON.stringify({ tasks: [{ title: "Yeni" }] }) }) as never, []).map((r) => [r.title, r.status])).toEqual([["Yeni", "running"]]);
  });
});

describe("drawings and songs from their records", () => {
  it("draws the pending frame at the asked shape with its percent and outline", async () => {
    const r = await withSteps([record({ id: 3, name: "draw", status: "running", ended_at: null, input: JSON.stringify({ title: "Kule", orientation: "portrait" }) })], { status: "streaming", text: "" });
    r.push({ type: "progress", job_id: "j9", call_id: "c3", tool: "draw", stage: "draw", progress: 0.4 });
    const frame = r.$('[data-made-pending="draw"]')!;
    expect(frame.getAttribute("aria-label")).toBe("Çiziyor… 40%");
    expect(frame.getAttribute("data-ratio")).toBe("0.563");
    expect(frameWidth(720 / 1280)).toBe("min(100%, 34rem, 12.38rem)");
    expect(frame.querySelector("[data-percent]")!.textContent).toBe("40%");
    expect(frame.querySelector("[data-trace-ring]")).not.toBeNull();
    expect(frame.textContent).toContain("Kule");
    expect(await seriousViolations()).toEqual([]);
  });

  it("shows a finished drawing from its record when the answer doesn't link it, and opens its details from the viewer", async () => {
    const draw = record({ id: 3, name: "draw", input: JSON.stringify({ title: "Fener", prompt: "gece", orientation: "square" }), result: JSON.stringify({ drawing_id: "d1", title: "Fener", width: 1024, height: 1024, seed: 7 }) });
    const r = await withSteps([draw], { text: "Çizdim." });
    const card = r.$('[data-drawing="record"]')!;
    expect(card.querySelector("img")!.getAttribute("src")).toBe("/api/made/file/d1?ext=png");
    expect(card.getAttribute("aria-label")).toBe("Fener çizimini büyüt");
    expect(await seriousViolations()).toEqual([]);
    act(() => fireEvent.click(card));
    await screen.findByRole("dialog");
    act(() => fireEvent.click(r.$("[data-lightbox-details]")!));
    expect(r.$("[data-made-dialog]")!.textContent).toContain("gece");
  });

  it("shows a linked drawing once, in the answer", async () => {
    const draw = record({ id: 3, name: "draw", input: JSON.stringify({ title: "Fener" }), result: JSON.stringify({ drawing_id: "d1", title: "Fener", width: 1280, height: 720 }) });
    const r = await withSteps([draw], { text: "Çizdim.\n\n![Fener](/api/files/f1)", files: [{ file_id: "f1", url: "/api/files/f1", kind: "image", name: "Fener.png", mime: "image/png", size: 10 }] });
    expect(r.$$("[data-drawing]").map((e) => e.getAttribute("data-drawing"))).toEqual(["file"]);
    expect(r.$('[data-drawing="file"] img')!.getAttribute("src")).toBe("/api/files/f1");
  });

  it("plays a finished song from its record and shows a running one with its equalizer", async () => {
    const song = record({ id: 4, name: "compose", input: JSON.stringify({ title: "Akşam", style: "lo-fi" }), result: JSON.stringify({ song_id: "s1", title: "Akşam", length: "3:12", bpm: 96, key: "C minor" }) });
    const running = record({ id: 5, name: "compose", status: "running", ended_at: null, input: JSON.stringify({ title: "Gece" }) });
    const r = await withSteps([song, running], { text: "Besteledim." });
    expect(r.$("[data-song]")!.textContent).toContain("03:12 · 96 BPM · C minor");
    expect(r.$("[data-song]")!.textContent!.split("3:12").length).toBe(3);
    const play = vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Çal: Akşam" })));
    expect(r.$("[data-song] audio")!.getAttribute("src")).toBe("/api/made/file/s1?ext=mp3");
    play.mockRestore();
    const pending = r.$('[data-made-pending="compose"]')!;
    expect(pending.querySelectorAll("[data-equalizer] span")).toHaveLength(5);
    expect(pending.textContent).toContain("Besteye başlıyor…");
    expect(await seriousViolations()).toEqual([]);
  });

  it("knows when the answer already links a made file", () => {
    const meta = (tool: MadeMeta["tool"], title: string): MadeMeta => ({ tool, id: "x", title, prompt: null, style: null, lyrics: null, width: null, height: null, length: null, bpm: null, key: null, meter: null, seed: null });
    const linked = linkedIn("![Fener](/api/files/a)\n\n**Akşam**: [MP3](http://127.0.0.1:7731/v1/files/s.mp3?sig=1)");
    expect(linked).toEqual({ images: ["Fener"], songs: ["Akşam"] });
    expect(shownInText(meta("draw", "Fener"), linked, [meta("draw", "Fener")])).toBe(true);
    expect(shownInText(meta("draw", "Kule"), linked, [meta("draw", "Fener"), meta("draw", "Kule")])).toBe(false);
    expect(shownInText(meta("compose", "Akşam"), linked, [meta("compose", "Akşam")])).toBe(true);
    expect(shownInText(meta("compose", "Akşam"), { images: [], songs: [] }, [])).toBe(false);
  });
});

describe("the computer at work", () => {
  it("shows a live strip above the composer while the computer tool runs, and stops the turn", async () => {
    const r = await withSteps([], { status: "streaming", text: "" });
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [] });
    expect(r.$("[data-computer-live]")).toBeNull();
    r.push({ type: "step", ...record({ id: 8, name: "computer", status: "running", ended_at: null, input: JSON.stringify({ action: "left_click", coordinate: [10, 10] }) }) });
    const strip = r.$("[data-computer-live]")!;
    expect(strip.textContent).toContain("Engram ekranını kullanıyor");
    expect(strip.querySelector("[data-computer-action]")!.textContent).toContain("tıklıyor");
    expect(strip.querySelector('[data-computer-frame="none"]')).not.toBeNull();
    expect(await seriousViolations()).toEqual([]);
    act(() => fireEvent.click(strip.querySelector("[data-computer-stop]")!));
    expect(r.sent).toContainEqual({ type: "stop", conversation_id: 1 });
    r.push({ type: "step", ...record({ id: 8, name: "computer", status: "running", ended_at: null, input: JSON.stringify({ action: "screenshot" }), images: ["/api/tool-images/8/0"] }) });
    expect(r.$("[data-computer-frame]")!.getAttribute("src")).toBe("/api/tool-images/8/0");
    r.push({ type: "step", ...record({ id: 8, name: "computer", status: "done", input: JSON.stringify({ action: "screenshot" }) }) });
    expect(r.$("[data-computer-live]")).toBeNull();
  });
});

describe("work in the background", () => {
  it("lists running robots and background commands above the composer and opens a command's output", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Sunucu açık.", job_id: "j9" })] });
    const background = vi.fn(async () => ({
      robots: [robot({ status: "running", ended_at: null, steps: 1 })],
      jobs: [
        { id: "s1", command: "npm run dev\n--port 5173", cwd: "/work", status: "running", exit_code: null, started_at: Date.now() - 5_000, ended_at: null, output: "ready on 5173\n", seen_at: Date.now() },
        { id: "s2", command: "cargo test", cwd: null, status: "exited", exit_code: 101, started_at: 1_000, ended_at: 3_000, output: "", seen_at: 3_000 },
      ],
    }));
    (r.api as unknown as { background: typeof background }).background = background;
    r.push(snapshot({ world: { world_id: 1, name: "Deniz", open: true, reason: null } }));
    await act(() => r.c.select(1));
    r.push({ type: "step", ...record({ id: 30, name: "shell_run", input: JSON.stringify({ command: "npm run dev", background: true }), result: "{}" }) });
    await act(async () => await new Promise((x) => setTimeout(x, 450)));
    await settle();
    expect(background).toHaveBeenCalledWith(1);
    const panel = r.$("[data-background]")!;
    expect(panel.querySelector("[data-background-working]")!.textContent!.trim()).toBe("2 iş arka planda");
    const toggle = panel.querySelector("button")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    act(() => fireEvent.click(toggle));
    expect(r.$("[data-background-job]")).toBeNull();
    act(() => fireEvent.click(toggle));
    expect(r.$$("[data-background-job]").map((b) => b.getAttribute("data-background-job"))).toEqual(["running", "exited"]);
    expect(r.$('[data-background-job="exited"]')!.textContent).toContain("Hata kodu 101");
    expect(r.$('[data-background-job="running"]')!.textContent).toContain("npm run dev");
    expect(r.$('[data-background-job="running"]')!.textContent).not.toContain("5173");
    expect(await seriousViolations()).toEqual([]);
    act(() => fireEvent.click(r.$('[data-background-job="running"]')!));
    expect(r.$("[data-job-output]")!.textContent).toBe("ready on 5173\n");
    expect(r.$("[data-job-dialog]")!.textContent).toContain("/work");
  });
});

describe("artifacts, trace and files", () => {
  it("says how many lines it has written so far and marks the card being written", async () => {
    const r = await withSteps([record({ id: 3, name: "artifact_create", status: "running", ended_at: null, input: JSON.stringify({ title: "Notlar", kind: "document", content: "bir\niki\nüç" }) })], { status: "streaming", text: "" });
    const card = r.$("[data-artifact]")!;
    expect(card.querySelector("[data-artifact-meta]")!.textContent).toBe("Yazıyor… · 3 satır");
    expect(card.getAttribute("aria-current")).toBe("true");
  });

  it("draws the timeline rule behind the trace's steps", async () => {
    const r = await withSteps([record({ id: 3, name: "web_search", input: JSON.stringify({ query: "fener" }), result: "{}" })]);
    openTrace();
    expect(r.$("[data-trace-timeline]")!.className).toContain("before:w-px");
  });

  it("marks a file that is gone instead of offering a broken download", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    const { container } = render(
      <LangContext.Provider value="tr">
        <FileCard url="/api/files/x1" name="Fiyatlar.csv" size={1200} probe />
      </LangContext.Provider>,
    );
    await settle();
    const card = container.querySelector("[data-file-card]")!;
    expect(card.getAttribute("data-missing")).toBe("true");
    expect(card.textContent).toContain("Artık burada değil");
    expect(card.querySelector("a[download]")).toBeNull();
    expect(await seriousViolations(container)).toEqual([]);
  });
});
