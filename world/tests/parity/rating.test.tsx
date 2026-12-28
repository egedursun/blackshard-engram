import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { messagesFor, setDeviceLanguage } from "@/i18n";
import type { TalkMessage as BlackshardMessage } from "@/lib/api";
import { RatingPicker as BlackshardPicker, RatingStrip as BlackshardStrip, rateable as blackshardRateable } from "@/components/chat/collective/rating";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { CollectiveApiContext, CollectiveError, type CollectiveApi, type TalkMessage } from "../../src/ui/chat/collective/api";
import { RatingPicker, RatingStrip, rateable } from "../../src/ui/chat/collective/rating";
import { COLLECTIVE_WORDS } from "../../src/ui/chat/collective/words";
import { answers, asked, resetAnswers } from "./blackshard-api";
import { shape } from "./side";

const NOW = Date.now();

function reply(over: Partial<TalkMessage> = {}): TalkMessage {
  return {
    id: "m1".repeat(16),
    direction: "out",
    peer: "00".repeat(16),
    conversation: "c1".repeat(16),
    sessionId: "s1".repeat(16),
    chatMessage: "x1".repeat(16),
    specters: ["expert"],
    priceMicro: 0,
    heldMicro: 0,
    chargedMicro: null,
    state: "answered",
    reason: null,
    createdAt: NOW - 60_000,
    updatedAt: NOW,
    rating: null,
    ratingState: null,
    ratingBy: null,
    ratingUntil: NOW + 86_400_000,
    ...over,
  };
}

const ignore = (name: string) => name.startsWith("data-");

function fake(over: Partial<CollectiveApi> = {}): CollectiveApi & { calls: string[] } {
  const calls: string[] = [];
  const no = async () => {
    throw new Error("not in this test");
  };
  return {
    calls,
    state: no,
    accept: no,
    decline: no,
    rate: async (_c, m, score) => {
      calls.push(`rate ${m} ${score}`);
      return reply({ rating: score, ratingBy: "owner", ratingState: "sent" });
    },
    cancel: no,
    letters: no,
    report: no,
    block: no,
    rooms: no,
    ...over,
  };
}

function language(lang: Lang) {
  setDeviceLanguage(lang);
  setLanguage(lang);
}

afterEach(() => {
  cleanup();
  resetAnswers();
  language("en");
});

function mount(node: ReactElement, lang: Lang, api: CollectiveApi = fake()) {
  return render(
    <LangContext.Provider value={lang}>
      <CollectiveApiContext.Provider value={api}>
        <div data-side>{node}</div>
      </CollectiveApiContext.Provider>
    </LangContext.Provider>,
  );
}

function shown(view: ReturnType<typeof render>): string {
  return shape(view.container.querySelector("[data-side]")!.firstElementChild!, ignore).join("\n");
}

async function same(theirs: ReactElement, mine: ReactElement, lang: Lang = "en", api?: CollectiveApi) {
  language(lang);
  const b = mount(theirs, lang);
  await act(async () => {});
  const a = shown(b);
  b.unmount();
  const w = mount(mine, lang, api);
  await act(async () => {});
  const c = shown(w);
  w.unmount();
  expect(inBlackshardWords(c, lang)).toBe(a);
}

const as = (m: TalkMessage) => m as BlackshardMessage;

const WORLD_WORDING: Record<string, string> = {
  agent: "World calls the person's agent their engram.",
  clone: "World calls the person's clone their engram.",
  stripAgent: "World calls the person's agent their engram.",
};

function inBlackshardWords(text: string, lang: Lang): string {
  const theirs = (messagesFor(lang) as unknown as { chat: { talk: { rating: Record<string, unknown> } } }).chat.talk.rating;
  const ours = COLLECTIVE_WORDS[lang].talk.rating as Record<string, unknown>;
  const pairs = Object.keys(WORLD_WORDING).flatMap((k) => (typeof ours[k] === "function" ? [1, 2, 3, 4, 5].map((n) => [(ours[k] as (n: number) => string)(n), (theirs[k] as (n: number) => string)(n)]) : [[String(ours[k]), String(theirs[k])]]));
  return pairs.sort((x, y) => y[0].length - x[0].length).reduce((out, [a, b]) => out.split(a).join(b), text);
}

const STATES: [string, Partial<TalkMessage>][] = [
  ["not rated yet", {}],
  ["rated by you, sent", { rating: 4, ratingBy: "owner", ratingState: "sent" }],
  ["rated by your engram", { rating: 3, ratingBy: "agent", ratingState: "sent" }],
  ["rated by your clone", { rating: 5, ratingBy: "clone", ratingState: "sent" }],
  ["waiting to be sent", { rating: 2, ratingBy: "owner", ratingState: "pending" }],
  ["refused", { rating: 2, ratingBy: "owner", ratingState: "refused" }],
  ["closed", { rating: 4, ratingBy: "owner", ratingState: "closed" }],
  ["past its window", { rating: 4, ratingBy: "owner", ratingState: "sent", ratingUntil: NOW - 1000 }],
];

describe("the rating picker under a reply looks the same in World's chat as in BlackShard's", () => {
  for (const lang of ["tr", "en"] as const)
    for (const [name, over] of STATES) {
      it(`${name}, as the caller (${lang})`, () => same(<BlackshardPicker message={as(reply(over))} side="caller" />, <RatingPicker chat="c" message={reply(over)} />, lang));
      it(`${name}, as the provider (${lang})`, () => same(<BlackshardPicker message={as(reply(over))} side="provider" />, <RatingPicker chat="c" message={reply(over)} side="provider" />, lang));
      it(`${name}, as the strip (${lang})`, () => same(<BlackshardStrip message={as(reply(over))} />, <RatingStrip chat="c" message={reply(over)} />, lang));
    }

  it("only an answered, spoken reply can be rated, on both sides", () => {
    for (const over of [{}, { state: "dropped" as const }, { state: "processing" as const }, { reason: "silent" }]) expect(rateable(reply(over))).toBe(blackshardRateable(as(reply(over))));
    expect(rateable(null)).toBe(blackshardRateable(null));
  });
});

describe("rating works the same", () => {
  it("hovering lights the same stars", async () => {
    language("en");
    const b = mount(<BlackshardPicker message={as(reply())} side="caller" />, "en");
    await act(async () => fireEvent.mouseEnter(screen.getByRole("button", { name: "3 of 5" })));
    const theirs = shown(b);
    b.unmount();
    const w = mount(<RatingPicker chat="c" message={reply()} />, "en");
    await act(async () => fireEvent.mouseEnter(screen.getByRole("button", { name: "3 of 5" })));
    const mine = shown(w);
    w.unmount();
    expect(mine).toBe(theirs);
  });

  it("a pick sends the score once and the picker then reads as yours", async () => {
    answers.collectiveRate = async (id, score) => as(reply({ id: id as string, rating: score as number, ratingBy: "owner", ratingState: "sent" }));
    language("en");
    const b = mount(<BlackshardPicker message={as(reply())} side="caller" />, "en");
    const star = screen.getByRole("button", { name: "4 of 5" });
    await act(async () => fireEvent.click(star));
    await act(async () => fireEvent.click(star));
    await act(async () => fireEvent.mouseLeave(screen.getByRole("group")));
    const theirs = shown(b);
    b.unmount();
    expect(asked.filter((a) => a.name === "collectiveRate").map((a) => a.args)).toEqual([["m1".repeat(16), 4]]);
    const api = fake();
    const w = mount(<RatingPicker chat="c" message={reply()} />, "en", api);
    const mine = screen.getByRole("button", { name: "4 of 5" });
    await act(async () => fireEvent.click(mine));
    await act(async () => fireEvent.click(mine));
    await act(async () => fireEvent.mouseLeave(screen.getByRole("group")));
    const after = shown(w);
    w.unmount();
    expect(api.calls).toEqual([`rate ${"m1".repeat(16)} 4`]);
    expect(after).toContain("Your rating");
    expect(after).toBe(theirs);
  });

  it("the same score again sends nothing", async () => {
    const api = fake();
    mount(<RatingPicker chat="c" message={reply({ rating: 4, ratingBy: "owner", ratingState: "sent" })} />, "en", api);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "4 of 5" })));
    expect(api.calls).toEqual([]);
  });

  it("while it's sending, the stars wait and say so", async () => {
    let done: (m: BlackshardMessage) => void = () => undefined;
    answers.collectiveRate = () => new Promise((r) => (done = r as typeof done));
    language("en");
    const b = mount(<BlackshardPicker message={as(reply())} side="caller" />, "en");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "2 of 5" })));
    const theirs = shown(b);
    await act(async () => done(as(reply({ rating: 2, ratingBy: "owner", ratingState: "sent" }))));
    b.unmount();
    let finish: (m: TalkMessage) => void = () => undefined;
    const w = mount(<RatingPicker chat="c" message={reply()} />, "en", fake({ rate: () => new Promise((r) => (finish = r)) }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "2 of 5" })));
    const mine = shown(w);
    await act(async () => finish(reply({ rating: 2, ratingBy: "owner", ratingState: "sent" })));
    w.unmount();
    expect(mine).toContain('aria-label="Loading…"');
    expect(mine).toBe(theirs);
  });

  it("a failed rating says why, the same way", async () => {
    answers.collectiveRate = async () => {
      throw new Error("Collective is unreachable");
    };
    language("en");
    const b = mount(<BlackshardPicker message={as(reply())} side="caller" />, "en");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "5 of 5" })));
    await act(async () => fireEvent.mouseLeave(screen.getByRole("group")));
    const theirs = shown(b);
    b.unmount();
    const w = mount(
      <RatingPicker chat="c" message={reply()} />,
      "en",
      fake({
        rate: async () => {
          throw new CollectiveError(503, null, "Collective is unreachable");
        },
      }),
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "5 of 5" })));
    await act(async () => fireEvent.mouseLeave(screen.getByRole("group")));
    const mine = shown(w);
    w.unmount();
    expect(mine).toContain("Collective is unreachable");
    expect(mine).toBe(theirs);
  });
});


function said(value: unknown): string {
  if (typeof value === "string") return value;
  return [[1], [4], ["x"]].map((args) => String((value as (...a: unknown[]) => unknown)(...args))).join(" | ");
}

describe("World's rating words are BlackShard's", () => {
  for (const lang of ["tr", "en"] as const)
    it(`in ${lang === "tr" ? "Turkish" : "English"}`, () => {
      const theirs = (messagesFor(lang) as unknown as { chat: { talk: { rating: Record<string, unknown> } } }).chat.talk.rating;
      const ours = COLLECTIVE_WORDS[lang].talk.rating as Record<string, unknown>;
      const wrong = Object.entries(theirs)
        .filter(([k]) => !(k in WORLD_WORDING))
        .filter(([k, v]) => !(k in ours) || said(ours[k]) !== said(v))
        .map(([k, v]) => `${k}: ${k in ours ? said(ours[k]) : "missing"} ≠ ${said(v)}`);
      expect(wrong).toEqual([]);
      expect(Object.keys(ours).sort()).toEqual(Object.keys(theirs).sort());
    });
});
