import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AudioEngine, setWorldAudio, type AudioHost } from "../../src/audio/engine";
import { VOICE } from "../../src/audio/rules";
import { AudioPlayer } from "../../src/ui/chat/media";
import { voiceOf } from "../../src/panel/voice";
import { msg, rig, settle, snapshot } from "./rig";

const played: HTMLMediaElement[] = [];

beforeEach(() => {
  played.length = 0;
  setWorldAudio(new AudioEngine({ localStorage: window.localStorage } as unknown as AudioHost));
  vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    played.push(this);
    Object.defineProperty(this, "paused", { value: false, configurable: true });
    this.dispatchEvent(new Event("play"));
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  });
  vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    if ((this as { paused?: boolean }).paused === false) {
      Object.defineProperty(this, "paused", { value: true, configurable: true });
      this.dispatchEvent(new Event("pause"));
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  setWorldAudio(null);
});

const answer = (over: Parameters<typeof msg>[0]) => msg({ role: "agent", text: "Yarın denize gidiyoruz.", ...over });

function listen(r: Awaited<ReturnType<typeof rig>>, id: number) {
  return r.$(`li[data-id="${id}"]`)?.querySelector<HTMLButtonElement>('button[aria-label="Kendi sesiyle dinle"], button[aria-label="Seslendirmeyi durdur"], button[aria-label="Hazırlanıyor"]') ?? null;
}

describe("the engram reads its answers aloud in its own voice", () => {
  it("speaks a finished answer when auto speak is on, but never an answer loaded from history", async () => {
    const r = await rig({ voice: true, autoSpeak: true, messages: [answer({ message_id: 1, seq: 1 })] });
    r.push(snapshot());
    await settle();
    expect(r.api.speech).not.toHaveBeenCalled();
    r.push({ type: "message", ...msg({ message_id: 2, seq: 2, role: "person", text: "Yarın?" }) });
    r.push({ type: "message", ...answer({ message_id: 3, seq: 3, status: "streaming", text: "Yarın" }) });
    await settle();
    expect(r.api.speech).not.toHaveBeenCalled();
    r.push({ type: "message", ...answer({ message_id: 3, seq: 3, status: "done", text: "Yarın denize gidiyoruz." }) });
    await settle();
    expect(r.api.speech).toHaveBeenCalledWith(3);
    await waitFor(() => expect(r.api.speechPlay).toHaveBeenCalledWith(3, 0));
    expect(played.at(-1)!.getAttribute("src")).toBe("/api/messages/3/speech");
    expect(voiceOf(r.c).speech).toEqual({ messageId: 3, phase: "play" });
  });

  it("stays quiet when auto speak is off, and when the voice is not ready", async () => {
    const off = await rig({ voice: true, autoSpeak: false });
    off.push(snapshot());
    off.push({ type: "message", ...answer({ message_id: 3, seq: 1, status: "streaming" }) });
    off.push({ type: "message", ...answer({ message_id: 3, seq: 1, status: "done" }) });
    await settle();
    expect(off.api.speech).not.toHaveBeenCalled();
  });

  it("puts BlackShard's listen button under an answer, preparing, then a stop button while it plays", async () => {
    let finish: (v: { message_id: number; duration_ms: number }) => void = () => undefined;
    const r = await rig({ voice: true, messages: [answer({ message_id: 1, seq: 1 }), msg({ message_id: 2, seq: 2, role: "person", text: "Peki" })] });
    r.api.speech!.mockImplementation(() => new Promise((ok) => (finish = ok)));
    r.push(snapshot());
    await settle();
    const button = listen(r, 1)!;
    expect(button.getAttribute("aria-label")).toBe("Kendi sesiyle dinle");
    expect(listen(r, 2)).toBeNull();
    await act(async () => fireEvent.click(button));
    expect(listen(r, 1)!.getAttribute("aria-label")).toBe("Hazırlanıyor");
    expect(listen(r, 1)!.querySelector(".animate-spin")).not.toBeNull();
    await act(async () => finish({ message_id: 1, duration_ms: 4_000 }));
    await settle();
    expect(listen(r, 1)!.getAttribute("aria-label")).toBe("Seslendirmeyi durdur");
    expect(r.api.speechPlay).toHaveBeenCalledWith(1, 0);
    await act(async () => fireEvent.click(listen(r, 1)!));
    expect(r.api.voiceStop).toHaveBeenCalled();
    expect(listen(r, 1)!.getAttribute("aria-label")).toBe("Kendi sesiyle dinle");
  });

  it("hides the listen button until BlackShard has a voice to speak with", async () => {
    const r = await rig({ voice: false, messages: [answer({ message_id: 1, seq: 1 })] });
    r.push(snapshot());
    await settle();
    expect(r.$('li[data-id="1"]')).not.toBeNull();
    expect(listen(r, 1)).toBeNull();
  });

  it("plays its voice from its body with the floor so it stays clear from afar", async () => {
    const r = await rig({ voice: true, messages: [answer({ message_id: 1, seq: 1 })] });
    r.push(snapshot());
    await settle();
    const engine = new AudioEngine({ localStorage: window.localStorage } as unknown as AudioHost);
    setWorldAudio(engine);
    engine.place(VOICE.anchor, 40, 28);
    engine.listen(0, 0, 200);
    await act(async () => fireEvent.click(listen(r, 1)!));
    await settle();
    const voice = played.at(-1)!;
    expect(voice.volume).toBeCloseTo(VOICE.floor * engine.levelOf("voice"), 6);
  });

  it("plays one thing at a time: a new answer replaces the voice, and an attachment stops it", async () => {
    const r = await rig({ voice: true, autoSpeak: true, messages: [answer({ message_id: 1, seq: 1 })] });
    r.push(snapshot());
    await settle();
    await act(async () => fireEvent.click(listen(r, 1)!));
    await settle();
    const first = played.at(-1)!;
    expect(voiceOf(r.c).speech?.messageId).toBe(1);
    r.push({ type: "message", ...answer({ message_id: 2, seq: 2, status: "streaming" }) });
    r.push({ type: "message", ...answer({ message_id: 2, seq: 2, status: "done", text: "Yeni cevap." }) });
    await settle();
    expect(first.paused).toBe(true);
    expect(voiceOf(r.c).speech).toEqual({ messageId: 2, phase: "play" });
    const second = played.at(-1)!;

    render(<AudioPlayer url="/api/files/a1" name="kayıt.mp3" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Play kayıt.mp3" })));
    expect(second.paused).toBe(true);
    expect(voiceOf(r.c).speech).toBeNull();
    expect(r.api.voiceStop).toHaveBeenCalled();
  });

  it("stops the voice when another conversation opens or the answer is taken back", async () => {
    const r = await rig({ voice: true, messages: [answer({ message_id: 1, seq: 1 })] });
    r.push(snapshot());
    await settle();
    await act(async () => fireEvent.click(listen(r, 1)!));
    await settle();
    expect(voiceOf(r.c).speech?.messageId).toBe(1);
    r.push({ type: "message", ...answer({ message_id: 1, seq: 1, status: "streaming", text: "" }) });
    await settle();
    expect(voiceOf(r.c).speech).toBeNull();
    r.push({ type: "message", ...answer({ message_id: 1, seq: 1, status: "done" }) });
    await settle();
    await act(async () => fireEvent.click(listen(r, 1)!));
    await settle();
    expect(voiceOf(r.c).speech?.messageId).toBe(1);
    await act(async () => void r.c.select(2));
    await settle();
    expect(voiceOf(r.c).speech).toBeNull();
  });

  it("says why when BlackShard cannot read it aloud", async () => {
    const r = await rig({ voice: true, messages: [answer({ message_id: 1, seq: 1 })] });
    const { ApiError } = await import("../../src/panel/client");
    r.api.speech!.mockRejectedValue(new ApiError(503, { code: "voice_model_missing", tr: "Ses modelini kur.", en: "Install the voice model." }));
    r.push(snapshot());
    await settle();
    await act(async () => fireEvent.click(listen(r, 1)!));
    await settle();
    expect(document.body.textContent).toContain("Sesli okunamadı");
    expect(document.body.textContent).toContain("Ses modelini kur.");
    expect(listen(r, 1)!.getAttribute("aria-label")).toBe("Kendi sesiyle dinle");
  });
});

describe("World's auto speak setting", () => {
  it("is BlackShard's read aloud card, off by default, and saves with the other settings", async () => {
    const r = await rig({ voice: true });
    r.push(snapshot());
    act(() => r.c.openSettings("look"));
    await waitFor(() => expect(document.querySelector("[data-read-aloud]")).not.toBeNull());
    await settle();
    const card = document.querySelector("[data-read-aloud]")!;
    expect(card.textContent).toContain("Cevapları otomatik seslendir");
    const toggle = card.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    act(() => fireEvent.click(toggle));
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    const save = [...document.querySelectorAll<HTMLButtonElement>("[data-settings-footer] button")].find((b) => b.textContent?.includes("Kaydet"))!;
    await act(async () => fireEvent.click(save));
    await settle();
    expect(r.api.changePreferences).toHaveBeenCalledWith(expect.objectContaining({ auto_speak: true }));
    expect(voiceOf(r.c).autoSpeak).toBe(true);
  });
});

describe("the voice replies quick toggle in the conversation header", () => {
  it("is hidden until BlackShard has a voice to speak with", async () => {
    const none = await rig({ voice: false, messages: [answer({ message_id: 1, seq: 1 })] });
    none.push(snapshot());
    await settle();
    expect(document.querySelector('[data-conversation-header] button[aria-label="Otomatik seslendir"]')).toBeNull();
  });

  it("toggles auto speak from the header with BlackShard's pressed state", async () => {
    const r = await rig({ voice: true, messages: [answer({ message_id: 1, seq: 1 })] });
    r.push(snapshot());
    await settle();
    const button = () => document.querySelector<HTMLButtonElement>('[data-conversation-header] button[aria-label="Otomatik seslendir"]')!;
    expect(button().getAttribute("aria-pressed")).toBe("false");
    await act(async () => fireEvent.click(button()));
    await settle();
    expect(r.api.changePreferences).toHaveBeenCalledWith({ auto_speak: true });
    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(voiceOf(r.c).autoSpeak).toBe(true);
  });

  it("folds into BlackShard's checkbox item in the options menu when the header is narrow", async () => {
    class Narrow {
      constructor(private readonly seen: ResizeObserverCallback) {}
      observe(): void {
        this.seen([{ contentRect: { width: 400 }, borderBoxSize: [{ inlineSize: 400 }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal("ResizeObserver", Narrow);
    const r = await rig({ voice: true, autoSpeak: true, messages: [answer({ message_id: 1, seq: 1 })] });
    r.push(snapshot());
    await settle();
    const head = r.$("[data-conversation-header]")!;
    expect(head.hasAttribute("data-narrow")).toBe(true);
    expect(head.querySelector('button[aria-label="Otomatik seslendir"]')).toBeNull();
    act(() => {
      fireEvent.pointerDown(head.querySelector('button[aria-label="Sohbet seçenekleri"]')!, { button: 0, pointerType: "mouse" });
    });
    await settle();
    const item = document.querySelector<HTMLElement>('[role="menuitemcheckbox"]')!;
    expect(item.getAttribute("aria-checked")).toBe("true");
    expect(item.textContent).toContain("Sesli yanıt");
    await act(async () => fireEvent.click(item));
    await settle();
    expect(r.api.changePreferences).toHaveBeenCalledWith({ auto_speak: false });
    vi.unstubAllGlobals();
  });
});
