import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});

import { setDeviceLanguage } from "@/i18n";
import { ChatMediaProvider } from "@/components/chat/chat-media";
import { RecordingPlayer as BlackshardPlayer } from "@/components/recording-player";
import { ReceivedFiles as BlackshardReceivedFiles } from "@/pages/chat/talk/talk-parts";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { MediaProvider } from "../../src/ui/chat/media";
import { RecordingPlayer } from "../../src/ui/chat/recording-player";
import { ReceivedFiles } from "../../src/ui/chat/collective/talk-parts";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { answers, resetAnswers } from "./blackshard-api";
import { shape } from "./side";

const ignore = (name: string, el: Element) => name.startsWith("data-") || (["AUDIO", "VIDEO", "IMG"].includes(el.tagName) && name === "src");
const PEAKS = Array.from({ length: 160 }, (_, i) => 0.2 + 0.7 * Math.abs(Math.sin(i / 7)));
const ITEM = { id: "4".repeat(32), kind: "audio" as const, name: "sesli-not.m4a", chars: null, truncated: false, path: "/data/sesli-not.m4a", bytes: 1_840_000 };

let lang: Lang = "en";

function use(next: Lang) {
  lang = next;
  setDeviceLanguage(next);
  setLanguage(next);
}

beforeEach(() => {
  resetAnswers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 200 })),
  );
});

afterEach(() => {
  use("en");
  vi.unstubAllGlobals();
  try {
    window.localStorage.clear();
  } catch {
    return;
  }
});

function withoutReveal(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const b of copy.querySelectorAll('[aria-label^="Show in folder"], [aria-label^="Klasörde göster"]')) (b.parentElement?.matches("span.relative.inline-flex") ? b.parentElement : b).remove();
  return copy;
}

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => {});
}

describe("a received voice recording plays in BlackShard's waveform player in World's chat", () => {
  for (const which of ["en", "tr"] as const) {
    it(`inside the received files, in ${which === "en" ? "English" : "Turkish"}`, async () => {
      use(which);
      answers.collectiveFilePeaks = async () => [];
      const b = render(
        <ChatMediaProvider>
          <BlackshardReceivedFiles items={[ITEM]} at={1} />
        </ChatMediaProvider>,
      );
      await settle();
      const theirs = withoutReveal(b.container.querySelector(".contents")?.firstElementChild ?? b.container.firstElementChild!);
      b.unmount();
      const w = render(
        <LangContext.Provider value={lang}>
          <MediaProvider>
            <ReceivedFiles message={7} files={[{ id: ITEM.id, name: ITEM.name, mime: "audio/mp4", size: ITEM.bytes }]} />
          </MediaProvider>
        </LangContext.Provider>,
      );
      await waitFor(() => expect(w.container.querySelector("audio")).toBeTruthy());
      await settle();
      const ours = w.container.querySelector(".contents")?.firstElementChild ?? w.container.firstElementChild!;
      expect(shape(ours, ignore).join("\n")).toBe(shape(theirs, ignore).join("\n"));
    });
  }

  it("with its waveform, then playing, seeking and changing speed alike", async () => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 320 });
    try {
      const adapter = { recordingFile: async () => "/data/sesli-not.m4a", peaks: async () => PEAKS };
      const b = render(<BlackshardPlayer adapter={adapter} version={0} />);
      const w = render(
        <LangContext.Provider value="en">
          <RecordingPlayer url="/api/engram-files/7/0" peaks={async () => PEAKS} />
        </LangContext.Provider>,
      );
      await settle();
      const sides = [b.container, w.container];
      for (const c of sides) {
        const audio = c.querySelector("audio")!;
        Object.defineProperty(audio, "duration", { configurable: true, value: 40 });
        Object.defineProperty(audio, "paused", { configurable: true, writable: true, value: true });
        audio.play = vi.fn(async () => {
          Object.defineProperty(audio, "paused", { configurable: true, value: false });
          audio.dispatchEvent(new Event("play"));
        });
        await act(async () => fireEvent.loadedMetadata(audio));
      }
      const same = () => expect(shape(w.container.firstElementChild!, ignore).join("\n")).toBe(shape(b.container.firstElementChild!, ignore).join("\n"));
      same();
      expect(w.container.querySelectorAll('[role="slider"] span').length).toBeGreaterThan(10);
      for (const c of sides) await act(async () => fireEvent.click(c.querySelector('button[aria-label="Play"]')!));
      same();
      expect(w.container.querySelector('button[aria-label="Pause"]')).toBeTruthy();
      for (const c of sides) await act(async () => fireEvent.click(c.querySelector('button[aria-label="Forward 10 seconds"]')!));
      for (const c of sides) expect(c.querySelector("audio")!.currentTime).toBe(10);
      same();
      for (const c of sides) await act(async () => fireEvent.keyDown(c.querySelector('[role="slider"]')!, { key: "End" }));
      for (const c of sides) expect(c.querySelector("audio")!.currentTime).toBe(40);
      same();
      for (const c of sides) await act(async () => fireEvent.click(c.querySelector('button[title="Playback speed"]')!));
      same();
      expect(w.container.querySelector('button[title="Playback speed"]')!.textContent).toBe("1.25×");
      for (const c of sides) await act(async () => fireEvent.error(c.querySelector("audio")!));
      same();
      expect(w.container.textContent).toContain("Couldn't play the audio file.");
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    }
  });
});
