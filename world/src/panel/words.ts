import { ACTIVITIES, ITEMS, NEEDS, toolName } from "../names";
import { UI } from "../ui/i18n";
import { humanKey } from "../ui/chat/trace";
import { TOOL_WORDS } from "../ui/chat/tool-words";
import { FIELD_WORDS } from "./field-words";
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
  relationship: { tr: "Yakınlık", en: "Relationship" },
  description: { tr: "Açıklama", en: "Description" },
  date: { tr: "Tarih", en: "Date" },
  date_from: { tr: "Başlangıç", en: "From" },
  date_to: { tr: "Bitiş", en: "To" },
  work: { tr: "İş", en: "Work" },
  location: { tr: "Yer", en: "Place" },
  tags: { tr: "Etiketler", en: "Tags" },
  status: { tr: "Durum", en: "Status" },
  count: { tr: "Sayı", en: "Count" },
  total: { tr: "Toplam", en: "Total" },
  score: { tr: "Puan", en: "Score" },
  summary: { tr: "Özet", en: "Summary" },
  question: { tr: "Soru", en: "Question" },
  answer: { tr: "Cevap", en: "Answer" },
  note: { tr: "Not", en: "Note" },
  category: { tr: "Kategori", en: "Category" },
  gene: { tr: "Gen", en: "Gene" },
  drug: { tr: "İlaç", en: "Medicine" },
  minutes: { tr: "Dakika", en: "Minutes" },
  tasks: { tr: "Görevler", en: "Tasks" },
  type: { tr: "Tür", en: "Type" },
  body: { tr: "Sorgu", en: "Query" },
  email: { tr: "E-posta", en: "E-mail" },
  phone: { tr: "Telefon", en: "Phone" },
  activities: { tr: "Aktiviteler", en: "Activities" },
  exercise: { tr: "Spor", en: "Exercise" },
};

export function knownKey(lang: Lang): (key: string) => string | null {
  const fields = TOOL_WORDS[lang].fields as Record<string, string>;
  return (key) => KEYS[key]?.[lang] ?? fields[key] ?? FIELD_WORDS[key]?.[lang] ?? null;
}

export function keyLabel(lang: Lang): (key: string) => string {
  const known = knownKey(lang);
  return (key) => known(key) ?? humanKey(key);
}

export function valueLabel(lang: Lang): (value: string) => string {
  const kinds = UI[lang].artifacts.kinds;
  return (value) => {
    const v = value.trim();
    return NEEDS[v]?.[lang] ?? ITEMS[v]?.[lang] ?? kinds[v]?.toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") ?? (/^[a-z]+(_[a-z]+)+$/.test(v) ? (toolName(v)?.[lang] ?? ACTIVITIES[v]?.[lang]) : undefined) ?? ACTIVITIES[v]?.[lang] ?? value;
  };
}
