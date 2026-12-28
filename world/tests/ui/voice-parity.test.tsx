import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LangContext } from "../../src/ui/i18n";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { ListenButton } from "../../src/ui/chat/listen-button";
import { ReadAloud } from "../../src/ui/chat/read-aloud";

const BLACKSHARD = import.meta.glob<string>(["../../../src/components/chat/settings/read-aloud.tsx", "../../../src/pages/chat/listen-button.tsx", "../../../src/pages/chat/auto-speak-toggle.tsx", "../../../src/pages/chat-page.tsx", "../../../src/components/chat/settings/media-tab.tsx", "../../../src/pages/chat/message-row.tsx"], { query: "?raw", import: "default", eager: true });
const WORLD = import.meta.glob<string>(["../../src/ui/chat/read-aloud.tsx", "../../src/ui/chat/listen-button.tsx", "../../src/ui/chat/auto-speak-toggle.tsx"], { query: "?raw", import: "default", eager: true });

const original = (name: string) => Object.entries(BLACKSHARD).find(([k]) => k.endsWith(name))![1];
const copy = (name: string) => Object.entries(WORLD).find(([k]) => k.endsWith(name))![1];

function shape(source: string): { classes: string[]; icons: string[]; tags: string[] } {
  return {
    classes: [...source.matchAll(/className="([^"]+)"/g)].map((m) => m[1]),
    icons: [...source.matchAll(/<(Volume2|VolumeOff|Loader2|Pause|Toggle|IconButton|Menu\.CheckboxItem)\b[^>]*>/g)].map((m) => m[0].replace(/\{[^}]*\}/g, "{}")),
    tags: [...source.matchAll(/<(section|div|span|h3|p)\b/g)].map((m) => m[1]),
  };
}

const tr = (node: React.ReactNode) => {
  setLanguage("tr");
  return render(<LangContext.Provider value="tr">{node}</LangContext.Provider>);
};

describe("World's voice controls are BlackShard's", () => {
  it("BlackShard's media tab and message row use the shared components World copies", () => {
    expect(original("media-tab.tsx")).toContain('import { ReadAloud } from "@/components/chat/settings/read-aloud";');
    expect(original("media-tab.tsx")).toContain("<ReadAloud checked={autoSpeak} onChange={onAutoSpeak} />");
    expect(original("media-tab.tsx")).not.toContain("function ReadAloud");
    expect(original("message-row.tsx")).toContain('import { ListenButton } from "./listen-button";');
    expect(original("message-row.tsx")).toContain("<ListenButton speech={speech} onClick={() => onSpeak(message)} />");
    expect(original("chat-page.tsx")).toContain('import { AutoSpeakMenuItem, AutoSpeakToggle } from "./chat/auto-speak-toggle";');
    expect(original("chat-page.tsx")).toContain("voiceClone && settings && <AutoSpeakToggle on={settings.autoSpeak}");
    expect(original("chat-page.tsx")).toContain("voiceClone && settings && <AutoSpeakMenuItem on={settings.autoSpeak}");
  });

  it("the voice replies quick toggle and its narrow menu item have BlackShard's markup and icons", () => {
    expect(shape(copy("auto-speak-toggle.tsx"))).toEqual(shape(original("auto-speak-toggle.tsx")));
  });

  it("the read aloud card has BlackShard's markup, icon and switch", () => {
    expect(shape(copy("read-aloud.tsx"))).toEqual(shape(original("read-aloud.tsx")));
    const changed = vi.fn();
    const { container } = tr(<ReadAloud checked={false} onChange={changed} />);
    const toggle = container.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(toggle.getAttribute("aria-label")).toBe("Cevapları otomatik seslendir");
    fireEvent.click(toggle);
    expect(changed).toHaveBeenCalledWith(true);
  });

  it("the listen button has BlackShard's three states, icons and labels", () => {
    expect(shape(copy("listen-button.tsx"))).toEqual(shape(original("listen-button.tsx")));
    const label = (speech: "voice" | "play" | null) => {
      const { container, unmount } = tr(<ListenButton speech={speech} onClick={() => undefined} />);
      const b = container.querySelector("button")!;
      const out = { label: b.getAttribute("aria-label"), spin: b.querySelector(".animate-spin") !== null, active: b.className.includes("bg-brand-violet/15") };
      unmount();
      return out;
    };
    expect(label(null)).toEqual({ label: "Kendi sesiyle dinle", spin: false, active: false });
    expect(label("voice")).toEqual({ label: "Hazırlanıyor", spin: true, active: true });
    expect(label("play")).toEqual({ label: "Seslendirmeyi durdur", spin: false, active: true });
  });
});
