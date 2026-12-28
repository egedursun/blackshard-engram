import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";

import { ChatImage as BlackshardImage, ChatMediaProvider, ChatVideo } from "@/components/chat/chat-media";
import { ChatImage as WorldImage, MediaDateProvider, MediaProvider, VideoCard } from "../../src/ui/chat/media";
import { LangContext } from "../../src/ui/i18n";
import { shape } from "./side";

const ignore = (name: string, el: Element) => name.startsWith("data-") || name === "id" || name.startsWith("aria-labelledby") || name.startsWith("aria-describedby") || (el.tagName === "IMG" && name === "src") || (el.getAttribute("role") === "dialog" && name === "class");
const item = { id: "b".repeat(32), kind: "image" as const, name: "deniz.jpg", chars: null, truncated: false, path: "/data/deniz.jpg", bytes: 4096 };

async function open(node: React.ReactElement, name: RegExp = /deniz\.jpg/): Promise<Element> {
  const view = render(node);
  await act(async () => fireEvent.click(screen.getAllByRole("button", { name }).find((b) => !/indir|Download/.test(b.getAttribute("aria-label") ?? ""))!));
  const dialog = screen.getByRole("dialog");
  const shown = dialog.cloneNode(true) as Element;
  for (const b of shown.querySelectorAll("button")) if (/Show in folder|Klasörde göster/.test(b.textContent ?? "")) b.remove();
  view.unmount();
  return shown;
}

describe("the image viewer looks the same in World's chat as in BlackShard's (in Turkish, where both write dates alike)", () => {
  beforeEach(() => {
    setDeviceLanguage("tr");
    setLanguage("tr");
  });
  afterEach(() => {
    setDeviceLanguage("en");
    setLanguage("en");
  });

  it("opened on one image", async () => {
    const theirs = await open(
      <ChatMediaProvider>
        <BlackshardImage item={item} at={Date.UTC(2026, 11, 20, 14, 5)} />
      </ChatMediaProvider>,
    );
    const ours = await open(
      <LangContext.Provider value="tr">
        <MediaProvider>
          <MediaDateProvider value={Date.UTC(2026, 11, 20, 14, 5)}>
          <WorldImage id="a6" url="/api/attachments/6" name="deniz.jpg" size={4096} />
        </MediaDateProvider>
        </MediaProvider>
      </LangContext.Provider>,
    );
    expect(shape(ours, ignore).join("\n")).toBe(shape(theirs, ignore).join("\n"));
  });

  it("the video player", async () => {
    const video = { ...item, kind: "video" as const, name: "dogum-gunu.mp4", path: "/data/dogum-gunu.mp4" };
    const theirs = await open(
      <ChatMediaProvider>
        <ChatVideo item={video} />
      </ChatMediaProvider>,
      /videosunu oynat/,
    );
    const ours = await open(
      <LangContext.Provider value="tr">
        <VideoCard url="/api/attachments/9" name="dogum-gunu.mp4" size={4096} />
      </LangContext.Provider>,
      /videosunu oynat/,
    );
    const quiet = (name: string, el: Element) => ignore(name, el) || (el.tagName === "VIDEO" && name === "src");
    for (const root of [theirs, ours]) for (const b of [...root.querySelectorAll('[aria-label="Klasörde göster"], [aria-label="Show in folder"]')]) (b.parentElement?.matches("span.relative.inline-flex") ? b.parentElement : b).remove();
    expect(shape(ours, quiet).join("\n")).toBe(shape(theirs, quiet).join("\n"));
  });
});
