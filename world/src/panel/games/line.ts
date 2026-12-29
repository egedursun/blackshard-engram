import type { ChessFrame, DamaFrame, GoFrame, HopView, TavlaFrame } from "../../protocol";
import { squareName } from "../../ui/game-board";
import { fillIn, type GameLang, type GameWords } from "./words";

const ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi"];
const BACK = /[aıou]/;
const HARD = /[çfhkpsşt]$/;

function spoken(n: number): string {
  return n % 10 === 0 ? TENS[Math.floor(n / 10)] ?? "" : ONES[n % 10];
}

function vowel(word: string): "e" | "a" {
  const last = [...word].reverse().find((c) => /[aeıioöuü]/.test(c)) ?? "e";
  return BACK.test(last) ? "a" : "e";
}

export function suffix(n: number, kind: "abl" | "dat" | "loc"): string {
  const word = spoken(n);
  const v = vowel(word);
  const hard = HARD.test(word);
  const open = /[aeıioöuü]$/.test(word);
  if (kind === "dat") return `'${open ? "y" : ""}${v}`;
  const d = hard ? "t" : "d";
  return kind === "abl" ? `'${d}${v}n` : `'${d}${v}`;
}

function squareParts(lang: GameLang, sq: number, prefix: string): Record<string, string> {
  const name = squareName(sq);
  const n = sq === -1 ? 0 : Math.floor(sq / 8) + 1;
  return lang === "tr"
    ? { [prefix]: name, [`${prefix}abl`]: suffix(n, "abl"), [`${prefix}dat`]: suffix(n, "dat"), [`${prefix}loc`]: suffix(n, "loc") }
    : { [prefix]: name, [`${prefix}abl`]: "", [`${prefix}dat`]: "", [`${prefix}loc`]: "" };
}

function fill(text: string, values: Record<string, string | number>): string {
  return fillIn(text, values);
}

export function chessLine(lang: GameLang, w: GameWords, name: string, f: ChessFrame): string {
  const from = squareParts(lang, f.from, "f");
  const to = squareParts(lang, f.to, "t");
  let text: string;
  if (f.rook) {
    text = fill(f.to > f.from ? w.line.short : w.line.long, { name });
  } else if (f.promo) {
    text = fill(w.line.promo, { name, to: to.t, loc: to.tloc, into: w.dat[f.promo] ?? f.promo });
  } else if (f.captured) {
    text = fill(w.line.capture, { name, with: w.ins[f.piece] ?? f.piece, piece: w.ins[f.piece] ?? f.piece, to: to.t, loc: to.tloc, taken: w.acc[f.captured] ?? f.captured });
  } else {
    text = fill(w.line.move, { name, piece: w.acc[f.piece] ?? f.piece, from: from.f, abl: from.fabl, to: to.t, dat: to.tdat });
  }
  return f.check !== null ? text + w.line.check : text;
}

export function damaLine(lang: GameLang, w: GameWords, name: string, f: DamaFrame, king: boolean): string {
  const a = f.path[0];
  const b = f.path[f.path.length - 1];
  const from = squareParts(lang, a, "f");
  const to = squareParts(lang, b, "t");
  const text =
    f.taken.length > 0
      ? fill(w.line.damaCapture, { name, from: from.f, abl: from.fabl, to: to.t, dat: to.tdat, n: f.taken.length })
      : fill(w.line.damaMove, { name, piece: w.acc[king ? "king" : "man"], from: from.f, abl: from.fabl, to: to.t, dat: to.tdat });
  return f.crowned ? text + w.line.crowned : text;
}

export function hopsText(hops: HopView[]): string {
  const name = (p: number) => (p === 25 ? "bar" : p === 0 ? "off" : String(p));
  return hops.map((h) => `${name(h.from)}/${name(h.to)}${h.hit ? "*" : ""}`).join(", ");
}

export function tavlaLine(w: GameWords, name: string, f: TavlaFrame): string {
  const dice = `${f.dice[0]}-${f.dice[1]}`;
  if (f.hops.length === 0) return fill(w.line.tavlaBlocked, { name, dice });
  let text = fill(w.line.tavla, { name, dice, hops: hopsText(f.hops) });
  const hits = f.hops.filter((h) => h.hit).length;
  const off = f.hops.filter((h) => h.to === 0).length;
  if (hits > 0) text += hits === 1 ? w.line.hitOne : fill(w.line.hit, { n: hits });
  if (off > 0) text += fill(w.line.bore, { n: off });
  return text;
}

export function goLine(w: GameWords, name: string, f: GoFrame): string {
  if (f.at === null) return fill(w.line.goPass, { name });
  const text = fill(w.line.goStone, { name, pt: f.text });
  if (f.taken.length === 0) return text;
  return text + (f.taken.length === 1 ? w.line.goTakeOne : fill(w.line.goTake, { n: f.taken.length }));
}
