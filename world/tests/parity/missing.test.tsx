import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatAudio, ChatMediaProvider, ChatVideo } from "@/components/chat/chat-media";
import type { ChatAttachmentRef } from "@/lib/api";
import { AudioPlayer, VideoCard } from "../../src/ui/chat/media";
import { LangContext, UI } from "../../src/ui/i18n";
import { shape } from "./side";

const ignore = (name: string) => name.startsWith("data-");
const words = (text: string) => text.replace("This file is no longer on the computer", UI.en.media.missingTitle);

const gone = (kind: ChatAttachmentRef["kind"], name: string): ChatAttachmentRef => ({ id: "c".repeat(32), kind, name, chars: null, truncated: false, path: `/data/${name}`, bytes: 4096, missing: true });

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 404 })),
  );
});

afterEach(() => vi.unstubAllGlobals());

async function compare(theirs: React.ReactElement, ours: React.ReactElement, media: "audio" | "video") {
  const b = render(<ChatMediaProvider>{theirs}</ChatMediaProvider>);
  const w = render(<LangContext.Provider value="en">{ours}</LangContext.Provider>);
  const el = w.container.querySelector(media)!;
  await act(async () => fireEvent.error(el));
  await waitFor(() => expect(w.container.querySelector("[data-missing]")).toBeTruthy());
  const blackshard = b.container.querySelector(".contents")?.firstElementChild ?? b.container.firstElementChild!;
  expect(shape(w.container.firstElementChild!, ignore).join("\n")).toBe(words(shape(blackshard, ignore).join("\n")));
  expect(w.container.querySelector("audio, video, button")).toBeNull();
}

describe("a recording or video whose file is gone shows BlackShard's missing tile in World's chat", () => {
  it("a recording", () => compare(<ChatAudio item={gone("audio", "sesli-not.m4a")} className="max-w-sm" />, <AudioPlayer url="/api/attachments/8" name="sesli-not.m4a" size={4096} className="max-w-sm" />, "audio"));
  it("a video", () => compare(<ChatVideo item={gone("video", "dogum-gunu.mp4")} className="max-w-xs" />, <VideoCard url="/api/attachments/9" name="dogum-gunu.mp4" size={4096} className="max-w-xs" />, "video"));

  it("a recording that fails for another reason keeps its player and says it cannot play", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 200 })),
    );
    const w = render(
      <LangContext.Provider value="en">
        <AudioPlayer url="/api/attachments/8" name="sesli-not.m4a" size={4096} />
      </LangContext.Provider>,
    );
    await act(async () => fireEvent.error(w.container.querySelector("audio")!));
    await act(async () => {});
    expect(w.container.querySelector("[data-missing]")).toBeNull();
    expect(w.container.textContent).toContain(UI.en.attachments.cannotPlay);
  });
});
