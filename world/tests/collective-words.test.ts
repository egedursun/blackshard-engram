import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { COLLECTIVE_WORDS } from "../src/ui/chat/collective/words";
import { ROOM_WORDS } from "../src/ui/chat/collective/room-words";
import { formatCredits, formatDateTime } from "../src/ui/chat/collective/shared";
import { inWorld } from "./collective-terms";

type Module = Record<string, unknown>;

const from = (path: string): Promise<Module> => import(/* @vite-ignore */ fileURLToPath(new URL(`../../src/${path}`, import.meta.url)));

const [runtime, format, chatEn, chatTr, collectiveEn, collectiveTr, commonEn, commonTr, humanEn, humanTr] = await Promise.all(["i18n/runtime.ts", "lib/format.ts", "i18n/locales/en/chat.ts", "i18n/locales/tr/chat.ts", "i18n/locales/en/collective.ts", "i18n/locales/tr/collective.ts", "i18n/locales/en/common.ts", "i18n/locales/tr/common.ts", "i18n/locales/en/human.ts", "i18n/locales/tr/human.ts"].map(from));

const setCurrent = runtime.setCurrent as (lang: "tr" | "en") => void;
const blackshardCredits = format.formatCredits as (micro: number) => string;
const blackshardDateTime = format.formatDateTime as (ms: number) => string;

type Tree = { [key: string]: unknown };

const BLACKSHARD: Record<"tr" | "en", Tree> = {
  en: { chat: chatEn.chat, collective: collectiveEn.collective, common: commonEn.common, human: humanEn.human },
  tr: { chat: chatTr.chat, collective: collectiveTr.collective, common: commonTr.common, human: humanTr.human },
};

const HOME: [string, string][] = [
  ["offers.", "chat.offers."],
  ["talk.loadFailed.", "collective.loadFailed."],
  ["talk.", "chat.talk."],
  ["collective.", "chat.collective."],
  ["world.report.", "chat.talk.report."],
  ["world.blockTitle", "chat.talk.blockTitle"],
  ["world.blockBody", "chat.talk.blockBody"],
  ["world.block", "chat.talk.block"],
  ["world.unblock", "chat.talk.unblock"],
  ["world.payLimit.title", "chat.tools.payLimit.title"],
  ["world.payLimit.off", "chat.tools.payLimit.off"],
  ["world.payLimit.on", "chat.tools.payLimit.on"],
  ["world.cancel", "common.cancel"],
  ["credits", "collective.credits"],
  ["specters.kinds.", "collective.specters.kinds."],
];

const WORLD_ONLY = ["world.emptyAgents", "world.reply", "world.typed", "world.decided.accepted", "world.decided.declined", "world.notice", "world.files", "world.fileNote", "world.waitingApproval", "world.payLimit.where"];

const ROOM_HOME: [string, string][] = [
  ["frame.", "chat.talk.room.frame."],
  ["toLine", "chat.talk.room.toLine"],
  ["loadFailed.", "collective.loadFailed."],
  ["someone", "human.someoneViaCollective"],
];

const ROOM_ONLY = ["earlier"];

const WHERE: Record<string, Record<"tr" | "en", [string, string]>> = {
  "world.blockBody": { en: ["the chat settings", "BlackShard's chat settings"], tr: ["sohbet ayarlarındaki", "BlackShard'da sohbet ayarlarındaki"] },
};



const ARGS: unknown[][] = [[], [0], [1], [2], [7], [1234], ["Deniz Kaya"], ["Deniz Kaya", "3 kredi"], [1, 3], [2, 5], ["4,5", "12"]];

function leaves(tree: unknown, path = ""): [string, unknown][] {
  if (tree === null || typeof tree !== "object") return [[path, tree]];
  return Object.entries(tree as Tree).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
}

function at(tree: Tree, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => (node && typeof node === "object" ? (node as Tree)[key] : undefined), tree);
}

function said(value: unknown, lang: "tr" | "en"): string[] {
  if (typeof value !== "function") return [String(value)];
  setCurrent(lang);
  return ARGS.map((args) => {
    try {
      return String((value as (...a: unknown[]) => unknown)(...args));
    } catch (err) {
      return `threw ${String(err)}`;
    }
  });
}

function home(path: string, rules: [string, string][] = HOME): string | null {
  const rule = rules.find(([from]) => (from.endsWith(".") ? path.startsWith(from) : path === from));
  return rule ? rule[1] + path.slice(rule[0].length) : null;
}

describe("World's Collective words are BlackShard's words, word for word", () => {
  for (const lang of ["tr", "en"] as const) {
    it(`says every Collective string exactly as BlackShard does, with every number and name put in the same way, in ${lang}`, () => {
      const mine = leaves(COLLECTIVE_WORDS[lang]);
      const homeless = mine.map(([p]) => p).filter((p) => home(p) === null);
      expect(homeless.sort()).toEqual([...WORLD_ONLY].sort());
      const differ = mine
        .filter(([p]) => home(p) !== null)
        .flatMap(([p, v]) => {
          const theirs = at(BLACKSHARD[lang], home(p)!);
          if (theirs === undefined) return [`${p}: BlackShard has no ${home(p)}`];
          if (typeof theirs !== typeof v) return [`${p}: BlackShard's ${home(p)} is a ${typeof theirs}`];
          const swap = WHERE[p]?.[lang];
          const expected = said(theirs, lang).map((s) => inWorld(swap ? s.replace(swap[0], swap[1]) : s, lang));
          const got = said(v, lang);
          return got.every((s, i) => s === expected[i]) ? [] : [`${p}: ${got.find((s, i) => s !== expected[i])}`];
        });
      expect(differ).toEqual([]);
    });

    it(`says every room window string exactly as BlackShard's room window does, in ${lang}`, () => {
      const mine = leaves(ROOM_WORDS[lang]);
      expect(mine.map(([p]) => p).filter((p) => home(p, ROOM_HOME) === null).sort()).toEqual([...ROOM_ONLY].sort());
      const differ = mine
        .filter(([p]) => home(p, ROOM_HOME) !== null)
        .flatMap(([p, v]) => {
          const theirs = at(BLACKSHARD[lang], home(p, ROOM_HOME)!);
          if (theirs === undefined) return [`${p}: BlackShard has no ${home(p, ROOM_HOME)}`];
          if (typeof theirs !== typeof v) return [`${p}: BlackShard's ${home(p, ROOM_HOME)} is a ${typeof theirs}`];
          const expected = said(theirs, lang).map((s) => inWorld(s, lang));
          const got = said(v, lang);
          return got.every((s, i) => s === expected[i]) ? [] : [`${p}: ${got.find((s, i) => s !== expected[i])}`];
        });
      expect(differ).toEqual([]);
      const frame = at(BLACKSHARD[lang], "chat.talk.room.frame") as Tree;
      expect(Object.keys(ROOM_WORDS[lang].frame).sort(), "every string of BlackShard's room frame has its World twin").toEqual(Object.keys(frame).sort());
    });

    it(`names where BlackShard keeps what World points to, and that place exists in BlackShard, in ${lang}`, () => {
      for (const [path, swap] of Object.entries(WHERE)) {
        expect(String(at(BLACKSHARD[lang], home(path)!)), path).toContain(swap[lang][0]);
        expect(String(at(COLLECTIVE_WORDS[lang] as unknown as Tree, path)), path).toContain(swap[lang][1]);
      }
      const tab = String(at(BLACKSHARD[lang], "chat.settings.tabs.server"));
      expect(String(at(BLACKSHARD[lang], "chat.talk.blockBody"))).toContain(tab);
    });

    it(`writes credits and dates the way BlackShard does, in ${lang}`, () => {
      setCurrent(lang);
      for (const micro of [0, 1_000_000, 2_500_000, 1_234_560_000, 333_333]) expect(formatCredits(micro, lang), String(micro)).toBe(blackshardCredits(micro));
      const now = new Date();
      for (const ms of [new Date(now.getFullYear(), 0, 5, 9, 7).getTime(), new Date(now.getFullYear(), 11, 26, 21, 45).getTime(), new Date(2023, 4, 1, 0, 0).getTime()]) expect(formatDateTime(ms, lang), String(ms)).toBe(blackshardDateTime(ms));
    });
  }
});
