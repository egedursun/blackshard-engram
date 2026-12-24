import { ACTIVITIES, ITEMS, NEEDS, toolName } from "../names";
import { UI } from "../ui/i18n";
import { humanKey } from "../ui/chat/trace";
import type { Lang } from "./strings";

const KEYS: Record<string, { tr: string; en: string }> = {
  title: { tr: "Başlık", en: "Title" },
  kind: { tr: "Tür", en: "Kind" },
  content: { tr: "İçerik", en: "Content" },
  query: { tr: "Arama", en: "Search" },
  queries: { tr: "Aramalar", en: "Searches" },
  need: { tr: "İhtiyaç", en: "Need" },
  item: { tr: "Eşya", en: "Item" },
  text: { tr: "Metin", en: "Text" },
  path: { tr: "Dosya yolu", en: "File path" },
  url: { tr: "Adres", en: "Address" },
  name: { tr: "Ad", en: "Name" },
  prompt: { tr: "İstek", en: "Request" },
  style: { tr: "Tarz", en: "Style" },
  language: { tr: "Dil", en: "Language" },
  file: { tr: "Dosya", en: "File" },
  seconds: { tr: "Saniye", en: "Seconds" },
  results: { tr: "Sonuçlar", en: "Results" },
  top: { tr: "En iyi sonuç", en: "Top result" },
  width: { tr: "Genişlik", en: "Width" },
  height: { tr: "Yükseklik", en: "Height" },
  version: { tr: "Sürüm", en: "Version" },
  message: { tr: "Mesaj", en: "Message" },
  command: { tr: "Komut", en: "Command" },
  limit: { tr: "Sınır", en: "Limit" },
};

export function keyLabel(lang: Lang): (key: string) => string {
  return (key) => KEYS[key]?.[lang] ?? (lang === "en" ? humanKey(key) : humanKey(key));
}

export function valueLabel(lang: Lang): (value: string) => string {
  const kinds = UI[lang].artifacts.kinds;
  return (value) => {
    const v = value.trim();
    return NEEDS[v]?.[lang] ?? ITEMS[v]?.[lang] ?? kinds[v]?.toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") ?? (/^[a-z]+(_[a-z]+)+$/.test(v) ? (toolName(v)?.[lang] ?? ACTIVITIES[v]?.[lang]) : undefined) ?? ACTIVITIES[v]?.[lang] ?? value;
  };
}
