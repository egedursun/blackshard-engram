import { createContext, useContext } from "react";

export type Lang = "tr" | "en";

export interface Noun {
  one: string;
  other: string;
}

const en = {
  common: {
    retry: "Try again",
    loading: "Loading…",
    close: "Close",
    copy: "Copy",
    copied: "Copied",
    copyFailed: "Couldn't copy",
    language: "Language",
  },
  search: { clear: "Clear search" },
  loadError: {
    hint: "This part couldn't be read just now. Trying again usually fixes it.",
    detail: "Technical detail",
  },
  noResults: {
    searched: (noun: Noun) => `No ${noun.other} match your search`,
    clearSearch: "Clear search",
  },
  markdown: { image: "Image", download: "Download" },
  stepper: {
    decrease: (label: string) => `Decrease ${label.toLocaleLowerCase("en-US")}`,
    increase: (label: string) => `Increase ${label.toLocaleLowerCase("en-US")}`,
  },
};

const tr: typeof en = {
  common: {
    retry: "Yeniden dene",
    loading: "Yükleniyor…",
    close: "Kapat",
    copy: "Kopyala",
    copied: "Kopyalandı",
    copyFailed: "Kopyalanamadı",
    language: "Dil",
  },
  search: { clear: "Aramayı temizle" },
  loadError: {
    hint: "Bu bölüm şu an okunamadı. Yeniden denemek çoğu zaman yeter.",
    detail: "Teknik ayrıntı",
  },
  noResults: {
    searched: (noun: Noun) => `Aramana uyan ${noun.other} yok`,
    clearSearch: "Aramayı temizle",
  },
  markdown: { image: "Görsel", download: "İndir" },
  stepper: {
    decrease: (label: string) => `${label} azalt`,
    increase: (label: string) => `${label} artır`,
  },
};

export const UI = { en, tr };

export const LANGUAGES: { code: Lang; label: string }[] = [
  { code: "tr", label: "Türkçe" },
  { code: "en", label: "English" },
];

export const LangContext = createContext<Lang>("en");

export function useLang(): Lang {
  return useContext(LangContext);
}

export function useUi(): typeof en {
  return UI[useContext(LangContext)];
}
