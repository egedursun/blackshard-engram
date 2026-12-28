import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AttachmentCard, ChatAudio, ChatMediaProvider, ChatVideo } from "@/components/chat/chat-media";
import type { ChatAttachmentRef } from "@/lib/api";
import { AudioPlayer, FileCard, VideoCard } from "../../src/ui/chat/media";
import { shape, sideBySide } from "./side";

const ignore = (name: string, el: Element) => name.startsWith("data-") || (["AUDIO", "VIDEO", "IMG"].includes(el.tagName) && name === "src");

function withoutReveal(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const b of copy.querySelectorAll('[aria-label="Show in folder"]')) (b.parentElement?.matches("span.relative.inline-flex") ? b.parentElement : b).remove();
  return copy;
}

const att = (kind: ChatAttachmentRef["kind"], name: string, bytes: number): ChatAttachmentRef => ({ id: "a".repeat(32), kind, name, chars: null, truncated: false, path: `/data/${name}`, bytes });

async function compare(blackshard: React.ReactElement, world: React.ReactElement) {
  const sides = sideBySide(<ChatMediaProvider>{blackshard}</ChatMediaProvider>, world);
  await act(async () => {});
  const theirs = sides.blackshard.matches(".contents") ? sides.blackshard.firstElementChild! : sides.blackshard;
  expect(shape(sides.world, ignore).join("\n")).toBe(shape(withoutReveal(theirs), ignore).join("\n"));
}

describe("attachments look the same in World's chat as in BlackShard's", () => {
  it("a document", () => compare(<AttachmentCard item={att("document", "teklif.pdf", 2048)} />, <FileCard url="/api/attachments/5" name="teklif.pdf" size={2048} mime="application/pdf" />));
  it("a package", () => compare(<AttachmentCard item={att("package", "proje.zip", 4096)} />, <FileCard url="/api/attachments/6" name="proje.zip" size={4096} mime="application/zip" />));
  it("another file", () => compare(<AttachmentCard item={att("file", "veri.bin", 512)} />, <FileCard url="/api/attachments/7" name="veri.bin" size={512} mime="application/octet-stream" />));
  it("a recording", () => compare(<ChatAudio item={att("audio", "sesli-not.m4a", 1840000)} />, <AudioPlayer url="/api/attachments/8" name="sesli-not.m4a" size={1840000} />));
  it("a video", () => compare(<ChatVideo item={att("video", "dogum-gunu.mp4", 48200000)} />, <VideoCard url="/api/attachments/9" name="dogum-gunu.mp4" size={48200000} />));
});
