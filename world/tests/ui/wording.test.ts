import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { STRINGS } from "../../src/panel/strings";
import { COLLECTIVE_WORDS } from "../../src/ui/chat/collective/words";
import { inWorld, WORLD_ONLY } from "../collective-terms";
import { EXEMPT, posixRelative } from "../posix-path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|html)$/.test(name) ? [p] : [];
  });
}

describe("World speaks of its agent, not of BlackShard's digital twin", () => {
  it("never says digital twin or digital clone in the screen's strings, in either language", () => {
    const found = [...files(join(root, "src")), join(root, "index.html")].filter((f) => posixRelative(root, f) !== EXEMPT.collectiveWords).flatMap((f) =>
      (readFileSync(f, "utf8").match(/dijital ikiz\w*|(?<![\p{L}])ikiz\w*|digital (twin|clone)s?|\b(the|your) clone\b/giu) ?? []).map((m) => `${posixRelative(root, f)}: ${m}`),
    );
    expect(found).toEqual([]);
  });
});

const SHARED_WITH_BLACKSHARD = [join(root, "src", "ui", "chat", "collective", "words.ts")];

// A World-only Collective string (WORLD_ONLY, kept exact by collective-words.test.ts) has no BlackShard string to match,
// so the word-for-word check passes it by; the never-ajan, never-klon check below still reads it.
function worldOnly(lang: "tr" | "en"): (text: string) => boolean {
  const values = WORLD_ONLY.map((path) => path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], COLLECTIVE_WORDS[lang]));
  expect(values.every((v) => typeof v === "string" || typeof v === "function"), "every WORLD_ONLY path names a string").toBe(true);
  return (text) => values.some((v) => (typeof v === "string" ? v === text : String(v).includes(`\`${text}\``)));
}

describe("World calls its character the engram everywhere", () => {
  it("never says ajan, the agent or your agent in World's own strings, in either language", () => {
    const found = [...files(join(root, "src")), join(root, "index.html"), join(root, "desktop", "src", "words.rs")].flatMap((f) =>
      (readFileSync(f, "utf8").match(/(?<![\p{L}])ajan\p{L}*|\b(the|your) agent('s)?\b|\bagent's note\b/giu) ?? []).map((m) => `${posixRelative(root, f)}: ${m}`),
    );
    expect(found).toEqual([]);
  });

  it("never calls the engram an agent or a clone in English, in the screen, the Collective words or the desktop app's notices", () => {
    const literal = /"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
    const sources = [...files(join(root, "src")), join(root, "index.html"), join(root, "desktop", "src", "words.rs")];
    const found = sources.flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(literal)].map((m) => m[1] ?? m[2]).filter((text) => inWorld(text, "en") !== text).map((text) => `${posixRelative(root, f)}: ${text}`),
    );
    expect(found).toEqual([]);
    expect(inWorld("The caller's agent accepted", "en")).toBe("The caller's engram accepted");
    expect(inWorld("Your clone gave 4; the agent wrote", "en")).toBe("Your engram gave 4; the engram wrote");
    expect(inWorld("Answers in the voice clone, a body clone and the agents' list", "en")).toBe("Answers in the voice clone, a body clone and the agents' list");
  });
});

describe("World uses BlackShard's words for the same things", () => {
  it("says Etkinlik as BlackShard does, never Aktivite, anywhere in the screen's strings", () => {
    const found = [...files(join(root, "src")), join(root, "index.html")].flatMap((f) => (readFileSync(f, "utf8").match(/aktivite\p{L}*/giu) ?? []).map((m) => `${posixRelative(root, f)}: ${m}`));
    expect(found).toEqual([]);
  });

  it("labels the chat delete confirm exactly as BlackShard's chat delete dialog does", () => {
    const common = (lang: string) => readFileSync(join(root, "..", "src", "i18n", "locales", lang, "common.ts"), "utf8");
    const label = (lang: string, key: string) => common(lang).match(new RegExp(`^  ${key}: "([^"]+)"`, "m"))?.[1];
    expect({ tr: label("tr", "delete"), en: label("en", "delete") }).toEqual(STRINGS.remove);
    expect({ tr: label("tr", "cancel"), en: label("en", "cancel") }).toEqual(STRINGS.cancel);
  });
});

describe("World's Collective words stay word for word with BlackShard's", () => {
  it("every Collective string that names the clone is BlackShard's own string, with the clone called the engram, in both languages", () => {
    const source = readFileSync(SHARED_WITH_BLACKSHARD[0], "utf8");
    const half = { en: source.slice(source.indexOf("const en = {"), source.indexOf("const tr: typeof en = {")), tr: source.slice(source.indexOf("const tr: typeof en = {"), source.indexOf("export const COLLECTIVE_WORDS")) };
    const locales = (lang: "tr" | "en") => {
      const dir = join(root, "..", "src", "i18n", "locales", lang);
      const text = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
      return inWorld(text, lang);
    };
    for (const lang of ["tr", "en"] as const) {
      const theirs = locales(lang);
      const strings = [...half[lang].matchAll(/"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2]);
      const named = strings.filter((l) => /engram|ajan|agent|klon|clone/i.test(l));
      expect(named.length, lang).toBeGreaterThan(5);
      const own = worldOnly(lang);
      expect(named.filter((l) => !theirs.includes(l) && !own(l)), lang).toEqual([]);
      expect(strings.filter((l) => /(?<![\p{L}])(ajan|klon)|\b(the|your) (agent|clone)\b/iu.test(l)), lang).toEqual([]);
    }
  });
});
