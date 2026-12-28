import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SongCard as BlackshardSong } from "@/components/chat/song-card";
import { api } from "@/lib/api";
import { SongCard as WorldSong } from "../../src/ui/chat/media";
import { shape, sideBySide } from "./side";

const ID = "dc".repeat(16);

const ignore = (name: string, el: Element) => name.startsWith("data-") || (el.tagName === "AUDIO" && (name === "src" || name === "preload"));

async function both() {
  (api as Record<string, unknown>).archiveItem = async () => ({ id: ID, kind: "song", category: "audio", title: "Stars Over the Sea", mime: "audio/mpeg", path: "/data/songs/s.mp3", bytes: 2876688, durationMs: 158000, song: { bpm: 96, keyscale: "C minor" }, reason: "chat", missing: false, side: "made", createdAt: 1, updatedAt: 1 });
  const block = { type: "tool" as const, id: "s1", name: "compose", status: "done" as const, input: { title: "Stars Over the Sea" }, result: JSON.stringify({ song_id: ID }) };
  const sides = sideBySide(<BlackshardSong block={block} />, <WorldSong url={`/api/made/file/${ID}?ext=mp3`} name="Stars Over the Sea.mp3" meta={{ id: ID, tool: "compose", title: "Stars Over the Sea", length: "2:38", bpm: 96, key: "C minor" } as never} />);
  await act(async () => {});
  await waitFor(() => expect(sides.blackshard.querySelector("audio")).not.toBeNull());
  return { get blackshard() { return sides.blackshard; }, get world() { return sides.world.firstElementChild as HTMLElement; } };
}

function compare(sides: { blackshard: Element; world: Element }) {
  expect(shape(sides.world, ignore).join("\n")).toBe(shape(sides.blackshard, ignore).join("\n"));
}

afterEach(() => vi.restoreAllMocks());

describe("a song card looks and plays the same in World's chat as in BlackShard's", () => {
  it("a finished song", async () => {
    compare(await both());
  });

  it("turns into the pause button when it plays", async () => {
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event("play"));
      return Promise.resolve();
    });
    const sides = await both();
    for (const side of [sides.blackshard, sides.world]) await act(async () => fireEvent.click(within(side).getByRole("button", { name: "Play Stars Over the Sea" })));
    compare(sides);
    expect(within(sides.world).getByRole("button", { name: "Pause Stars Over the Sea" })).toBeTruthy();
  });

  it("says the same when the file cannot be played", async () => {
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.reject(new DOMException("no", "NotSupportedError")));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200 })));
    const sides = await both();
    for (const side of [sides.blackshard, sides.world]) await act(async () => fireEvent.click(within(side).getByRole("button", { name: "Play Stars Over the Sea" })));
    await waitFor(() => expect(sides.world.textContent).toContain("This song can't be played here."));
    compare(sides);
    vi.unstubAllGlobals();
  });

  it("keeps playing when a play is only interrupted", async () => {
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.reject(new DOMException("interrupted", "AbortError")));
    const sides = await both();
    for (const side of [sides.blackshard, sides.world]) await act(async () => fireEvent.click(within(side).getByRole("button", { name: "Play Stars Over the Sea" })));
    compare(sides);
    expect(sides.world.textContent).not.toContain("can't be played");
  });
});
