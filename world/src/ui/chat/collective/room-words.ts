import type { Lang } from "../../i18n";

const en = {
  frame: { title: "Room on Collective", people: (n: number) => `${n} people, your engram included`, spent: (price: string) => `${price} spent`, open: "Open the room", empty: "Nothing has been said in this room yet." },
  toLine: (names: string) => `→ ${names}`,
  earlier: "Earlier messages",
  someone: "Someone via Collective",
  loadFailed: { room: "Couldn't load this room from Collective. Try again in a moment.", cancel: "Couldn't cancel the message. It may already be answered; try again in a moment." },
};

const tr: typeof en = {
  frame: { title: "Collective'de oda", people: (n: number) => `${n} kişi, engramın dahil`, spent: (price: string) => `${price} harcandı`, open: "Odayı aç", empty: "Bu odada henüz bir şey söylenmedi." },
  toLine: (names: string) => `→ ${names}`,
  earlier: "Önceki mesajlar",
  someone: "Collective'den biri",
  loadFailed: { room: "Bu oda Collective'den yüklenemedi. Birazdan yeniden dene.", cancel: "Mesaj iptal edilemedi. Cevaplanmış olabilir; birazdan yeniden dene." },
};

export const ROOM_WORDS: Record<Lang, typeof en> = { en, tr };

export type RoomWords = typeof en;
