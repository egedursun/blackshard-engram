import { act, fireEvent, render, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { messagesFor, setDeviceLanguage } from "@/i18n";
import { InspectFrame as BlackshardInspect } from "@/components/chat/collective/inspect-frame";
import { SearchFrame as BlackshardSearch } from "@/components/chat/collective/search-frame";
import { SpecterArt as BlackshardArt } from "@/pages/collective/specter-art";
import { answers } from "./blackshard-api";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { InspectFrame as WorldInspect } from "../../src/ui/chat/engram/inspect-frame";
import { SearchFrame as WorldSearch } from "../../src/ui/chat/engram/search-frame";
import { SpecterArt as WorldArt } from "../../src/ui/chat/engram/specter-art";
import { ENGRAM_WORDS } from "../../src/ui/chat/engram/words";
import { LangContext } from "../../src/ui/i18n";
import { shape } from "./side";

type Lang = "en" | "tr";

const ignore = (name: string, el: Element) => name.startsWith("data-") || (el.tagName === "IMG" && name === "src") || (el.closest("svg") !== null && (name === "id" || name === "aria-labelledby"));

function unwrap(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const md of [...copy.querySelectorAll("[data-markdown]")]) md.replaceWith(...md.childNodes);
  return copy;
}

function withoutTalk(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const b of [...copy.querySelectorAll("button")]) if (/^(Talk in person|Bizzat konuş)$/.test(b.textContent ?? "")) b.remove();
  return copy;
}

function sides(lang: Lang, theirs: ReactElement, ours: ReactElement) {
  const b = render(<div data-side="blackshard">{theirs}</div>);
  const w = render(
    <LangContext.Provider value={lang}>
      <div data-side="world">{ours}</div>
    </LangContext.Provider>,
  );
  return {
    b: () => b.container.querySelector("[data-side]")!.firstElementChild as HTMLElement,
    w: () => w.container.querySelector("[data-side]")!.firstElementChild as HTMLElement,
    bView: b,
    wView: w,
  };
}

const tokens = (lines: string[]) => lines.map((l) => l.replace(/url\(#[^)]*\)/g, "url()").replace(/var\(--art-([0-9a-f]{6})\)/g, "#$1").replace(/"#fff"/g, '"#ffffff"'));

function same(world: Element, blackshard: Element) {
  expect(tokens(shape(unwrap(world), ignore)).join("\n")).toBe(tokens(shape(withoutTalk(blackshard), ignore)).join("\n"));
}

function useLang(lang: Lang) {
  setDeviceLanguage(lang);
  setLanguage(lang);
}

const prestige = { score: 4.3, raters: 12 };

const person = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `p${String(i).padStart(2, "0")}aaaaaaaaaaaaaaaaaaaaaaaaaaaa`,
  name: ["Ayşe Demir", "Mehmet Yılmaz", "Zeynep Kaya", "Ali Can", "Deniz Ak"][i % 5],
  prestige: i % 2 ? "new" : prestige,
  specters: i % 3 === 0 ? [{ id: `s${i}`, kind: "expert", name: null }] : [`legacy`, { id: `c${i}`, kind: "custom", name: "Usta Aşçı" }],
  matched_fields: [{ id: 1, name: "career" }, { id: 2, name: "cooking" }],
  card_quotes: i === 2 ? [] : [{ field: "career", text: "Ten years as a chef in İstanbul, then a bakery of her own." }, { field: "description", text: "Cooks for friends every Sunday." }],
  criteria_met: 1,
  ...extra,
});

const searchView = (n: number, more: Record<string, unknown> = {}) => ({ total: 1234, partial: false, criteria: 2, page: 0, pages: 1, people: Array.from({ length: n }, (_, i) => person(i)), ...more });

const searchInput = { criteria: ["chef İstanbul", "\"bakery\" OR pastry"], rank: [{ text: "warm", weight: 2 }], online: true };

function searchSteps(status: string, result: unknown) {
  const text = result === null ? null : JSON.stringify(result);
  return {
    theirs: <BlackshardSearch block={{ type: "tool", id: "t1", name: "engram_search", input: searchInput, result: text, status } as never} />,
    ours: <WorldSearch step={{ name: "engram_search", status, input: JSON.stringify(searchInput), result: text }} />,
  };
}

const specter = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind,
  name: kind === "custom" ? "Usta Aşçı" : null,
  price_per_reply_credits: kind === "legacy" ? 0 : 2.5,
  model: kind === "probe" ? null : "claude-sonnet",
  workspace: kind === "expert",
  prestige: kind === "bond" ? "new" : prestige,
  online: kind !== "probe",
  description: kind === "custom" ? "Answers about recipes and the kitchen." : null,
  card_sections: [{ title: "Career", words: 120 }, { title: "Kitchen", words: 80 }],
  card_words: 200,
  ...extra,
});

const inspectPeople = {
  people: [
    { id: "p00aaaaaaaaaaaaaaaaaaaaaaaaaaaa", found: true, name: "Ayşe Demir", specters: [specter("s1", "expert", { card: "## Career\nHead chef." }), specter("s2", "custom", { card: "## Career\nChef.\n\n## Kitchen\n- bread\n- soup" }), specter("s3", "legacy", { card: "## Life\nİzmir." })] },
    { id: "p01aaaaaaaaaaaaaaaaaaaaaaaaaaaa", found: true, name: "Mehmet Yılmaz", specters: [specter("s4", "bond", { card_words: 0, card_sections: [] }), specter("s5", "probe", { card: "## Basics\nCook." })] },
    { id: "p09aaaaaaaaaaaaaaaaaaaaaaaaaaaa", found: false, name: null, specters: [] },
  ],
};

function inspectSteps(status: string, result: unknown) {
  const text = result === null ? null : JSON.stringify(result);
  return {
    theirs: <BlackshardInspect block={{ type: "tool", id: "t2", name: "engram_inspect", input: { ids: [] }, result: text, status } as never} />,
    ours: <WorldInspect step={{ name: "engram_inspect", status, input: "{}", result: text }} />,
  };
}

const lookup = async (id: unknown) => {
  if (String(id).startsWith("p09aaa")) throw new Error("unknown_id");
  return { id, name: "x", photo: "data:image/jpeg;base64,AAAA" };
};

beforeAll(() => {
  answers.spectersLookup = lookup;
});

afterEach(() => useLang("en"));

async function settle() {
  await act(async () => {});
  await act(async () => {});
}

describe("World's Collective search frame looks and works as BlackShard's", () => {
  for (const lang of ["en", "tr"] as const) {
    describe(lang, () => {
      beforeEach(() => useLang(lang));

      it("a finished search with more people than it shows, then shown in full and folded again", async () => {
        const s = searchSteps("done", searchView(5));
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        same(v.w(), v.b());
        await act(async () => {
          fireEvent.click(within(v.b()).getByRole("button", { expanded: false }));
          fireEvent.click(within(v.w()).getByRole("button", { expanded: false }));
        });
        same(v.w(), v.b());
        expect(v.w().querySelectorAll("li")).toHaveLength(5);
        await act(async () => {
          fireEvent.click(within(v.b()).getByRole("button", { expanded: true }));
          fireEvent.click(within(v.w()).getByRole("button", { expanded: true }));
        });
        same(v.w(), v.b());
        expect(v.w().querySelectorAll("li")).toHaveLength(3);
      });

      it("a partial match", async () => {
        const s = searchSteps("done", searchView(2, { partial: true }));
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        same(v.w(), v.b());
      });

      it("nobody found", async () => {
        const s = searchSteps("done", searchView(0, { total: 0 }));
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        same(v.w(), v.b());
      });

      it("a search still running", async () => {
        const s = searchSteps("running", null);
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        same(v.w(), v.b());
      });

      it("a failed or empty step shows nothing", async () => {
        const s = searchSteps("done", { error: "x" });
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        expect(v.bView.container.querySelector("[data-side]")!.childElementCount).toBe(0);
        expect(v.wView.container.querySelector("[data-side]")!.childElementCount).toBe(0);
      });
    });
  }

  it("types the query out while the search runs, as BlackShard does", async () => {
    vi.useFakeTimers();
    try {
      const running = searchSteps("running", null);
      const v = sides("en", running.theirs, running.ours);
      same(v.w(), v.b());
      const done = searchSteps("done", searchView(1));
      v.bView.rerender(<div data-side="blackshard">{done.theirs}</div>);
      v.wView.rerender(
        <LangContext.Provider value="en">
          <div data-side="world">{done.ours}</div>
        </LangContext.Provider>,
      );
      await act(async () => {
        vi.advanceTimersByTime(140);
      });
      same(v.w(), v.b());
      expect(v.w().querySelector("ul")).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      same(v.w(), v.b());
      expect(v.w().querySelectorAll("li")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("copies a person's id the same way", async () => {
    const writes: string[] = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void writes.push(t) } });
    const s = searchSteps("done", searchView(1));
    const v = sides("en", s.theirs, s.ours);
    await settle();
    const id = person(0).id;
    await act(async () => {
      fireEvent.click(within(v.b()).getByRole("button", { name: `Copy the ID ${id}` }));
      fireEvent.click(within(v.w()).getByRole("button", { name: `Copy the ID ${id}` }));
    });
    await settle();
    expect(writes).toEqual([id, id]);
    same(v.w(), v.b());
  });

  it("a person without a photo shows the same initial tile", async () => {
    const s = searchSteps("done", searchView(1));
    const v = sides("en", s.theirs, s.ours);
    await settle();
    answers.spectersLookup = async (id: unknown) => ({ id, name: "x", photo: null });
    const fresh = searchSteps("done", { ...searchView(1), people: [person(7, { id: "p77nophotoaaaaaaaaaaaaaaaaaaaa" })] });
    const n = sides("en", fresh.theirs, fresh.ours);
    await settle();
    const img = n.w().querySelector("img");
    if (img) await act(async () => void fireEvent.error(img));
    same(n.w(), n.b());
    answers.spectersLookup = lookup;
    void v;
  });
});

describe("World's Specter inspection frame looks and works as BlackShard's", () => {
  for (const lang of ["en", "tr"] as const) {
    describe(lang, () => {
      beforeEach(() => useLang(lang));

      it("opens on the first reachable person, with specter tabs, and switches tabs by click and by arrow keys", async () => {
        const s = inspectSteps("done", inspectPeople);
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        same(v.w(), v.b());
        await act(async () => {
          fireEvent.click(within(v.b()).getAllByRole("tab")[1]);
          fireEvent.click(within(v.w()).getAllByRole("tab")[1]);
        });
        same(v.w(), v.b());
        await act(async () => {
          fireEvent.keyDown(within(v.b()).getByRole("tablist"), { key: "ArrowRight" });
          fireEvent.keyDown(within(v.w()).getByRole("tablist"), { key: "ArrowRight" });
        });
        same(v.w(), v.b());
        expect(within(v.w()).getAllByRole("tab")[2].getAttribute("aria-selected")).toBe("true");
      });

      it("reads a card and hides it again", async () => {
        const s = inspectSteps("done", inspectPeople);
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        await act(async () => {
          fireEvent.click(within(v.b()).getAllByRole("tab")[1]);
          fireEvent.click(within(v.w()).getAllByRole("tab")[1]);
        });
        const read = (el: HTMLElement) => within(el).getAllByRole("button").find((b) => b.getAttribute("aria-expanded") === "false" && !b.getAttribute("aria-label"))!;
        await act(async () => {
          fireEvent.click(read(v.b()));
          fireEvent.click(read(v.w()));
        });
        await settle();
        same(v.w(), v.b());
        expect(v.w().textContent).toContain("bread");
        const hide = (el: HTMLElement) => within(el).getAllByRole("button").find((b) => b.getAttribute("aria-expanded") === "true" && !b.getAttribute("aria-label"))!;
        await act(async () => {
          fireEvent.click(hide(v.b()));
          fireEvent.click(hide(v.w()));
        });
        same(v.w(), v.b());
      });

      it("folds the open person and opens another, whose card is empty", async () => {
        const s = inspectSteps("done", inspectPeople);
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        const toggle = (el: HTMLElement, name: string) => within(el).getByRole("button", { name });
        await act(async () => {
          fireEvent.click(toggle(v.b(), "Ayşe Demir"));
          fireEvent.click(toggle(v.w(), "Ayşe Demir"));
        });
        same(v.w(), v.b());
        await act(async () => {
          fireEvent.click(toggle(v.b(), "Mehmet Yılmaz"));
          fireEvent.click(toggle(v.w(), "Mehmet Yılmaz"));
        });
        same(v.w(), v.b());
      });

      it("while it is still looking", async () => {
        const s = inspectSteps("running", null);
        const v = sides(lang, s.theirs, s.ours);
        await settle();
        same(v.w(), v.b());
      });
    });
  }
});

describe("World's Specter art is BlackShard's", () => {
  for (const kind of ["legacy", "bond", "expert", "probe", "custom"] as const) {
    it(kind, () => {
      const v = sides("en", <BlackshardArt kind={kind} seed="p1:s1" />, <WorldArt kind={kind} seed="p1:s1" label={ENGRAM_WORDS.en.specters.art[kind]} />);
      const colours = (el: Element) => tokens(shape(el, (name) => name === "id" || name.startsWith("data-") || name === "aria-labelledby"));
      expect(colours(v.w()).join("\n")).toBe(colours(v.b()).join("\n"));
    });
  }
});

describe("World's frame words are BlackShard's, in both languages", () => {
  for (const lang of ["en", "tr"] as const) {
    it(lang, () => {
      const theirs = messagesFor(lang);
      const ours = ENGRAM_WORDS[lang];
      const call = (v: unknown): unknown => (typeof v === "function" ? (v as (...a: unknown[]) => unknown)("7", "9") : v);
      const flat = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, call(o[k])]));
      const C = theirs.chat.collective as unknown as Record<string, unknown>;
      const ourC = ours.collective as unknown as Record<string, unknown>;
      const keys = Object.keys(ourC).filter((k) => k !== "inspect" && k !== "showMore");
      expect(flat(ourC, keys)).toEqual(flat(C, keys));
      expect((ourC.showMore as (n: number) => string)(1)).toBe((C.showMore as (n: number) => string)(1));
      expect((ourC.showMore as (n: number) => string)(4)).toBe((C.showMore as (n: number) => string)(4));
      const I = C.inspect as Record<string, unknown>;
      const ourI = ours.collective.inspect as unknown as Record<string, unknown>;
      expect(flat(ourI, Object.keys(ourI).filter((k) => k !== "people"))).toEqual(flat(I, Object.keys(ourI).filter((k) => k !== "people")));
      for (const n of [1, 3]) expect((ourI.people as (n: number) => string)(n)).toBe((I.people as (n: number) => string)(n));
      expect(ours.specters.kinds).toEqual(JSON.parse(JSON.stringify(theirs.collective.specters.kinds, (k, v) => (["legacy", "bond", "expert", "probe", "custom"].includes(k) ? { name: v.name, ...(v.about ? { about: v.about } : {}) } : v))));
      expect(ours.specters.art).toEqual(theirs.collective.specters.art);
      for (const n of ["1", "2,5"]) expect(ours.credits(n)).toBe(theirs.collective.credits(n));
    });
  }
});
