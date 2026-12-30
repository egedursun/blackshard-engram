export const TERMS: Record<"tr" | "en", [RegExp, string][]> = {
  en: [[/\b([Yy]our|[Tt]he|[Ii]ts|[Tt]heir) (agent|clone)\b/g, "$1 engram"], [/(?<=[\p{L}]'s )(agent|clone)\b/gu, "engram"]],
  tr: [[/\bklonunun\b/g, "engramının"], [/\bKlonunun\b/g, "Engramının"], [/\bklonundan\b/g, "engramından"], [/\bKlonundan\b/g, "Engramından"], [/\bklonun\b/g, "engramın"], [/\bKlonun\b/g, "Engramın"], [/\bajan\b/g, "engram"], [/\bAjan\b/g, "Engram"]],
};

export const inWorld = (text: string, lang: "tr" | "en"): string => TERMS[lang].reduce((s, [from, to]) => s.replace(from, to), text);

// The Collective strings World has and BlackShard has not, by their path in COLLECTIVE_WORDS. collective-words.test.ts
// fails when a string has no BlackShard home and is not listed here, or is listed and has one, so the list is exact;
// tests/ui/wording.test.ts reads the same list, so neither check takes these strings for BlackShard's.
export const WORLD_ONLY = ["world.emptyAgents", "world.reply", "world.typed", "world.decided.accepted", "world.decided.declined", "world.notice", "world.files", "world.fileNote", "world.waitingApproval", "world.payLimit.where"];
