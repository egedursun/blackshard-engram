import { prefs } from "@/lib/utils";

import { DEFAULT_LANGUAGE, LANGUAGES, isLanguage, localeOf, type Language } from "./languages";

const DEVICE_KEY = "blackshard.language";

export function detectDevice(): Language {
  const stored = prefs.get(DEVICE_KEY);
  if (isLanguage(stored)) return stored;
  const system = typeof navigator === "undefined" ? "" : navigator.language.toLowerCase();
  const match = LANGUAGES.find((l) => system.startsWith(l.code));
  return match?.code ?? DEFAULT_LANGUAGE;
}

export function rememberDevice(next: Language) {
  prefs.set(DEVICE_KEY, next);
}

let current: Language = detectDevice();

export function language(): Language {
  return current;
}

export function setCurrent(next: Language) {
  current = next;
}

export function locale(): string {
  return localeOf(current);
}

export function plural(n: number, forms: { one: string; other: string }): string {
  const loc = locale();
  const rule = new Intl.PluralRules(loc).select(n);
  return (rule === "one" ? forms.one : forms.other).replace("#", new Intl.NumberFormat(loc).format(n));
}
