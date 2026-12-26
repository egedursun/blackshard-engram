export const TERMS: Record<"tr" | "en", [RegExp, string][]> = {
  en: [[/\b([Yy]our|[Tt]he|[Ii]ts|[Tt]heir) (agent|clone)\b/g, "$1 engram"], [/(?<=[\p{L}]'s )(agent|clone)\b/gu, "engram"]],
  tr: [[/\bklonunun\b/g, "engramının"], [/\bKlonunun\b/g, "Engramının"], [/\bklonundan\b/g, "engramından"], [/\bKlonundan\b/g, "Engramından"], [/\bklonun\b/g, "engramın"], [/\bKlonun\b/g, "Engramın"], [/\bajan\b/g, "engram"], [/\bAjan\b/g, "Engram"]],
};

export const inWorld = (text: string, lang: "tr" | "en"): string => TERMS[lang].reduce((s, [from, to]) => s.replace(from, to), text);
