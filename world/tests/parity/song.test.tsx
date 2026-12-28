import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SongCard as BlackshardSong } from "@/components/chat/song-card";
import { api } from "@/lib/api";
import { SongCard as WorldSong } from "../../src/ui/chat/media";
import { shape, sideBySide } from "./side";

const ID = "dc".repeat(16);

describe("a song card looks the same in World's chat as in BlackShard's", () => {
  it("a finished song", async () => {
    (api as Record<string, unknown>).archiveItem = async () => ({ id: ID, kind: "song", category: "audio", title: "Stars Over the Sea", mime: "audio/mpeg", path: "/data/songs/s.mp3", bytes: 2876688, durationMs: 158000, song: { bpm: 96, keyscale: "C minor" }, reason: "chat", missing: false, side: "made", createdAt: 1, updatedAt: 1 });
    const block = { type: "tool" as const, id: "s1", name: "compose", status: "done" as const, input: { title: "Stars Over the Sea" }, result: JSON.stringify({ song_id: ID }) };
    const sides = sideBySide(<BlackshardSong block={block} />, <WorldSong url={`/api/made/file/${ID}?ext=mp3`} name="Stars Over the Sea.mp3" meta={{ id: ID, tool: "compose", title: "Stars Over the Sea", length: "2:38", bpm: 96, key: "C minor" } as never} />);
    await act(async () => {});
    expect(shape(sides.world, (n) => n.startsWith("data-")).join("\n")).toBe(shape(sides.blackshard, (n) => n.startsWith("data-")).join("\n"));
  });
});
