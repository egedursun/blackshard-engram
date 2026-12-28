import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DrawingCard as BlackshardDrawing } from "@/components/chat/drawing-card";
import { ChatMediaProvider } from "@/components/chat/chat-media";
import { api } from "@/lib/api";
import { DrawingCard as WorldDrawing, MediaProvider } from "../../src/ui/chat/media";
import { shape, sideBySide } from "./side";

const ID = "da".repeat(16);
const ignore = (name: string, el: Element) => name.startsWith("data-") || (el.tagName === "IMG" && name === "src");

describe("a drawing card looks the same in World's chat as in BlackShard's", () => {
  it("a finished drawing", async () => {
    (api as Record<string, unknown>).archiveItem = async () => ({ id: ID, kind: "drawing", category: "images", title: "Kapadokya balonları", mime: "image/png", path: "/data/drawings/b.png", bytes: 90000, width: 1280, height: 720, durationMs: null, song: null, reason: "chat", missing: false, side: "made", createdAt: 1, updatedAt: 1 });
    const block = { type: "tool" as const, id: "d1", name: "draw", status: "done" as const, input: { title: "Kapadokya balonları", orientation: "landscape" }, result: JSON.stringify({ drawing_id: ID }) };
    const sides = sideBySide(
      <ChatMediaProvider>
        <BlackshardDrawing block={block} />
      </ChatMediaProvider>,
      <MediaProvider>
        <WorldDrawing id={ID} url={`/api/made/file/${ID}?ext=png`} name="Kapadokya balonları.png" size={90000} />
      </MediaProvider>,
    );
    await act(async () => {});
    await waitFor(() => expect(sides.blackshard.querySelector("img")).not.toBeNull());
    expect(shape(sides.world, ignore).join("\n")).toBe(shape(sides.blackshard, ignore).join("\n"));
  });
});
