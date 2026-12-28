import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatImage as BlackshardImage, ChatMediaProvider } from "@/components/chat/chat-media";
import { ChatImage as WorldImage, MediaProvider, SENT_IMAGE } from "../../src/ui/chat/media";
import { shape, sideBySide } from "./side";

const ignore = (name: string, el: Element) => name.startsWith("data-") || (el.tagName === "IMG" && name === "src");
const item = { id: "b".repeat(32), kind: "image" as const, name: "deniz.jpg", chars: null, truncated: false, path: "/data/deniz.jpg", bytes: 4096 };

describe("an image looks the same in World's chat as in BlackShard's", () => {
  it("as a sent thumbnail, once loaded", async () => {
    const sides = sideBySide(
      <ChatMediaProvider>
        <BlackshardImage item={item} at={1} imageClassName="h-28 max-w-[220px] max-md:h-24 max-md:max-w-[9rem]" />
      </ChatMediaProvider>,
      <MediaProvider>
        <WorldImage id="a6" url="/api/attachments/6" name="deniz.jpg" size={4096} imageClassName={SENT_IMAGE} />
      </MediaProvider>,
    );
    await act(async () => {});
    for (const img of document.querySelectorAll("img")) {
      Object.defineProperty(img, "naturalWidth", { value: 800 });
      Object.defineProperty(img, "naturalHeight", { value: 600 });
      Object.defineProperty(img, "complete", { value: true });
      await act(async () => {
        img.dispatchEvent(new Event("load"));
      });
    }
    const theirs = sides.blackshard.matches(".contents") ? sides.blackshard.firstElementChild! : sides.blackshard;
    const ours = sides.world.matches(".contents") ? sides.world.firstElementChild! : sides.world;
    expect(shape(ours, ignore).join("\n")).toBe(shape(theirs, ignore).join("\n"));
  });
});
