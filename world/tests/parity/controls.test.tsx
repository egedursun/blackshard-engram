import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pencil } from "lucide-react";

import { setDeviceLanguage, t as blackshardWords } from "@/i18n";
import { CopyButton as BlackshardCopy, IconButton as BlackshardIcon } from "@/pages/chat/controls";
import { ListenButton as BlackshardListen } from "@/pages/chat/listen-button";
import { Toggle as BlackshardToggle } from "@/components/chat/toggle";
import { EmptyState } from "@/pages/chat/empty-state";
import { CopyButton, IconButton } from "../../src/ui/chat/controls";
import { ListenButton } from "../../src/ui/chat/listen-button";
import { Suggestions } from "../../src/ui/chat/suggestions";
import { SpeakerField } from "../../src/ui/chat/speaker-field";
import { Toggle } from "../../src/ui/toggle";
import { LangContext, UI } from "../../src/ui/i18n";
import { shape, sideBySide } from "./side";

const ignore = (name: string) => name.startsWith("data-") || name === "id" || name === "aria-describedby";
const same = (a: Element, b: Element, words: (s: string) => string = (s) => s) => expect(shape(a, ignore).join("\n")).toBe(words(shape(b, ignore).join("\n")));

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async () => undefined) } });
});

afterEach(() => setDeviceLanguage("en"));

describe("the message controls look and behave the same in World's chat as in BlackShard's", () => {
  it("an icon button, idle, active, disabled and as a danger action", () => {
    for (const props of [{}, { active: true }, { disabled: true }, { tone: "danger" as const }]) {
      const sides = sideBySide(
        <BlackshardIcon label="Edit" onClick={() => {}} {...props}>
          <Pencil className="size-3.5" />
        </BlackshardIcon>,
        <IconButton label="Edit" onClick={() => {}} {...props}>
          <Pencil className="size-3.5" />
        </IconButton>,
      );
      same(sides.world, sides.blackshard);
      document.body.innerHTML = "";
    }
  });

  it("the copy button copies and then says so", async () => {
    const sides = sideBySide(<BlackshardCopy text="Merhaba" />, <CopyButton text="Merhaba" />);
    same(sides.world, sides.blackshard);
    await act(async () => {
      fireEvent.click(sides.blackshard.querySelector("button")!);
      fireEvent.click(sides.world.querySelector("button")!);
    });
    expect(navigator.clipboard.writeText).toHaveBeenNthCalledWith(1, "Merhaba");
    expect(navigator.clipboard.writeText).toHaveBeenNthCalledWith(2, "Merhaba");
    expect(sides.world.querySelector("button")!.getAttribute("aria-label")).toBe("Copied");
    same(sides.world, sides.blackshard);
  });

  it("the copy button says it failed, as BlackShard does", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async () => Promise.reject(new Error("no"))) } });
    const b = render(<div data-side="blackshard"><BlackshardCopy text="x" /></div>);
    const w = render(<LangContext.Provider value="en"><div data-side="world"><CopyButton text="x" /></div></LangContext.Provider>);
    await act(async () => {
      fireEvent.click(b.container.querySelector("button")!);
      fireEvent.click(w.container.querySelector("button")!);
    });
    same(w.container.firstElementChild!, b.container.firstElementChild!);
    expect(w.container.querySelector('[role="alert"]')!.textContent).toBe("Couldn't copy");
  });

  for (const phase of [null, "voice", "play"] as const) {
    it(`the listen button ${phase === null ? "at rest" : phase === "voice" ? "preparing" : "playing"}`, () => {
      const pressed: string[] = [];
      const sides = sideBySide(<BlackshardListen speech={phase} onClick={() => pressed.push("b")} />, <ListenButton speech={phase} onClick={() => pressed.push("w")} />);
      same(sides.world, sides.blackshard, (s) => s.replace("Listen in their voice", "Listen in its voice"));
      fireEvent.click(sides.blackshard.querySelector("button")!);
      fireEvent.click(sides.world.querySelector("button")!);
      expect(pressed).toEqual(["b", "w"]);
    });
  }
});

describe("the toggle is BlackShard's", () => {
  it("with its label and hint, on and off, and it flips", () => {
    for (const checked of [false, true]) {
      const seen: boolean[] = [];
      const sides = sideBySide(<BlackshardToggle checked={checked} onChange={(v) => seen.push(v)} label="Read aloud" description="Every answer" />, <Toggle checked={checked} onChange={(v) => seen.push(v)} label="Read aloud" description="Every answer" />);
      same(sides.world, sides.blackshard);
      fireEvent.click(sides.blackshard.querySelector('[role="switch"]')!);
      fireEvent.click(sides.world.querySelector('[role="switch"]')!);
      expect(seen).toEqual([!checked, !checked]);
      document.body.innerHTML = "";
    }
  });

  it("with its label hidden, and disabled", () => {
    const sides = sideBySide(<BlackshardToggle checked hideLabel disabled onChange={() => {}} label="Read aloud" />, <Toggle checked hideLabel disabled onChange={() => {}} label="Read aloud" />);
    same(sides.world, sides.blackshard);
  });
});

function emptyState(speaker: string | null, onSpeaker = async () => true, onPick: (s: string) => void = () => {}, disabled = false) {
  return render(<div data-side="blackshard"><EmptyState profileId="p" name="Ada" initial="A" memoryReady disabled={disabled} speaker={speaker} onSpeaker={onSpeaker} onPick={onPick} /></div>).container;
}

const engram = (s: string) => s.replaceAll("your digital clone", "your engram").replaceAll("dijital ikizin", "engramın");

describe("the starters and the speaker field of an empty chat are BlackShard's", () => {
  it("the starters, clicked and disabled", () => {
    const picked: string[] = [];
    const items = [...blackshardWords.chat.page.suggestions];
    const theirs = emptyState(null, undefined, (s) => picked.push(`b:${s}`)).querySelector(".mt-8.grid")!;
    const ours = render(<Suggestions items={items} onPick={(s) => picked.push(`w:${s}`)} />).container.firstElementChild!;
    same(ours, theirs);
    fireEvent.click(theirs.querySelectorAll("button")[1]);
    fireEvent.click(ours.querySelectorAll("button")[1]);
    expect(picked).toEqual([`b:${items[1]}`, `w:${items[1]}`]);
    document.body.innerHTML = "";
    const off = emptyState(null, undefined, undefined, true).querySelector(".mt-8.grid")!;
    same(render(<Suggestions items={items} disabled onPick={() => {}} />).container.firstElementChild!, off);
  });

  for (const lang of ["en", "tr"] as const) {
    it(`the speaker field, empty and named, in ${lang === "en" ? "English" : "Turkish"}`, () => {
      setDeviceLanguage(lang);
      for (const speaker of [null, "Deniz"]) {
        const theirs = emptyState(speaker).querySelector("form")!;
        const ours = render(
          <LangContext.Provider value={lang}>
            <SpeakerField speaker={speaker} onSave={async () => true} className="mt-6" />
          </LangContext.Provider>,
        ).container.firstElementChild!;
        same(ours, theirs, engram);
        document.body.innerHTML = "";
      }
    });
  }

  it("the speaker field saves a cleaned name on Enter, once, and Escape puts it back", async () => {
    const saved: (string | null)[] = [];
    const theirs = emptyState(null, async (n: string | null) => (saved.push(`b:${n}`), true)).querySelector("form")!;
    const ours = render(
      <LangContext.Provider value="en">
        <SpeakerField speaker={null} onSave={async (n) => (saved.push(`w:${n}`), true)} className="mt-6" />
      </LangContext.Provider>,
    ).container.querySelector("form")!;
    for (const form of [theirs, ours]) {
      const input = form.querySelector("input")!;
      expect(input.getAttribute("placeholder")).toBe(UI.en.speaker.placeholder);
      fireEvent.change(input, { target: { value: "  Deniz   Kaya " } });
      await act(async () => {
        fireEvent.submit(form);
      });
      await act(async () => {
        fireEvent.blur(input);
      });
      fireEvent.change(input, { target: { value: "Başka" } });
      fireEvent.keyDown(input, { key: "Escape" });
      expect(input.value).toBe("Deniz Kaya");
    }
    expect(saved).toEqual(["b:Deniz Kaya", "w:Deniz Kaya"]);
  });
});
