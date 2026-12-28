import { describe, expect, it } from "vitest";

import { messagesFor, setDeviceLanguage } from "@/i18n";
import { t as worldT, setLanguage } from "../../src/ui/chat/blackshard/i18n";

const WORLD_WORDING: Record<string, string> = {
  "trace.doneCollective": "World calls the Collective's people engrams, so a run of Collective steps reads as looking through engrams.",
  "trace.collectiveSteps": "The same: World counts Collective steps as engram steps.",
  "trace.recalling": "World says what the engram does in its own words while the answer is still coming.",
  "trace.researching": "The same, for a step World has no live title for.",
  "toolCard.kinds.contact": "A Collective contact is an engram contact in World.",
  "toolCard.artifactWrote": "World's strings use typographic quotes, never guillemets (the quotes rule in World's audit).",
};

const SAMPLES: unknown[][] = [[1], [3], [1200], ["Ayşe"], [2, "iki"], ["Ayşe", "Fener"]];

function leaves(value: unknown, path: string, out: Map<string, unknown>) {
  if (typeof value === "function" || typeof value === "string") out.set(path, value);
  else if (value && typeof value === "object" && !Array.isArray(value)) for (const [k, v] of Object.entries(value)) leaves(v, path ? `${path}.${k}` : k, out);
  else if (Array.isArray(value)) out.set(path, value);
}

function call(value: unknown, args: unknown[]): string {
  try {
    return String((value as (...a: unknown[]) => unknown)(...args));
  } catch {
    return "!";
  }
}

function differs(theirs: unknown, ours: unknown): boolean {
  if (typeof theirs !== "function" || typeof ours !== "function") return JSON.stringify(theirs) !== JSON.stringify(ours);
  return SAMPLES.some((args) => {
    const want = call(theirs, args);
    return !/NaN|!/.test(want) && want !== call(ours, args);
  });
}

function said(value: unknown): string {
  return typeof value === "function" ? SAMPLES.map((a) => call(value, a)).join(" | ") : JSON.stringify(value);
}

describe("World's tool step words are BlackShard's, apart from the listed World vocabulary", () => {
  for (const lang of ["en", "tr"] as const) {
    it(lang, () => {
      setLanguage(lang);
      setDeviceLanguage(lang);
      const bs = messagesFor(lang).chat;
      const theirs = new Map<string, unknown>();
      const ours = new Map<string, unknown>();
      for (const group of ["toolCard", "trace", "toolTitles"] as const) {
        leaves(bs[group], group, theirs);
        leaves(worldT.chat[group], group, ours);
      }
      const missing = [...theirs.keys()].filter((k) => !ours.has(k));
      expect(missing).toEqual([]);
      const differ = [...theirs.keys()].filter((k) => !(k in WORLD_WORDING) && !k.startsWith("trace.live.") && differs(theirs.get(k), ours.get(k)));
      expect(differ.map((k) => `${k}: BlackShard ${said(theirs.get(k))} / World ${said(ours.get(k))}`)).toEqual([]);
      setLanguage("en");
      setDeviceLanguage("en");
    });
  }
});
