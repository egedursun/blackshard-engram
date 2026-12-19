import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ArchiveItem, ChatToolBlock } from "@/lib/api";
import { fire, fixture, inLanguages } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";
import { ChatMediaProvider } from "./chat-media";
import { DrawingCard, drawingIdOf } from "./drawing-card";
import { SongCard, songIdOf } from "./song-card";

const user = userEvent.setup({ delay: null });
const DRAWING = "da".repeat(16);
const SONG = "dc".repeat(16);
const song = fixture("archive_item") as unknown as ArchiveItem;
const drawing: ArchiveItem = { ...song, id: DRAWING, kind: "drawing", category: "images", title: "Kapadokya balonları", mime: "image/png", path: "/data/drawings/balon.png", width: 1280, height: 720, durationMs: null, song: null, reason: "proactive" };

const draw = (status: ChatToolBlock["status"], result?: string): ChatToolBlock => ({ type: "tool", id: "d1", name: "draw", status, input: { title: "Kapadokya balonları", orientation: "landscape" }, result });
const compose = (status: ChatToolBlock["status"], result?: string): ChatToolBlock => ({ type: "tool", id: "s1", name: "compose", status, input: { title: "Sabah çayı" }, result });

beforeEach(() => {
  setDeviceLanguage("tr");
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
});

describe("drawings in chat", () => {
  test("the drawing id is read only from a finished result", () => {
    expect(drawingIdOf(draw("done", `{"drawing_id":"${DRAWING}"}`))).toBe(DRAWING);
    expect(drawingIdOf(draw("running", `{"drawing_id":"${DRAWING}"}`))).toBeNull();
    expect(drawingIdOf(draw("done", "{}"))).toBeNull();
    expect(songIdOf(compose("done", `{"song_id":"${SONG}"}`))).toBe(SONG);
  });

  test(
    "a drawing in progress follows the engine's stages",
    inLanguages(async () => {
      const C = t.chat.drawing;
      const view = render(<DrawingCard block={draw("running")} />);
      expect(screen.getByText(C.starting)).toBeInTheDocument();
      await fire("image://progress", { job: "j", stage: "load", progress: 0.1 });
      expect(screen.getByText(C.loadingModel)).toBeInTheDocument();
      await fire("image://progress", { job: "j", stage: "denoise", progress: 0.42 });
      expect(screen.getByText(C.drawing)).toBeInTheDocument();
      expect(screen.getByText(/42/)).toBeInTheDocument();
      await fire("image://progress", { job: "j", stage: "save", progress: 1.7 });
      expect(screen.getByText(C.finishing)).toBeInTheDocument();
      view.unmount();
    }),
  );

  test("a finished drawing loads from the archive and opens in the viewer", async () => {
    onCommand("archive_item", drawing);
    render(
      <ChatMediaProvider>
        <DrawingCard block={draw("done", `{"drawing_id":"${DRAWING}"}`)} />
      </ChatMediaProvider>,
    );
    const open = await screen.findByRole("button", { name: t.chat.drawing.open("Kapadokya balonları") });
    expect(screen.getByText(t.archive.card.proactive)).toBeInTheDocument();
    await act(async () => undefined);
    await user.click(open);
    expect(await screen.findByRole("dialog", {}, { timeout: 4000 })).toBeInTheDocument();
  });

  test("a drawing changed elsewhere is loaded again and a deleted one says so", async () => {
    onCommand("archive_item", drawing);
    render(<DrawingCard block={draw("done", `{"drawing_id":"${DRAWING}"}`)} />);
    await screen.findByRole("button", { name: t.chat.drawing.open("Kapadokya balonları") });
    onCommand("archive_item", null);
    await fire("drawing://changed", { id: "other".padEnd(32, "0"), sessionId: null, messageId: null });
    expect(commandCalls("archive_item")).toHaveLength(1);
    await fire("drawing://changed", { id: DRAWING, sessionId: null, messageId: null });
    expect(await screen.findByText(t.chat.drawing.deleted)).toBeInTheDocument();
  });

  test("a broken image file opens the archive details instead", async () => {
    onCommand("archive_item", drawing);
    render(<DrawingCard block={draw("done", `{"drawing_id":"${DRAWING}"}`)} />);
    const open = await screen.findByRole("button", { name: t.chat.drawing.open("Kapadokya balonları") });
    const img = open.querySelector("img")!;
    img.dispatchEvent(new Event("error"));
    await user.click(open);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Kapadokya balonları");
  });
});

describe("songs in chat", () => {
  test(
    "a song in progress follows the composing stages",
    inLanguages(async () => {
      const C = t.chat.song;
      const view = render(<SongCard block={compose("running")} />);
      expect(screen.getByText(C.starting)).toBeInTheDocument();
      for (const [stage, text] of [["load", C.loadingModel], ["plan", C.planning], ["sing", C.singing], ["mix", C.mixing], ["save", C.finishing]] as const) {
        await fire("music://progress", { job: "j", stage, progress: 0.5 });
        expect(screen.getAllByText(new RegExp(text.replace("…", ""))).length).toBeGreaterThan(0);
      }
      view.unmount();
    }),
  );

  test("a finished song can be played and its details opened", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    onCommand("archive_item", song);
    render(<SongCard block={compose("done", `{"song_id":"${SONG}"}`)} />);
    const button = await screen.findByRole("button", { name: t.chat.song.play(song.title) });
    await user.click(button);
    await waitFor(() => expect(play).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: t.chat.song.open(song.title) }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  test("a deleted song says so", async () => {
    onCommand("archive_item", null);
    render(<SongCard block={compose("done", `{"song_id":"${SONG}"}`)} />);
    expect(await screen.findByText(t.chat.song.deleted)).toBeInTheDocument();
  });
});
