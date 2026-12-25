import { act, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { fire, message } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { AudioPlayer } from "@/components/media-player";
import { useSpeech } from "./use-speech";

const SID = "a".repeat(32);
const reply = message({ sessionId: SID, id: "r".repeat(32) });
const part = (index: number, total = 2) => ({ messageId: reply.id, index, total, path: `/talk/${index}.mp4`, durationMs: 1200, emotion: "neutral" });

let play: ReturnType<typeof vi.spyOn>;

function setup(face = false) {
  const onAudio = vi.fn();
  const resolveTalk = vi.fn(async () => face);
  const hook = renderHook(() => useSpeech({ resolveTalk, onAudio }));
  const videos = [document.createElement("video"), document.createElement("video")];
  if (face) {
    act(() => {
      hook.result.current.attachFirst(videos[0]);
      hook.result.current.attachSecond(videos[1]);
    });
  }
  return { hook, onAudio, resolveTalk, videos };
}

beforeEach(() => {
  setDeviceLanguage("tr");
  localStorage.clear();
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  onCommand("cancel_chat_talk", null);
});

afterEach(() => vi.useRealTimers());

describe("speaking an answer", () => {
  test("without a talking face the voice is made, played and remembered on the message", async () => {
    onCommand("chat_speak", { path: "/voice/r.wav", durationMs: 2400 });
    const { hook, onAudio } = setup();
    await act(() => hook.result.current.speak(reply));
    expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "play" });
    expect(onAudio).toHaveBeenCalledWith(reply.id, "/voice/r.wav");
    expect(commandCalls("chat_speak")[0]?.args).toEqual({ messageId: reply.id });
  });

  test("asking again for the same answer stops it", async () => {
    onCommand("chat_speak", { path: "/voice/r.wav", durationMs: 2400 });
    const { hook } = setup();
    await act(() => hook.result.current.speak(reply));
    await act(() => hook.result.current.speak(reply));
    expect(hook.result.current.speech).toBeNull();
  });

  test("a voice that cannot be made reports the reason and stops preparing", async () => {
    onCommand("chat_speak", () => {
      throw { code: "voice", message: "Ses modeli hazır değil." };
    });
    const { hook } = setup();
    await act(() => hook.result.current.speak(reply));
    expect(hook.result.current.error).toBe("Ses modeli hazır değil.");
    expect(hook.result.current.speech).toBeNull();
    act(() => hook.result.current.clearError());
    expect(hook.result.current.error).toBeNull();
  });

  test("with a talking face the clips play one after another and finish", async () => {
    onCommand("chat_talk", { parts: [part(1), part(2)], audioPath: "/voice/r.wav" });
    const { hook, onAudio, videos } = setup(true);
    await act(() => hook.result.current.speak(reply));
    await waitFor(() => expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "play", part: 1 }));
    expect(hook.result.current.talking).toBe(true);
    expect(onAudio).toHaveBeenCalledWith(reply.id, "/voice/r.wav");
    await act(async () => {
      videos[hook.result.current.slot].dispatchEvent(new Event("ended"));
      await new Promise((r) => setTimeout(r, 5));
    });
    await waitFor(() => expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "play", part: 2 }));
    await act(async () => {
      videos[hook.result.current.slot].dispatchEvent(new Event("ended"));
      await new Promise((r) => setTimeout(r, 5));
    });
    await waitFor(() => expect(hook.result.current.speech).toBeNull());
    expect(hook.result.current.talking).toBe(false);
  });

  test("clips that arrive while the face is being made start playing as they come", async () => {
    let finish: (v: unknown) => void = () => undefined;
    onCommand("chat_talk", () => new Promise((resolve) => (finish = resolve)));
    const { hook } = setup(true);
    act(() => {
      void hook.result.current.speak(reply);
    });
    await waitFor(() => expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "face", part: 1 }));
    await fire("chat://talk-stage", { messageId: reply.id, index: 1, total: 2, stage: "voice", chars: 40, audioMs: null });
    await fire("chat://talk-stage", { messageId: reply.id, index: 1, total: 2, stage: "face", chars: 40, audioMs: 2800 });
    await fire("chat://talk-part", part(1));
    await waitFor(() => expect(hook.result.current.speech?.phase).toBe("play"));
    await act(async () => finish({ parts: [part(1), part(2)], audioPath: null }));
  });

  test("an empty talking-face result falls back to the voice alone", async () => {
    onCommands({ chat_talk: { parts: [], audioPath: null }, chat_speak: { path: "/voice/r.wav", durationMs: 1 } });
    const { hook } = setup(true);
    await act(() => hook.result.current.speak(reply));
    await waitFor(() => expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "play" }));
    expect(commandCalls("chat_speak")).toHaveLength(1);
  });

  test("a face that cannot be made says so and plays the voice instead", async () => {
    onCommands({
      chat_talk: () => {
        throw { code: "face", message: "Yüz motoru çöktü." };
      },
      chat_speak: { path: "/voice/r.wav", durationMs: 1 },
    });
    const { hook } = setup(true);
    await act(() => hook.result.current.speak(reply));
    await waitFor(() => expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "play" }));
    expect(hook.result.current.error).toBe(t.chat.page.faceFallback("Yüz motoru çöktü."));
    expect(commandCalls("cancel_chat_talk").length).toBeGreaterThan(0);
  });

  test("a clip the webview cannot play falls back to the voice", async () => {
    onCommands({ chat_talk: { parts: [part(1, 1)], audioPath: null }, chat_speak: { path: "/voice/r.wav", durationMs: 1 } });
    play.mockImplementation(function (this: HTMLMediaElement) {
      return this instanceof HTMLVideoElement ? Promise.reject(new Error("codec")) : Promise.resolve();
    });
    const { hook } = setup(true);
    await act(() => hook.result.current.speak(reply));
    await waitFor(() => expect(hook.result.current.error).toBe(t.chat.page.faceFallback("codec")));
    await waitFor(() => expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "play" }));
  });

  test("stopping cancels a face that is being made", async () => {
    onCommand("chat_talk", () => new Promise(() => undefined));
    const { hook } = setup(true);
    act(() => {
      void hook.result.current.speak(reply);
    });
    await waitFor(() => expect(hook.result.current.speech?.phase).toBe("face"));
    await act(() => hook.result.current.stop());
    expect(hook.result.current.speech).toBeNull();
    expect(commandCalls("cancel_chat_talk")).toHaveLength(1);
  });

  test("while the voice is prepared the progress climbs and never reaches 100", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    onCommand("chat_speak", () => new Promise(() => undefined));
    const { hook } = setup();
    act(() => {
      void hook.result.current.speak(reply);
    });
    for (let i = 0; i < 20 && hook.result.current.speech?.phase !== "voice"; i++) await act(async () => undefined);
    expect(hook.result.current.speech?.phase).toBe("voice");
    expect(hook.result.current.progress).toBe(0);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    const early = hook.result.current.progress ?? 0;
    expect(early).toBeGreaterThan(0);
    await fire("voice://synthesis-progress", { index: 2, total: 4 });
    await act(async () => {
      vi.advanceTimersByTime(600_000);
    });
    expect(hook.result.current.progress).toBeGreaterThanOrEqual(early);
    expect(hook.result.current.progress).toBeLessThan(100);
  });

  test("unmounting while a face is being made cancels it", async () => {
    onCommand("chat_talk", () => new Promise(() => undefined));
    const { hook } = setup(true);
    act(() => {
      void hook.result.current.speak(reply);
    });
    await waitFor(() => expect(hook.result.current.speech?.phase).toBe("face"));
    hook.unmount();
    expect(commandCalls("cancel_chat_talk")).toHaveLength(1);
  });

  test("reading aloud and the chat's own media take turns: each pauses the other when it starts", async () => {
    onCommand("chat_speak", { path: "/voice/r.wav", durationMs: 2400 });
    const view = render(<AudioPlayer item={{ path: "/media/song.mp3" }} />);
    const attachment = view.container.querySelector("audio")!;
    Object.defineProperty(attachment, "paused", { value: false, configurable: true });
    const { hook } = setup();
    await act(() => hook.result.current.speak(reply));
    expect(hook.result.current.speech).toEqual({ messageId: reply.id, phase: "play" });
    expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.contexts).toContain(attachment);
    await act(async () => {
      attachment.dispatchEvent(new Event("play"));
    });
    expect(hook.result.current.speech).toBeNull();
  });
});
