import catalog from "../../assets/books.json";
import { TONES } from "../scene/theme";
import { C } from "./kit";

const T = TONES.books;

export type Pattern = "band" | "stripes" | "frame" | "heart" | "panels" | "grid" | "check" | "circle" | "drip" | "bars" | "blocks" | "sun" | "portrait" | "title" | "emblem" | "compass" | "rings" | "atom" | "plain";

export type BookSize = { w: number; h: number; t: number };

export type BookLook = { cover: string; ink: string; accent: string; pattern: Pattern; size: BookSize };

export const BOOK_SIZES = {
  standard: { w: 0.15, h: 0.22, t: 0.03 },
  thick: { w: 0.155, h: 0.23, t: 0.045 },
  thin: { w: 0.13, h: 0.2, t: 0.012 },
  comic: { w: 0.17, h: 0.26, t: 0.01 },
  manga: { w: 0.115, h: 0.175, t: 0.018 },
  square: { w: 0.24, h: 0.24, t: 0.032 },
  large: { w: 0.24, h: 0.3, t: 0.034 },
} satisfies Record<string, BookSize>;

const S = BOOK_SIZES;

export const DEFAULT_BOOK: BookLook = { cover: C.coral, ink: C.paper, accent: C.paper, pattern: "plain", size: S.standard };

export const BOOK_LOOKS: Record<string, BookLook> = {
  roman: { cover: T.teal, ink: T.cream, accent: T.cream, pattern: "band", size: S.standard },
  polisiye: { cover: T.charcoal, ink: T.cream, accent: T.blood, pattern: "stripes", size: S.standard },
  gerilim: { cover: T.black, ink: T.white, accent: T.yellow, pattern: "band", size: S.standard },
  korku: { cover: T.black, ink: T.blood, accent: T.blood, pattern: "drip", size: S.standard },
  bilim_kurgu: { cover: T.night, ink: T.cyan, accent: T.cyan, pattern: "grid", size: S.standard },
  fantastik: { cover: T.violet, ink: T.gold, accent: T.gold, pattern: "emblem", size: S.thick },
  romantik: { cover: T.pink, ink: T.white, accent: T.rose, pattern: "heart", size: S.standard },
  macera: { cover: T.khaki, ink: T.cream, accent: T.orange, pattern: "compass", size: S.standard },
  tarihi_roman: { cover: T.burgundy, ink: T.gold, accent: T.gold, pattern: "frame", size: S.thick },
  klasikler: { cover: T.leather, ink: T.gold, accent: T.gold, pattern: "frame", size: S.thick },
  siir: { cover: T.lilac, ink: T.plum, accent: T.plum, pattern: "circle", size: S.thin },
  cizgi_roman: { cover: T.yellow, ink: T.black, accent: T.red, pattern: "panels", size: S.comic },
  manga: { cover: T.white, ink: T.black, accent: T.red, pattern: "title", size: S.manga },
  biyografi: { cover: T.grey, ink: T.white, accent: T.charcoal, pattern: "portrait", size: S.standard },
  tarih: { cover: T.sepia, ink: T.brown, accent: T.brown, pattern: "band", size: S.thick },
  felsefe: { cover: T.white, ink: T.black, accent: T.black, pattern: "circle", size: S.standard },
  psikoloji: { cover: T.seafoam, ink: T.navy, accent: T.white, pattern: "rings", size: S.standard },
  bilim: { cover: T.white, ink: T.blue, accent: T.blue, pattern: "atom", size: S.standard },
  kisisel_gelisim: { cover: T.orange, ink: T.white, accent: T.white, pattern: "bars", size: S.standard },
  is_dunyasi: { cover: T.navy, ink: T.green, accent: T.green, pattern: "bars", size: S.standard },
  sanat: { cover: T.white, ink: T.black, accent: T.red, pattern: "blocks", size: S.large },
  gezi: { cover: T.sky, ink: T.white, accent: T.sun, pattern: "sun", size: S.standard },
  yemek_kitabi: { cover: T.white, ink: T.red, accent: T.red, pattern: "check", size: S.square },
};

export const GENRES: string[] = catalog.genres.map((g) => g.id);

export const BOOK_BASES = ["book", "book_half", "book_page"] as const;

export type BookBase = (typeof BOOK_BASES)[number];

export function lookOf(genre: string | null | undefined): BookLook {
  return (genre && BOOK_LOOKS[genre]) || DEFAULT_BOOK;
}

export function bookKind(base: BookBase, genre: string | null | undefined): string {
  return genre && BOOK_LOOKS[genre] ? `${base}.${genre}` : base;
}

export function pageOf(s: BookSize): { w: number; h: number } {
  return { w: s.w - 0.01, h: s.h - 0.02 };
}
