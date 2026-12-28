import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DrawingCard as BlackshardDrawing } from "@/components/chat/drawing-card";
import { ChatMediaProvider } from "@/components/chat/chat-media";
import { answers, resetAnswers } from "./blackshard-api";
import { DrawingView } from "../../src/ui/chat/made-cards";
import { MediaProvider } from "../../src/ui/chat/media";
import { LangContext } from "../../src/ui/i18n";
import { shape } from "./side";

const ID = "dd".repeat(16);
const ignore = (name: string, el: Element) => name.startsWith("data-") || (el.tagName === "IMG" && name === "src");
const block = { type: "tool" as const, id: "d1", name: "draw", status: "done" as const, input: { title: "Kapadokya balonları", orientation: "landscape" }, result: JSON.stringify({ drawing_id: ID }) };

beforeEach(() => {
  resetAnswers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 404 })),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("a made drawing in its other states looks the same in World's chat as in BlackShard's", () => {
  it("a drawing that was deleted", async () => {
    answers.archiveItem = async () => {
      throw new Error("not found");
    };
    const b = render(
      <ChatMediaProvider>
        <BlackshardDrawing block={block} />
      </ChatMediaProvider>,
    );
    await waitFor(() => expect(b.container.textContent).toContain("This drawing was deleted."));
    const want = shape(b.container.querySelector(".contents")?.firstElementChild ?? b.container.firstElementChild!, ignore).join("\n");
    b.unmount();
    const w = render(
      <LangContext.Provider value="en">
        <MediaProvider>
          <DrawingView id={`made-${ID}`} url={`/api/made/file/${ID}?ext=png`} title="Kapadokya balonları" ratio={16 / 9} source="record" />
        </MediaProvider>
      </LangContext.Provider>,
    );
    await act(async () => fireEvent.error(w.container.querySelector("img")!));
    await waitFor(() => expect(w.container.textContent).toContain("This drawing was deleted."));
    expect(shape(w.container.querySelector(".contents")!.firstElementChild!, ignore).join("\n")).toBe(want);
  });
});
