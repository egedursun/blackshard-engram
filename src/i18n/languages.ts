export const LANGUAGES = [
  { code: "tr", label: "Türkçe", locale: "tr-TR" },
  { code: "en", label: "English", locale: "en-US" },
] as const;

export type Language = (typeof LANGUAGES)[number]["code"];

export const DEFAULT_LANGUAGE: Language = "tr";

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((l) => l.code === value);
}

export function localeOf(language: Language): string {
  return LANGUAGES.find((l) => l.code === language)?.locale ?? "tr-TR";
}
