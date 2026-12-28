import { fill, type Lang } from "./strings";

export const CHORE_NAMES: Record<string, { tr: string; en: string }> = {
  dishes: { tr: "Bulaşık", en: "Dishes" },
  wipe_table: { tr: "Masa silme", en: "Wiping the table" },
  make_bed: { tr: "Yatak toplama", en: "Making the bed" },
  laundry: { tr: "Çamaşır yıkama", en: "Laundry" },
  fold: { tr: "Çamaşır katlama", en: "Folding laundry" },
  iron: { tr: "Ütü", en: "Ironing" },
  trash: { tr: "Çöp atma", en: "Taking out the trash" },
  sweep: { tr: "Süpürme", en: "Sweeping" },
  dust: { tr: "Toz alma", en: "Dusting" },
  mop: { tr: "Yer silme", en: "Mopping" },
  clean_bathroom: { tr: "Banyo temizliği", en: "Cleaning the bathroom" },
  windows: { tr: "Cam silme", en: "Cleaning the windows" },
  scrubber_filter: { tr: "Arıtıcı filtresi", en: "Scrubber filter" },
  tank_check: { tr: "Tank kontrolü", en: "Tank check" },
  power_check: { tr: "Pano kontrolü", en: "Panel check" },
};

export const CHORE_WORDS = {
  choresTitle: { tr: "Ev işleri", en: "Chores" },
  choresSome: { tr: "{n} iş bekliyor", en: "{n} waiting" },
  choresNone: { tr: "Bekleyen ev işi yok", en: "No chores waiting" },
  choresUpcoming: { tr: "Sırası yaklaşanlar", en: "Coming up" },
  choreStage: { tr: "Birikme {n}/3", en: "Build-up {n} of 3" },
  chorePart: { tr: "Yarım kaldı · %{n}", en: "Left unfinished · {n}%" },
  choreWaitedNow: { tr: "az önce", en: "just now" },
  choreWaitedMinute: { tr: "1 dakikadır", en: "1 minute" },
  choreWaitedMinutes: { tr: "{n} dakikadır", en: "{n} minutes" },
  choreWaitedHour: { tr: "1 saattir", en: "1 hour" },
  choreWaitedHours: { tr: "{n} saattir", en: "{n} hours" },
  choreWaitedDays: { tr: "{n} gündür", en: "{n} days" },
  choreLeftNow: { tr: "birazdan", en: "any moment" },
  choreLeftMinute: { tr: "1 dakika sonra", en: "in 1 minute" },
  choreLeftMinutes: { tr: "{n} dakika sonra", en: "in {n} minutes" },
  choreLeftHour: { tr: "1 saat sonra", en: "in 1 hour" },
  choreLeftHours: { tr: "{n} saat sonra", en: "in {n} hours" },
  choreLeftDays: { tr: "{n} gün sonra", en: "in {n} days" },
  mopsTitle: { tr: "Paspas robotları", en: "Mop robots" },
  mopsBusy: { tr: "{n}/{m} temizlikte", en: "{n} of {m} cleaning" },
  mopName: { tr: "Paspas robotu {n}", en: "Mop robot {n}" },
  mopCharging: { tr: "yuvasında şarj oluyor", en: "charging in its dock" },
  mopReady: { tr: "yuvasında hazır", en: "ready in its dock" },
  mopRound: { tr: "{rooms} · turda", en: "{rooms} · on its round" },
  mopHeld: { tr: "ev kapalı, bekliyor", en: "waiting while the house is closed" },
};

export type ChoreWord = keyof typeof CHORE_WORDS;

export function word(lang: Lang, key: ChoreWord, vars: Record<string, string | number> = {}): string {
  return fill(CHORE_WORDS[key][lang], vars);
}

export function choreLabel(chore: string, lang: Lang): string {
  return CHORE_NAMES[chore]?.[lang] ?? chore;
}
