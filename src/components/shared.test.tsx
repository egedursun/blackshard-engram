import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";
import { ChatOverviewCard } from "./chat-overview-card";
import { ArcGauge, CoverageMosaic, RingProgress, ShardAvatar, ShardMark } from "./icons";
import { AudioPlayer } from "./media-player";
import { RecordingPlayer } from "./recording-player";
import { SpecterVisibility } from "./specter-visibility";
import { TitleTips } from "./ui/title-tips";

const user = userEvent.setup({ delay: null });

beforeEach(() => setDeviceLanguage("tr"));

describe("recording player", () => {
  const P = () => t.questions.player;

  test(
    "loads the recording with its waveform and plays, skips and changes speed",
    inLanguages(async () => {
      const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
        this.dispatchEvent(new Event("play"));
        return Promise.resolve();
      });
      vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
        this.dispatchEvent(new Event("pause"));
      });
      const pausedDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "paused")!;
      Object.defineProperty(HTMLMediaElement.prototype, "paused", { configurable: true, get: () => true });
      localStorage.removeItem("blackshard.playbackSpeed");
      const adapter = { recordingFile: vi.fn(async () => "/data/answers/q1.wav"), peaks: vi.fn(async () => [0.2, 0.5, 0.9]) };
      const view = render(<RecordingPlayer adapter={adapter} version={3} />);
      const toggle = await screen.findByRole("button", { name: P().play });
      await waitFor(() => expect(toggle).toBeEnabled());
      const audio = document.querySelector("audio")!;
      expect(audio.getAttribute("src")).toMatch(/q1\.wav\?v=3$/);
      Object.defineProperty(audio, "duration", { configurable: true, value: 60 });
      fireEvent.loadedMetadata(audio);
      await user.click(toggle);
      expect(play).toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: P().forward(10) }));
      expect(audio.currentTime).toBe(10);
      await user.click(screen.getByRole("button", { name: P().back(10) }));
      expect(audio.currentTime).toBe(0);
      await user.click(screen.getByRole("button", { name: P().speedValue((1).toLocaleString()) }));
      expect(localStorage.getItem("blackshard.playbackSpeed")).toBe("1.25");
      fireEvent.ended(audio);
      fireEvent.error(audio);
      expect(screen.getByText(P().fileFailed)).toBeInTheDocument();
      view.unmount();
      Object.defineProperty(HTMLMediaElement.prototype, "paused", pausedDescriptor);
    }),
  );

  test("a missing recording and a failed load say so", async () => {
    const view = render(<RecordingPlayer adapter={{ recordingFile: async () => null, peaks: async () => [] }} version={1} />);
    expect(await screen.findByText(P().notFound)).toBeInTheDocument();
    view.unmount();
    render(<RecordingPlayer adapter={{ recordingFile: async () => Promise.reject({ code: "io", message: "Ses okunamadı." }), peaks: async () => [] }} version={1} />);
    expect(await screen.findByText("Ses okunamadı.")).toBeInTheDocument();
  });

  test("a recording and the chat's other media take turns: each pauses the other when it starts", async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    render(<RecordingPlayer adapter={{ recordingFile: async () => "/data/talk/received.wav", peaks: async () => [0.3] }} version={1} />);
    const other = render(<AudioPlayer item={{ path: "/media/song.mp3" }} />);
    await waitFor(() => expect(document.querySelector('audio[src*="received.wav"]')).not.toBeNull());
    const recording = document.querySelector<HTMLAudioElement>('audio[src*="received.wav"]')!;
    const song = other.container.querySelector("audio")!;
    Object.defineProperty(recording, "paused", { configurable: true, value: false });
    Object.defineProperty(song, "paused", { configurable: true, value: false });
    act(() => {
      song.dispatchEvent(new Event("play"));
    });
    expect(pause.mock.contexts).toContain(recording);
    pause.mockClear();
    act(() => {
      recording.dispatchEvent(new Event("play"));
    });
    expect(pause.mock.contexts).toContain(song);
  });

  test("a play that the webview refuses is reported", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(new Error("NotAllowedError"));
    render(<RecordingPlayer adapter={{ recordingFile: async () => "/a.wav", peaks: async () => [0.1] }} version={1} />);
    const toggle = await screen.findByRole("button", { name: P().play });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    expect(await screen.findByText(P().playFailed)).toBeInTheDocument();
  });
});

describe("title tips", () => {
  test("a title is shown as a styled tip after hovering and hidden on the next key", async () => {
    vi.useFakeTimers();
    try {
      render(
        <>
          <TitleTips />
          <button type="button" title="Sohbeti sil">
            x
          </button>
        </>,
      );
      const button = screen.getByRole("button");
      vi.spyOn(button, "getBoundingClientRect").mockReturnValue({ x: 10, y: 10, left: 10, top: 10, right: 40, bottom: 30, width: 30, height: 20, toJSON: () => ({}) } as DOMRect);
      fireEvent.pointerOver(button, { pointerType: "mouse" });
      expect(button).not.toHaveAttribute("title");
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(screen.getByRole("tooltip")).toHaveTextContent("Sohbeti sil");
      fireEvent.keyDown(document, { key: "a" });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      fireEvent.pointerOver(button, { pointerType: "touch" });
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("brand shapes and gauges", () => {
  test("avatars, rings, gauges and the coverage mosaic render their values", () => {
    const onSelect = vi.fn();
    render(
      <>
        <ShardMark className="h-8" />
        <ShardAvatar seed="abc" initial="E" />
        <RingProgress value={140}>
          <span>tamam</span>
        </RingProgress>
        <ArcGauge value={3} max={4} label="Hafıza" display="75%" />
        <CoverageMosaic
          cells={[
            { id: "a", label: "Soru A", status: "none" },
            { id: "b", label: "Soru B", status: "recorded" },
            { id: "c", label: "Soru C", status: "edited" },
          ]}
          selectedId="b"
          onSelect={onSelect}
        />
      </>,
    );
    expect(screen.getByText("E")).toBeInTheDocument();
    expect(screen.getByText("tamam")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    const grid = screen.getByRole("group", { name: t.ui.mosaic.label });
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(document.activeElement).toHaveAccessibleName(/Soru C/);
    fireEvent.keyDown(grid, { key: "Home" });
    expect(document.activeElement).toHaveAccessibleName(/Soru A/);
    fireEvent.click(document.activeElement as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith("a");
  });
});

describe("specter visibility", () => {
  test("a record can be hidden from Specters and a failed list can be retried", async () => {
    let fail = true;
    onCommand("specters_hidden", () => {
      if (fail) throw { code: "io", message: "Liste okunamadı." };
      return [];
    });
    onCommand("specters_set_hidden", (a: { recordKey: string; hidden: boolean }) => (a.hidden ? [a.recordKey] : []));
    render(<SpecterVisibility recordKey="memory:1" />);
    expect(await screen.findByText("Liste okunamadı.")).toBeInTheDocument();
    const toggle = screen.getByRole("switch", { name: t.collective.specters.hide.label });
    expect(toggle).toBeDisabled();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
    expect(commandCalls("specters_set_hidden").at(-1)?.args).toMatchObject({ hidden: true });
  });
});

describe("chat overview card", () => {
  test("summarises the chats and opens the chat page", async () => {
    installBackend();
    const onOpen = vi.fn();
    render(<ChatOverviewCard onOpen={onOpen} />);
    await waitFor(() => expect(commandCalls("chat_overview")).toHaveLength(1));
    const buttons = await screen.findAllByRole("button");
    await user.click(buttons[0]);
    expect(onOpen).toHaveBeenCalled();
  });
});
