export const TERMS: Record<"tr" | "en", [RegExp, string][]> = {
  en: [[/\byour clone\b/g, "your engram"], [/\bYour clone\b/g, "Your engram"], [/\byour agent\b/g, "your engram"], [/\bYour agent\b/g, "Your engram"], [/\bthe agent\b/g, "the engram"]],
  tr: [[/\bklonunun\b/g, "engramının"], [/\bKlonunun\b/g, "Engramının"], [/\bklonundan\b/g, "engramından"], [/\bKlonundan\b/g, "Engramından"], [/\bklonun\b/g, "engramın"], [/\bKlonun\b/g, "Engramın"], [/\bajan\b/g, "engram"], [/\bAjan\b/g, "Engram"]],
};

export const inWorld = (text: string, lang: "tr" | "en"): string => TERMS[lang].reduce((s, [from, to]) => s.replace(from, to), text);
