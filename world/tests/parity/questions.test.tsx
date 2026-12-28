import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { AskedCard as BlackshardAsked, QuestionBar as BlackshardBar } from "@/components/chat/question-bar";
import type { ChatQuestion, ChatToolBlock } from "@/lib/api";
import { AskedCard } from "../../src/ui/chat/asked-card";
import { QuestionBar, type AskedQuestion } from "../../src/ui/chat/question-bar";
import { LangContext } from "../../src/ui/i18n";
import { shape } from "./side";

const ignore = (name: string, el: Element) => name.startsWith("data-") || (el.getAttribute("role") === "dialog" && name === "aria-labelledby") || (el.matches("[data-question-title]") && name === "id");

type Item = { question: string; header: string | null; options: { label: string; description: string | null; preview: string | null }[]; multi: boolean };

const tea: Item = { question: "Çay mı kahve mi?", header: "İçecek", options: [{ label: "Çay", description: "Demli", preview: null }, { label: "Kahve", description: null, preview: null }], multi: false };
const sides: Item = { question: "Yanına ne olsun?", header: "Yanında", options: [{ label: "Simit", description: null, preview: null }, { label: "Peynir", description: "Beyaz", preview: null }, { label: "Zeytin", description: null, preview: null }], multi: true };

const theirs = (items: Item[]): ChatQuestion => ({ id: "q1", sessionId: "s1", questions: items.map((i) => ({ question: i.question, header: i.header, options: i.options, multiSelect: i.multi })) }) as unknown as ChatQuestion;
const ours = (items: Item[]): AskedQuestion => ({ id: "q1", questions: items.map((i) => ({ question: i.question, header: i.header, options: i.options, multi_select: i.multi })) });

type Sent = { side: string; answer: unknown }[];

function both(items: Item[], waiting = 1, fail: string | null = null) {
  const sent: Sent = [];
  const b = render(<div data-side="blackshard"><BlackshardBar question={theirs(items)} waiting={waiting} name="Ada" onAnswer={async (_, answer) => {
    sent.push({ side: "b", answer });
    if (fail) throw new Error(fail);
    return true;
  }} /></div>).container.firstElementChild!.firstElementChild!;
  const w = render(<LangContext.Provider value="en"><div data-side="world"><QuestionBar question={ours(items)} waiting={waiting} name="Ada" onAnswer={async (_, answer) => {
    sent.push({ side: "w", answer });
    return fail;
  }} /></div></LangContext.Provider>).container.firstElementChild!.firstElementChild!;
  return { b, w, sent };
}

const same = (b: Element, w: Element) => expect(shape(w, ignore).join("\n")).toBe(shape(b, ignore).join("\n"));

async function onBoth(pair: { b: Element; w: Element }, act_: (root: Element) => void) {
  await act(async () => {
    act_(pair.b);
    act_(pair.w);
  });
}

const optionNamed = (root: Element, label: string) => [...root.querySelectorAll('[role="radio"], [role="checkbox"]')].find((o) => o.textContent?.startsWith(label))!;

afterEach(() => {
  setDeviceLanguage("en");
  document.body.innerHTML = "";
});

describe("the question bar looks and behaves the same in World's chat as in BlackShard's", () => {
  it("one question: picking a choice sends it at once", async () => {
    const pair = both([tea]);
    same(pair.b, pair.w);
    await onBoth(pair, (root) => fireEvent.click(optionNamed(root, "Çay")));
    expect(pair.sent).toEqual([
      { side: "b", answer: { answers: [{ choices: ["Çay"], other: null }] } },
      { side: "w", answer: { answers: [{ choices: ["Çay"], other: null }] } },
    ]);
    same(pair.b, pair.w);
  });

  it("one question with several waiting, answered in the user's own words", async () => {
    const pair = both([tea], 3);
    same(pair.b, pair.w);
    await onBoth(pair, (root) => fireEvent.change(root.querySelector("input")!, { target: { value: "Ihlamur" } }));
    same(pair.b, pair.w);
    await onBoth(pair, (root) => fireEvent.submit(root.querySelector("form")!));
    expect(pair.sent.map((s) => s.answer)).toEqual([{ answers: [{ choices: [], other: "Ihlamur" }] }, { answers: [{ choices: [], other: "Ihlamur" }] }]);
  });

  it("several questions: tabs, many choices, review and send", async () => {
    const pair = both([tea, sides]);
    same(pair.b, pair.w);
    await onBoth(pair, (root) => fireEvent.click(optionNamed(root, "Kahve")));
    same(pair.b, pair.w);
    await onBoth(pair, (root) => fireEvent.click(optionNamed(root, "Simit")));
    await onBoth(pair, (root) => fireEvent.click(optionNamed(root, "Zeytin")));
    same(pair.b, pair.w);
    await onBoth(pair, (root) => fireEvent.submit(root.querySelector("form")!));
    same(pair.b, pair.w);
    await onBoth(pair, (root) => fireEvent.submit(root.querySelector("form")!));
    expect(pair.sent.map((s) => s.answer)).toEqual([
      { answers: [{ choices: ["Kahve"], other: null }, { choices: ["Simit", "Zeytin"], other: null }] },
      { answers: [{ choices: ["Kahve"], other: null }, { choices: ["Simit", "Zeytin"], other: null }] },
    ]);
    same(pair.b, pair.w);
  });

  it("the arrow keys move between question tabs and the back button steps back", async () => {
    const pair = both([tea, sides]);
    await onBoth(pair, (root) => fireEvent.keyDown(root.querySelector('[role="tablist"]')!, { key: "ArrowRight" }));
    same(pair.b, pair.w);
    expect(pair.w.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toContain("Yanında");
    await onBoth(pair, (root) => fireEvent.click(root.querySelector('button[aria-label="Back"]')!));
    same(pair.b, pair.w);
  });

  it("a failed send shows the error and lets the user try again", async () => {
    const pair = both([tea], 1, "The answer couldn't be sent");
    await onBoth(pair, (root) => fireEvent.click(optionNamed(root, "Çay")));
    same(pair.b, pair.w);
    expect(pair.w.querySelector('[role="alert"]')!.textContent).toBe("The answer couldn't be sent");
    expect(pair.w.querySelector('[role="radio"]')!.hasAttribute("disabled")).toBe(false);
  });

  it("reads the same in Turkish", () => {
    setDeviceLanguage("tr");
    const b = render(<div><BlackshardBar question={theirs([tea, sides])} waiting={2} name="Ada" onAnswer={async () => true} /></div>).container.firstElementChild!.firstElementChild!;
    const w = render(<LangContext.Provider value="tr"><div><QuestionBar question={ours([tea, sides])} waiting={2} name="Ada" onAnswer={async () => null} /></div></LangContext.Provider>).container.firstElementChild!.firstElementChild!;
    same(b, w);
  });
});

const block = (status: string, input: unknown, result: unknown): ChatToolBlock => ({ type: "tool", id: "t1", name: "ask_user", status, input, result: result === null ? null : JSON.stringify(result) }) as unknown as ChatToolBlock;
const step = (status: string, input: unknown, result: unknown) => ({ name: "ask_user", status, input: JSON.stringify(input), result: result === null ? null : JSON.stringify(result) });

describe("the asked card looks the same in World's chat as in BlackShard's", () => {
  const asked = { questions: [{ question: "Çay mı kahve mi?" }, { question: "Şekerli mi?" }] };
  for (const [label, status, result] of [
    ["answered in part", "done", { answers: [{ question: "Çay mı kahve mi?", answer: "Çay, demli" }] }],
    ["cut off before an answer", "cancelled", null],
  ] as const) {
    for (const lang of ["en", "tr"] as const) {
      it(`${label}, in ${lang === "en" ? "English" : "Turkish"}`, () => {
        setDeviceLanguage(lang);
        const b = render(<div><BlackshardAsked block={block(status, asked, result)} /></div>).container.firstElementChild!.firstElementChild!;
        const w = render(<LangContext.Provider value={lang}><div><AskedCard step={step(status, asked, result)} /></div></LangContext.Provider>).container.firstElementChild!.firstElementChild!;
        same(b, w);
      });
    }
  }

  it("a single question asked the old way", () => {
    const b = render(<div><BlackshardAsked block={block("done", { question: "Hazır mısın?" }, { answers: [{ answer: "Evet" }] })} /></div>).container.firstElementChild!.firstElementChild!;
    const w = render(<LangContext.Provider value="en"><div><AskedCard step={step("done", { question: "Hazır mısın?" }, { answers: [{ answer: "Evet" }] })} /></div></LangContext.Provider>).container.firstElementChild!.firstElementChild!;
    same(b, w);
  });
});
