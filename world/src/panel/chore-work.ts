import type { Lang } from "../life/words";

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
