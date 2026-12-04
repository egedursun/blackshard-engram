import { Fragment, useSyncExternalStore, type ReactNode } from "react";

import { en } from "./locales/en";
import { tr, type Messages } from "./locales/tr";
import { LANGUAGES, isLanguage, type Language } from "./languages";
import { detectDevice, language, locale, plural, rememberDevice, setCurrent } from "./runtime";

export { LANGUAGES, isLanguage, language, locale, plural, type Language, type Messages };

const DICTIONARIES: Record<Language, Messages> = { tr, en };

export let t: Messages = DICTIONARIES[language()];

const listeners = new Set<() => void>();

function apply(next: Language) {
  if (typeof document !== "undefined") document.documentElement.lang = next;
  if (next === language() && t === DICTIONARIES[next]) return;
  setCurrent(next);
  t = DICTIONARIES[next];
  for (const l of listeners) l();
}

apply(language());

export function setDeviceLanguage(next: Language) {
  rememberDevice(next);
  apply(next);
}

export function setLanguage(next: string | null | undefined) {
  apply(isLanguage(next) ? next : detectDevice());
}

export function messagesFor(lang: Language): Messages {
  return DICTIONARIES[lang];
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, language, language);
}

export function I18nRoot({ children }: { children: ReactNode }) {
  const lang = useLanguage();
  return <Fragment key={lang}>{children}</Fragment>;
}
