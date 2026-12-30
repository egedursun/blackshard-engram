import { AUTO_SOURCE, type Lang } from "../life/words";
import { choreLabel } from "./chores-words";

export type Work = { done_ms: number; left_ms: number };

type Part = "some" | "half" | "most";

const PARTS: Record<Part, { tr: string; of: string; en: string }> = {
  some: { tr: "birazını", of: "birazının", en: "some of" },
  half: { tr: "yarısını", of: "yarısının", en: "half" },
  most: { tr: "çoğunu", of: "çoğunun", en: "most of" },
};

export const WORKED: Record<string, { tr: string; en: string }> = {
  dishes: { tr: "Bulaşığın {part} yıkadı", en: "Washed {part} the dishes" },
  wipe_table: { tr: "Yemek masasının {part} sildi", en: "Wiped {part} the dining table" },
  make_bed: { tr: "Yatağın {part} topladı", en: "Made {part} the bed" },
  laundry: { tr: "Çamaşırların {part} yıkadı", en: "Washed {part} the laundry" },
  fold: { tr: "Çamaşırların {part} katladı", en: "Folded {part} the laundry" },
  iron: { tr: "Çamaşırların {part} ütüledi", en: "Ironed {part} the laundry" },
  trash: { tr: "Çöpün {part} attı", en: "Took {part} the trash out" },
  sweep: { tr: "Salonun {part} süpürdü", en: "Swept {part} the living room" },
  dust: { tr: "Eşyaların {of} tozunu aldı", en: "Dusted {part} the furniture" },
  mop: { tr: "Yerlerin {part} sildi", en: "Mopped {part} the floor" },
  clean_bathroom: { tr: "Banyonun {part} temizledi", en: "Cleaned {part} the bathroom" },
  windows: { tr: "Camların {part} sildi", en: "Cleaned {part} the windows" },
  scrubber_filter: { tr: "Filtre değişiminin {part} yaptı", en: "Did {part} the filter swap" },
  tank_check: { tr: "Tank kontrolünün {part} yaptı", en: "Did {part} the tank check" },
  power_check: { tr: "Pano kontrolünün {part} yaptı", en: "Did {part} the panel check" },
};

const LEFT: Record<Lang, { one: string; many: string; join: string }> = {
  tr: { one: "1 saniyelik iş kaldı", many: "{n} saniyelik iş kaldı", join: ", " },
  en: { one: "1 second of work left", many: "{n} seconds of work left", join: "; " },
};

export function partOf(w: Work): Part {
  const need = w.done_ms + w.left_ms;
  if (w.done_ms * 3 < need) return "some";
  return w.done_ms * 3 <= need * 2 ? "half" : "most";
}

export function workOf(result: string | null | undefined): Work | null {
  if (!result) return null;
  try {
    const v = JSON.parse(result) as { work?: unknown };
    const w = v?.work as Partial<Work> | undefined;
    return w && typeof w.done_ms === "number" && typeof w.left_ms === "number" ? { done_ms: w.done_ms, left_ms: w.left_ms } : null;
  } catch {
    return null;
  }
}

export function leftWords(ms: number, lang: Lang): string {
  const n = Math.max(1, Math.ceil(ms / 1000));
  return n === 1 ? LEFT[lang].one : LEFT[lang].many.replace("{n}", String(n));
}

export function workedLine(r: { name: string; status?: string; result?: string | null }, lang: Lang): string | null {
  if (r.status !== "cut") return null;
  const line = WORKED[r.name.split(".")[0]];
  const w = workOf(r.result);
  if (!line || !w) return null;
  const p = PARTS[partOf(w)];
  const done = line[lang].replace("{part}", lang === "tr" ? p.tr : p.en).replace("{of}", p.of);
  return `${done}${LEFT[lang].join}${leftWords(w.left_ms, lang)}`;
}

type Handed = { hand: string; done: string; now: string };

export const HANDED: Record<string, Record<Lang, Handed>> = {
  dishes: { tr: { hand: "Bulaşığı robota verdi", done: "yıkadı", now: "yıkıyor" }, en: { hand: "Handed the dishes to a robot", done: "washed them", now: "is washing them" } },
  wipe_table: { tr: { hand: "Masa silmeyi robota verdi", done: "masayı sildi", now: "masayı siliyor" }, en: { hand: "Handed wiping the table to a robot", done: "wiped it", now: "is wiping it" } },
  make_bed: { tr: { hand: "Yatağı toplamayı robota verdi", done: "yatağı topladı", now: "yatağı topluyor" }, en: { hand: "Handed making the bed to a robot", done: "made it", now: "is making it" } },
  laundry: { tr: { hand: "Çamaşırı robota verdi", done: "çamaşırı yıkadı", now: "çamaşırı yıkıyor" }, en: { hand: "Handed the laundry to a robot", done: "washed it", now: "is washing it" } },
  fold: { tr: { hand: "Çamaşır katlamayı robota verdi", done: "çamaşırları katladı", now: "çamaşırları katlıyor" }, en: { hand: "Handed folding the laundry to a robot", done: "folded it", now: "is folding it" } },
  iron: { tr: { hand: "Ütüyü robota verdi", done: "çamaşırları ütüledi", now: "çamaşırları ütülüyor" }, en: { hand: "Handed the ironing to a robot", done: "ironed the laundry", now: "is ironing the laundry" } },
  trash: { tr: { hand: "Çöpü robota verdi", done: "çöpü attı", now: "çöpü atıyor" }, en: { hand: "Handed the trash to a robot", done: "took it out", now: "is taking it out" } },
  sweep: { tr: { hand: "Süpürmeyi robota verdi", done: "salonu süpürdü", now: "salonu süpürüyor" }, en: { hand: "Handed the sweeping to a robot", done: "swept the living room", now: "is sweeping the living room" } },
  dust: { tr: { hand: "Toz almayı robota verdi", done: "eşyaların tozunu aldı", now: "eşyaların tozunu alıyor" }, en: { hand: "Handed the dusting to a robot", done: "dusted the furniture", now: "is dusting the furniture" } },
  mop: { tr: { hand: "Yer silmeyi robota verdi", done: "yerleri sildi", now: "yerleri siliyor" }, en: { hand: "Handed the mopping to a robot", done: "mopped the floor", now: "is mopping the floor" } },
  clean_bathroom: { tr: { hand: "Banyoyu robota verdi", done: "banyoyu temizledi", now: "banyoyu temizliyor" }, en: { hand: "Handed the bathroom to a robot", done: "cleaned it", now: "is cleaning it" } },
  windows: { tr: { hand: "Camları robota verdi", done: "camları sildi", now: "camları siliyor" }, en: { hand: "Handed the windows to a robot", done: "cleaned them", now: "is cleaning them" } },
  scrubber_filter: { tr: { hand: "Arıtıcı filtresini robota verdi", done: "filtreyi değiştirdi", now: "filtreyi değiştiriyor" }, en: { hand: "Handed the scrubber filter to a robot", done: "swapped it", now: "is swapping it" } },
  tank_check: { tr: { hand: "Tank kontrolünü robota verdi", done: "tankları kontrol etti", now: "tankları kontrol ediyor" }, en: { hand: "Handed the tank check to a robot", done: "checked the tanks", now: "is checking the tanks" } },
  power_check: { tr: { hand: "Pano kontrolünü robota verdi", done: "panoyu kontrol etti", now: "panoyu kontrol ediyor" }, en: { hand: "Handed the panel check to a robot", done: "checked the panel", now: "is checking the panel" } },
};

const HANDED_END: Record<Lang, { cancelled: string; stopped: string; join: string }> = {
  tr: { cancelled: "başlamadan yuvasına döndü", stopped: "işi yarıda bıraktı", join: " · " },
  en: { cancelled: "went back to its bay before starting", stopped: "stopped partway", join: " · " },
};

function lowered(text: string, lang: Lang): string {
  return text.charAt(0).toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") + text.slice(1);
}

/** A robot row with this source took a chore that stood too long at build-up 3 over on its own; nobody handed it. */
export const AUTO_HAND: Record<Lang, string> = {
  tr: "Robot kendiliğinden devraldı: {chore}",
  en: "A robot took it over on its own: {chore}",
};

export function handedLine(r: { name: string; status?: string; result?: string | null; source?: string }, lang: Lang, robot: string): string | null {
  const chore = r.name.split(".")[0];
  const h = HANDED[chore]?.[lang];
  if (!h) return null;
  const end = HANDED_END[lang];
  const worked = workedLine(r, lang);
  const what = r.status === "done" ? h.done : r.status === "running" ? h.now : r.status === "cancelled" ? end.cancelled : worked ? lowered(worked, lang) : end.stopped;
  const hand = r.source === AUTO_SOURCE ? AUTO_HAND[lang].replace("{chore}", choreLabel(chore, lang)) : h.hand;
  return `${hand}${end.join}“${robot}” ${what}`;
}
