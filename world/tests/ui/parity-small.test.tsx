import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { quoteOf } from "../../src/ui/chat/selection-ask";
import { extensionOf, recordingType } from "../../src/ui/chat/recorder";
import { seriousViolations } from "./axe";
import { ApiError, msg, rig, SETUP, settle, snapshot, named } from "./rig";

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "artifact_create", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });
const scope = globalThis as Record<string, unknown>;

afterEach(() => {
  delete scope.MediaRecorder;
  Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
});

describe("links, images and tables in answers", () => {
  it("keeps an outside image as a link and gives table cells room on narrow screens, as BlackShard does", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "![deniz](https://example.com/x.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |" })] });
    r.push(snapshot());
    const link = screen.getByRole("link", { name: "deniz" });
    expect(link.getAttribute("href")).toBe("https://example.com/x.png");
    expect(link.querySelector("img")).toBeNull();
    expect(r.$("td")!.className).toContain("max-md:min-w-[9rem]");
  });

  it("says so when the desktop couldn't open a link", async () => {
    const opened: string[] = [];
    const r = await rig({ messages: [msg({ message_id: 2, text: "Bak: [harita](https://example.com/harita)" })], deps: { opener: async (url) => (opened.push(url), false) } });
    r.push(snapshot());
    await act(async () => fireEvent.click(screen.getByRole("link", { name: "harita" })));
    await settle();
    expect(opened).toEqual(["https://example.com/harita"]);
    expect(screen.getByRole("alert").textContent).toContain("Bağlantı açılamadı");
  });
});

describe("media details", () => {
  it("dates the image in the lightbox and counts a text document's characters", async () => {
    const at = new Date(2026, 11, 20, 14, 5).getTime();
    const r = await rig({
      messages: [
        msg({
          message_id: 3,
          role: "person",
          text: "bak",
          created_at: at,
          attachments: [
            { attachment_id: 6, name: "deniz.jpg", mime: "image/jpeg", size: 4096, chars: null },
            { attachment_id: 7, name: "not.txt", mime: "text/plain", size: 2048, chars: 1234 },
          ],
        }),
      ],
    });
    r.push(snapshot());
    expect(r.$('[data-sent] [data-file-card]')!.textContent).toContain("TXT · 2 KB · 1.234 karakter");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Büyüt: deniz.jpg" })));
    const meta = await waitFor(() => {
      const found = r.$("[data-lightbox-meta]");
      if (!found) throw new Error("no viewer yet");
      return found;
    });
    expect(meta.textContent).toContain("20 Ara");
  });
});

describe("the agent's tasks", () => {
  it("lists ongoing tasks with their status and shows all on request, without controls to change them", async () => {
    const tasks = [
      { id: "t1", title: "Raporu bitir", details: "Cuma'ya kadar", status: "in_progress", due: "2026-12-26", updated_at: Date.now() - 60_000 },
      { id: "t2", title: "Faturayı öde", details: "", status: "done", due: null, updated_at: Date.now() - 3_600_000 },
    ];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string) => (String(url).startsWith("/api/made?kind=tasks") ? new Response(JSON.stringify({ items: tasks, total: 2, next_offset: null }), { status: 200 }) : original(url))) as typeof fetch;
    try {
      const r = await rig();
      r.push(snapshot());
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Görevler" })));
      await settle();
      await waitFor(() => expect(r.$$("[data-task]").length).toBeGreaterThan(0));
      const dialog = r.$("[data-tasks]")!;
      expect(r.$$("[data-task]").map((e) => e.getAttribute("data-task"))).toEqual(["in_progress"]);
      expect(dialog.textContent).toContain("Raporu bitir");
      expect(dialog.textContent).toContain("Sürüyor");
      expect(dialog.textContent).toContain("son gün 26 Aralık 2026");
      act(() => fireEvent.click(within(dialog).getByRole("radio", { name: /Tümü/ })));
      expect(r.$$("[data-task]")).toHaveLength(2);
      expect(within(dialog).queryAllByRole("button", { name: /Bitti|İptal/ })).toHaveLength(0);
      expect(r.$$("[data-task] [data-task-mark]")).toHaveLength(2);
      expect(r.$('[data-task="done"] [data-task-mark]')!.className).toContain("bg-success");
      expect(dialog.textContent).toContain("Engramın üstlendiği işler.");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("the agent's tasks when they cannot be read", () => {
  it("says so with the technical detail and tries again", async () => {
    const original = globalThis.fetch;
    let fail = true;
    globalThis.fetch = (async (url: string) => (String(url).startsWith("/api/made?kind=tasks") ? (fail ? new Response("nope", { status: 503 }) : new Response(JSON.stringify({ items: [], total: 0, next_offset: null }), { status: 200 })) : original(url))) as typeof fetch;
    try {
      const r = await rig();
      r.push(snapshot());
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Görevler" })));
      await settle();
      const dialog = r.$("[data-tasks]")!;
      await waitFor(() => expect(within(dialog).getByRole("alert")).toBeTruthy());
      expect(within(dialog).getByRole("alert").querySelector("details")).not.toBeNull();
      fail = false;
      await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Yeniden dene" })));
      await settle();
      await waitFor(() => expect(r.$("[data-tasks-empty]")).not.toBeNull());
      expect(r.$("[data-tasks-empty]")!.getAttribute("data-empty")).not.toBeNull();
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("composer chips", () => {
  it("count a text document's characters once it is uploaded", async () => {
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    r.api.upload.mockResolvedValueOnce({ attachment_id: 9, name: "not.md", mime: "text/markdown", size: 40, chars: 1234 });
    await act(() => r.c.attach([new File(["x"], "not.md", { type: "text/markdown" })]));
    await settle();
    expect(r.$("[data-chip-note]")!.textContent).toBe("Belge · 1.234 karakter");
  });
});

describe("the empty conversation", () => {
  it("greets with the engram's name and sends a starter on click", async () => {
    const r = await rig({ conversations: [] });
    r.push(snapshot(named("Deniz")));
    expect(r.$("[data-fresh-greeting]")!.textContent).toBe("Merhaba, ben Deniz");
    expect(r.$$("[data-starter]")).toHaveLength(4);
    act(() => fireEvent.click(r.$$("[data-starter]")[1]));
    expect(r.sent).toContainEqual({ type: "send", text: "Yarınki işlerimi birlikte planlayalım", nonce: expect.any(String) });
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).value).toBe("");
    expect(await seriousViolations()).toEqual([]);
  });

  it("speaks of the engram by name where the screen talks about the agent", async () => {
    const r = await rig({ conversations: [] });
    r.push(snapshot(named("Deniz")));
    expect(r.$("[data-speaker-hint]")!.textContent).toBe("Söylersen Deniz bu konuşmayı seninle yaptığını hatırlar; sana özel anıları yalnızca sana açar.");
    act(() => r.c.setLang("en"));
    expect(r.$("[data-speaker-hint]")!.textContent).toBe("If you tell it, Deniz remembers this conversation as one with you and keeps what you share for you alone.");
  });

  it("gives small icon buttons a 44 px touch area", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Tamam." })] });
    r.push(snapshot());
    expect(screen.getAllByRole("button", { name: "Kopyala" })[0].className).toContain("hit-44");
  });
});

describe("reasoning effort", () => {
  it("is chosen in the settings and saved with the preferences", async () => {
    const r = await rig({ setup: SETUP });
    r.push(snapshot());
    act(() => r.c.openSettings("thinking"));
    await waitFor(() => expect(document.querySelector("[data-effort]")).not.toBeNull());
    const dialog = document.querySelector("[data-settings]")!.closest('[role="dialog"]') as HTMLElement;
    expect(within(dialog).getByRole("radio", { name: /BlackShard'ın ayarı/ }).getAttribute("aria-checked")).toBe("true");
    act(() => fireEvent.click(within(dialog).getByRole("radio", { name: /^Yüksek/ })));
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" })));
    await settle();
    expect(r.api.changePreferences).toHaveBeenCalledWith({ effort: "high" });
  });
});

describe("asking about a selection", () => {
  it("quotes the selected text into the composer", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Fener 1856'da yapıldı.\n\nBoğazı aydınlatır." })] });
    r.push(snapshot());
    const p = r.$('li[data-id="2"] [data-selectable] p')!;
    const range = document.createRange();
    range.selectNodeContents(p);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    await act(async () => {
      fireEvent.mouseUp(p);
      await new Promise((ok) => setTimeout(ok, 5));
    });
    act(() => fireEvent.click(screen.getByRole("button", { name: "Bunu sor" })));
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).value).toBe("> Fener 1856'da yapıldı.\n\n");
    expect(quoteOf("a\n\nb")).toBe("> a\n>\n> b");
  });
});

describe("asking for a change on a selection inside the artifact viewer, as in BlackShard", () => {
  it("puts the button inside the open dialog and sends the request with the quoted text and the piece's title", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Yazdım.", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ id: 1, name: "artifact_create", input: JSON.stringify({ title: "Plan", kind: "document", content: "Sabah yürüyüş." }), result: JSON.stringify({ artifact: { id: "a1", title: "Plan", kind: "document", version: 1 } }) })] });
    r.api.artifact.mockResolvedValue("Sabah yürüyüş, öğlen yüzme.");
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    act(() => fireEvent.click(r.$("[data-artifact]")!));
    await settle();
    const viewer = r.$("[data-artifact-viewer]")!;
    const p = viewer.querySelector("[data-selectable] p")!;
    const range = document.createRange();
    range.selectNodeContents(p);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    await act(async () => {
      fireEvent.mouseUp(p);
      await new Promise((ok) => setTimeout(ok, 5));
    });
    const button = within(viewer).getByRole("button", { name: /ile düzenle$/ });
    expect(button.closest('[role="dialog"]')).toBe(viewer.closest('[role="dialog"]'));
    act(() => fireEvent.click(button));
    fireEvent.change(within(viewer).getByRole("textbox", { name: "Değişiklik isteği" }), { target: { value: "Daha kısa yaz" } });
    await act(async () => fireEvent.submit(viewer.querySelector("form")!));
    const sent = r.sent.filter((m) => (m as { type: string }).type === "send").map((m) => (m as { text: string }).text);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("> Sabah yürüyüş, öğlen yüzme.");
    expect(sent[0]).toContain("“Plan”");
    expect(sent[0]).toContain("Daha kısa yaz");
  });
});

describe("artifacts while they are written", () => {
  it("shows the card and opens a long piece while it is written, even though its pushed step is cut", async () => {
    const long = JSON.stringify({ title: "Uzun plan", kind: "document", content: `# Uzun plan\n\n${"Satır \"alıntı\" ve ç.\n".repeat(600)}` });
    const r = await rig({ messages: [msg({ message_id: 2, text: "", status: "streaming", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ status: "running", ended_at: null, shortened: true, input: `${long.slice(0, 4000)}…` })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [] } }));
    await act(() => r.c.select(1));
    await settle();
    expect(r.$("[data-artifact]")!.textContent).toContain("Uzun plan");
    const viewer = r.$("[data-artifact-viewer]")!;
    expect(viewer.querySelector("[data-artifact-writing]")).not.toBeNull();
    expect(viewer.textContent).toContain("Satır \"alıntı\" ve ç.");
  });

  it("opens the piece being written once, with a writing banner", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "", status: "streaming", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 1, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ status: "running", ended_at: null, input: JSON.stringify({ title: "Plan", kind: "document", content: "# Plan" }) })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [] } }));
    await act(() => r.c.select(1));
    await settle();
    const viewer = r.$("[data-artifact-viewer]")!;
    expect(viewer.querySelector("[data-artifact-writing]")!.textContent).toContain("Yazıyor…");
    expect(viewer.textContent).toContain("Plan");
  });
});

describe("dictation", () => {
  it("records with a timer, then transcribes and sends what was said with the draft, as BlackShard does", async () => {
    class FakeRecorder {
      static isTypeSupported = (t: string) => t === "audio/webm";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      state = "inactive";
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob([new Uint8Array([26, 69, 223, 163])], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }
    scope.MediaRecorder = FakeRecorder;
    const stopped: string[] = [];
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => stopped.push("t") }] }) }, configurable: true });
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    act(() => r.c.setDraft("Not:"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sesli mesaj kaydet" })));
    await settle();
    expect(r.$("[data-recording]")).not.toBeNull();
    expect(r.$("[data-recording-clock]")!.textContent).toMatch(/^00:0\d$/);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yazıya çevir ve gönder" })));
    await settle(10);
    const [clip, lang] = r.api.transcribe.mock.calls[0] as [Blob, string];
    expect([clip.type, lang]).toEqual(["audio/webm", "tr"]);
    expect(r.api.upload).not.toHaveBeenCalled();
    expect(JSON.stringify(r.sent.filter((m) => (m as { type: string }).type === "send"))).toContain("Not: Yarın sabah toplantı var");
    expect(stopped).toEqual(["t"]);
    expect([recordingType((t) => t === "audio/mp4"), extensionOf("audio/mp4"), extensionOf("audio/ogg;codecs=opus")]).toEqual(["audio/mp4", "m4a", "ogg"]);
  });

  it("hides the mic and says why when BlackShard has no speech model or is too old", async () => {
    scope.MediaRecorder = class {
      static isTypeSupported = () => true;
      state = "inactive";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob([new Uint8Array([1])], { type: "audio/webm" }) });
        this.onstop?.();
      }
    };
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) }, configurable: true });
    const r = await rig();
    r.push(snapshot());
    r.api.transcribe.mockRejectedValueOnce(new ApiError(503, { code: "speech_model_missing", tr: "Sesle yazmak için ses tanıma modelini BlackShard'da Genel sayfasından kur.", en: "To dictate, install the speech model in BlackShard on the Overview page." }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sesli mesaj kaydet" })));
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yazıya çevir ve gönder" })));
    await settle(10);
    expect(r.$("[data-mic-error]")!.textContent).toContain("Genel sayfasından kur");
    expect(screen.queryByRole("button", { name: "Sesli mesaj kaydet" })).toBeNull();
  });

  it("never leaves the microphone on after a double click or when the chat goes away during the permission prompt", async () => {
    scope.MediaRecorder = class {
      static isTypeSupported = () => true;
      state = "inactive";
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
      }
    };
    const opened: { stopped: boolean }[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((ok) => (release = ok));
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          const track = { stopped: false };
          opened.push(track);
          await gate;
          return { getTracks: () => [{ stop: () => (track.stopped = true) }] };
        },
      },
      configurable: true,
    });
    const r = await rig();
    r.push(snapshot());
    const mic = screen.getByRole("button", { name: "Sesli mesaj kaydet" });
    act(() => {
      fireEvent.click(mic);
      fireEvent.click(mic);
    });
    expect(opened).toHaveLength(1);
    act(() => r.mounted.root.unmount());
    await act(async () => {
      release();
      await new Promise((ok) => setTimeout(ok, 5));
    });
    expect(opened.map((t) => t.stopped)).toEqual([true]);
  });

  it("explains a denied microphone", async () => {
    scope.MediaRecorder = class {
      static isTypeSupported = () => true;
    };
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => Promise.reject(new DOMException("no", "NotAllowedError")) }, configurable: true });
    const r = await rig();
    r.push(snapshot());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sesli mesaj kaydet" })));
    await settle();
    expect(r.$("[data-mic-error]")!.textContent).toContain("Mikrofon izni verilmedi");
  });
});
