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
  markdown: { image: "Image", download: "Download", done: "Done", todo: "Not done yet" },
  pagination: { label: "Pages", previous: "Previous page", next: "Next page" },
  filters: { filters: "Filters", show: "Show filters", hide: "Hide filters", clear: "Clear filters" },
  password: { show: "Show key", hide: "Hide key", capsLock: "Caps Lock is on." },
  more: "More options",
  stepper: {
    decrease: (label: string) => `Decrease ${label.toLocaleLowerCase("en-US")}`,
    increase: (label: string) => `Increase ${label.toLocaleLowerCase("en-US")}`,
    range: (min: string, max: string) => `Between ${min} and ${max}`,
  },
  dateField: {
    placeholder: "Pick a date",
    previousMonth: "Previous month",
    nextMonth: "Next month",
    month: "Month",
    year: "Year",
    today: "Today",
    selected: "Selected date",
    none: "None selected",
    clear: (label: string) => `Clear ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
  },
  speaker: {
    ask: "Who are you?",
    placeholder: "Your name (empty = anonymous)",
    hint: "If you tell it, your digital clone remembers this conversation as one with you and keeps what you share for you alone.",
    remembered: (name: string) => `Will be remembered as ${name}`,
    button: "Name of the person writing",
    inputLabel: "Full name of the person writing",
    byUser: (name: string) => `${name} · set by you`,
    keyPerson: "Belongs to",
    keyPersonHint: "The person in your People this key belongs to. Whatever name the app using it gives, the clone takes whoever uses this key to be this person.",
  },
  media: {
    viewer: "Image viewer",
    enlarge: (name: string) => `Enlarge ${name}`,
    previous: "Previous image",
    next: "Next image",
    position: (i: number, n: number) => `${i} of ${n}`,
    download: "Download",
    downloadNamed: (name: string) => `Download ${name}`,
    missingTitle: "This file is no longer here",
    missingBody: "It may have been deleted or the world may have restarted.",
    loading: "Loading…",
    drawing: "Drawing",
    song: "Song",
    play: (name: string) => `Play ${name}`,
    pause: (name: string) => `Pause ${name}`,
    seek: "Position in the song",
    cannotPlay: "This song can't be played here.",
    file: "File",
  },
  trace: {
    steps: (n: number) => (n === 1 ? "1 step" : `${n} steps`),
    errors: (n: number) => (n === 1 ? "1 error" : `${n} errors`),
    deniedCount: (n: number) => `${n} denied`,
    notRun: "Not run",
    stoppedAll: "Stopped",
    working: "Working",
    worked: "Worked",
    input: "Input",
    result: "Result",
    noResult: "No result yet",
    running: "Running",
    failed: "Failed",
    cancelled: "Cancelled",
    loadFailed: "The steps couldn't be loaded.",
    raw: "Raw data",
    more: "Show more",
    less: "Show less",
    version: (n: number) => `version ${n}`,
    empty: "Nothing",
    items: (n: number) => (n === 1 ? "1 item" : `${n} items`),
  },
  artifacts: {
    kinds: { document: "Document", code: "Code", html: "Web page", svg: "Vector image", slides: "Slides", sheet: "Sheet" } as Record<string, string>,
    lines: (n: number) => (n === 1 ? "1 line" : `${n} lines`),
    rows: (n: number) => (n === 1 ? "1 row" : `${n} rows`),
    columns: (n: number) => (n === 1 ? "1 column" : `${n} columns`),
    slides: (n: number) => (n === 1 ? "1 slide" : `${n} slides`),
    words: (n: number) => (n === 1 ? "1 word" : `${n} words`),
    open: (title: string) => `Open ${title}`,
    download: "Download",
    slide: (i: number, n: number) => `Slide ${i} of ${n}`,
    previous: "Previous slide",
    next: "Next slide",
    preview: "Preview",
    source: "Source",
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
  markdown: { image: "Görsel", download: "İndir", done: "Yapıldı", todo: "Henüz yapılmadı" },
  pagination: { label: "Sayfalar", previous: "Önceki sayfa", next: "Sonraki sayfa" },
  filters: { filters: "Filtreler", show: "Filtreleri göster", hide: "Filtreleri gizle", clear: "Filtreleri temizle" },
  password: { show: "Anahtarı göster", hide: "Anahtarı gizle", capsLock: "Büyük harf kilidi açık." },
  more: "Diğer seçenekler",
  stepper: {
    decrease: (label: string) => `${label} azalt`,
    increase: (label: string) => `${label} artır`,
    range: (min: string, max: string) => `${min} ile ${max} arası`,
  },
  dateField: {
    placeholder: "Tarih seç",
    previousMonth: "Önceki ay",
    nextMonth: "Sonraki ay",
    month: "Ay",
    year: "Yıl",
    today: "Bugün",
    selected: "Seçili tarih",
    none: "Seçilmedi",
    clear: (label: string) => `${label} temizle`,
  },
  speaker: {
    ask: "Kimsin?",
    placeholder: "Adın soyadın (boşsa anonim)",
    hint: "Söylersen dijital ikizin bu konuşmayı seninle yaptığını hatırlar; sana özel anıları yalnızca sana açar.",
    remembered: (name: string) => `${name} olarak hatırlanacak`,
    button: "Yazanın adı",
    inputLabel: "Yazanın adı soyadı",
    byUser: (name: string) => `${name} · sen belirledin`,
    keyPerson: "Kime ait",
    keyPersonHint: "Bu anahtarın ait olduğu, Kişiler'deki kişi. Onu kullanan uygulama hangi adı verirse versin, ikiz bu anahtarı kullananı bu kişi sayar.",
  },
  media: {
    viewer: "Görsel görüntüleyici",
    enlarge: (name: string) => `${name} büyüt`,
    previous: "Önceki görsel",
    next: "Sonraki görsel",
    position: (i: number, n: number) => `${i} / ${n}`,
    download: "İndir",
    downloadNamed: (name: string) => `${name} indir`,
    missingTitle: "Bu dosya artık burada değil",
    missingBody: "Silinmiş ya da evren yeniden başlamış olabilir.",
    loading: "Yükleniyor…",
    drawing: "Çizim",
    song: "Şarkı",
    play: (name: string) => `${name} çal`,
    pause: (name: string) => `${name} duraklat`,
    seek: "Şarkıdaki yer",
    cannotPlay: "Bu şarkı burada çalınamıyor.",
    file: "Dosya",
  },
  trace: {
    steps: (n: number) => `${n} adım`,
    errors: (n: number) => `${n} hata`,
    deniedCount: (n: number) => `${n} reddedildi`,
    notRun: "Çalışmadı",
    stoppedAll: "Durduruldu",
    working: "Çalışıyor",
    worked: "Çalıştı",
    input: "Girdi",
    result: "Sonuç",
    noResult: "Henüz sonuç yok",
    running: "Sürüyor",
    failed: "Başarısız",
    cancelled: "İptal edildi",
    loadFailed: "Adımlar yüklenemedi.",
    raw: "Ham veri",
    more: "Devamını göster",
    less: "Daha az göster",
    version: (n: number) => `sürüm ${n}`,
    empty: "Boş",
    items: (n: number) => `${n} öge`,
  },
  artifacts: {
    kinds: { document: "Belge", code: "Kod", html: "Web sayfası", svg: "Vektör görsel", slides: "Sunum", sheet: "Tablo" } as Record<string, string>,
    lines: (n: number) => `${n} satır`,
    rows: (n: number) => `${n} satır`,
    columns: (n: number) => `${n} sütun`,
    slides: (n: number) => `${n} slayt`,
    words: (n: number) => `${n} sözcük`,
    open: (title: string) => `${title} aç`,
    download: "İndir",
    slide: (i: number, n: number) => `Slayt ${i} / ${n}`,
    previous: "Önceki slayt",
    next: "Sonraki slayt",
    preview: "Önizleme",
    source: "Kaynak",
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
