import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ExperienceSegment, ExperienceSpeaker } from "@/lib/api";
import { prefs } from "@/lib/utils";

import { ExperiencePlayer, type PlayerHandle } from "./player";

const segments: ExperienceSegment[] = [
  { seq: 1, startMs: 0, endMs: 4000, speaker: "a", text: "bir" },
  { seq: 2, startMs: 5000, endMs: 9000, speaker: "b", text: "iki" },
  { seq: 3, startMs: null, endMs: null, speaker: null, text: "zamansız" },
  { seq: 4, startMs: 20_000, endMs: 30_000, speaker: "a", text: "üç" },
];
const speakers = [{ key: "a", name: "A", isSelf: true }, { key: "b", name: "B", isSelf: false }] as ExperienceSpeaker[];

let ready: number = HTMLMediaElement.HAVE_ENOUGH_DATA;
let failPlay = false;

beforeEach(() => {
  ready = HTMLMediaElement.HAVE_ENOUGH_DATA;
  failPlay = false;
  window.localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockImplementation(() => ready);
  let paused = true;
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    if (failPlay) return Promise.reject(new Error("NotAllowed"));
    paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    paused = true;
    this.dispatchEvent(new Event("pause"));
  });
});
afterEach(() => setDeviceLanguage("tr"));

function setup() {
  const ref = createRef<PlayerHandle>();
  const onActiveChange = vi.fn();
  const onPlayingChange = vi.fn();
  const utils = render(<ExperiencePlayer ref={ref} src="asset://a.m4a" durationMs={40_000} segments={segments} speakers={speakers} onActiveChange={onActiveChange} onPlayingChange={onPlayingChange} />);
  const audio = utils.container.querySelector("audio")!;
  return { ...utils, ref, audio, onActiveChange, onPlayingChange };
}

describe.each(["tr", "en"] as const)("experience player (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("plays, pauses, skips and follows the active line", async () => {
    const { audio, onActiveChange, onPlayingChange } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: t.experiences.player.play }));
    expect(onPlayingChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("button", { name: t.experiences.player.pause })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.experiences.player.forward10 }));
    expect(audio.currentTime).toBe(10);
    await act(async () => {
      audio.currentTime = 6;
      audio.dispatchEvent(new Event("timeupdate"));
    });
    expect(onActiveChange).toHaveBeenLastCalledWith(2);
    await act(async () => {
      audio.currentTime = 15;
      audio.dispatchEvent(new Event("timeupdate"));
    });
    expect(onActiveChange).toHaveBeenLastCalledWith(null);
    await user.click(screen.getByRole("button", { name: t.experiences.player.back10 }));
    expect(audio.currentTime).toBe(5);
    await user.click(screen.getByRole("button", { name: t.experiences.player.pause }));
    expect(onPlayingChange).toHaveBeenLastCalledWith(false);
  });
});

describe("experience player details", () => {
  test("speed cycles and is remembered", async () => {
    setDeviceLanguage("en");
    prefs.set("blackshard.experienceSpeed", "1.5");
    const { audio } = setup();
    expect(audio.playbackRate).toBe(1.5);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: t.experiences.player.speedAria("1.5") }));
    expect(audio.playbackRate).toBe(1.75);
    expect(prefs.get("blackshard.experienceSpeed")).toBe("1.75");
  });

  test("a seek before the audio loads is applied once metadata arrives", async () => {
    setDeviceLanguage("en");
    ready = HTMLMediaElement.HAVE_NOTHING;
    const { audio, ref } = setup();
    act(() => ref.current?.seek(21_000, true));
    expect(audio.currentTime).toBe(0);
    ready = HTMLMediaElement.HAVE_ENOUGH_DATA;
    Object.defineProperty(audio, "duration", { configurable: true, value: 50 });
    await act(async () => {
      audio.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(audio.currentTime).toBe(21);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  test("keyboard controls and playback errors", async () => {
    setDeviceLanguage("en");
    const { audio, container } = setup();
    const root = container.firstElementChild as HTMLElement;
    fireEvent.keyDown(root, { key: "ArrowRight" });
    expect(audio.currentTime).toBe(5);
    fireEvent.keyDown(root, { key: "ArrowLeft" });
    expect(audio.currentTime).toBe(0);
    fireEvent.keyDown(root, { key: " " });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    failPlay = true;
    fireEvent.keyDown(root, { key: " " });
    fireEvent.keyDown(root, { key: " " });
    await act(async () => undefined);
    await act(async () => {
      audio.dispatchEvent(new Event("error"));
    });
    expect(screen.getByText(t.experiences.player.playError)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.experiences.player.forward10 })).toBeDisabled();
  });

  test("the position slider seeks where it is pressed", () => {
    setDeviceLanguage("en");
    const { audio } = setup();
    const slider = screen.getByRole("slider", { name: t.experiences.player.position });
    vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({ left: 0, width: 400, top: 0, height: 10, right: 400, bottom: 10, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    slider.setPointerCapture = vi.fn();
    slider.releasePointerCapture = vi.fn();
    fireEvent.pointerDown(slider, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(slider, { clientX: 200, pointerId: 1 });
    fireEvent.pointerUp(slider, { clientX: 200, pointerId: 1 });
    expect(audio.currentTime).toBe(20);
    fireEvent.keyDown(slider, { key: "End" });
    fireEvent.pointerLeave(slider);
  });
});
