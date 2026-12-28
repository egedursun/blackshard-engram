import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DrawingCard as BlackshardDrawing } from "@/components/chat/drawing-card";
import { SongCard as BlackshardSong } from "@/components/chat/song-card";
import { DrawingPending, SongPending } from "../../src/ui/chat/made-cards";
import { shape, sideBySide } from "./side";

const ignore = (name: string) => name.startsWith("data-") || name === "aria-hidden";

describe("the cards for a song or drawing still being made look the same in World's chat as in BlackShard's", () => {
  it("a song being composed, before any progress", async () => {
    const block = { type: "tool" as const, id: "s1", name: "compose", status: "running" as const, input: { title: "Gece" } };
    const sides = sideBySide(<BlackshardSong block={block} />, <SongPending title="Gece" label="Starting to compose…" percent={null} />);
    await act(async () => {});
    expect(shape(sides.world, ignore).join("\n")).toBe(shape(sides.blackshard, ignore).join("\n"));
  });

  it("a drawing being drawn, before any progress", async () => {
    const block = { type: "tool" as const, id: "d1", name: "draw", status: "running" as const, input: { title: "Fener", orientation: "landscape" } };
    const sides = sideBySide(<BlackshardDrawing block={block} />, <DrawingPending ratio={16 / 9} title="Fener" label="Starting to draw…" percent={null} stage="" />);
    await act(async () => {});
    expect(shape(sides.world, ignore).join("\n")).toBe(shape(sides.blackshard, ignore).join("\n"));
  });
});
