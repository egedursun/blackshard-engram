import type { Vec3 } from "../../../character/pose";
import { BOOK_SIZES, bookKind, lookOf, pageOf, type BookLook } from "../../../items/books";
import { dirToWorld, type Frame, type Held } from "../../frame";
import { add3, body, held, lerp3 } from "../kit";
import type { Ctx } from "../types";
import { grip, sm } from "./common";

export const BOOK = {
  half: 0.1,
  shut: 0.02,
  arc: 0.08,
  tilt: -0.9,
  open: 0.12,
  grow: { up: 0.35, out: 0.55 },
  page: { lift: 0.006, from: 0.12, start: 0.12, back: 0.08, settle: 0.05, home: 0.15, share: 0.6 },
  hands: { L: { elbow: [0.8, -1, -0.3] as Vec3, wrist: [-0.7, 0, -0.4] as Vec3 }, R: { elbow: [-0.8, -1, -0.3] as Vec3, wrist: [-0.7, 0, 0.4] as Vec3 } },
  rest: { drop: 0.03 },
  cut: { shut: 0.2, go: 0.12, drop: 0.46, ease: 0.05, free: 0.6, above: 0.03, release: 0.2, rise: 0.4, lift: 0.004 },
};

const STANDARD = pageOf(BOOK_SIZES.standard).w;

export type Kinds = { book: string; half: string; page: string };

export function lookIn(ctx: Ctx): BookLook {
  return lookOf(ctx.book?.genre);
}

export function kindsIn(ctx: Ctx): Kinds {
  const g = ctx.book?.genre;
  return { book: bookKind("book", g), half: bookKind("book_half", g), page: bookKind("book_page", g) };
}

export function scaleOf(look: BookLook): number {
  return pageOf(look.size).w / STANDARD;
}

export function dropOf(look: BookLook): number {
  return look.size.h / 2 - BOOK.rest.drop;
}

export function grown(look: BookLook): { up: number; out: number } {
  const extra = Math.max(0, look.size.h - BOOK_SIZES.standard.h);
  return { up: extra * BOOK.grow.up, out: extra * BOOK.grow.out };
}

export function holdAt(f: Frame, look: BookLook, height: number, out: number): Vec3 {
  const g = grown(look);
  return body(f, [0, height + g.up, out + g.out]);
}

export function openHands(f: Frame, c: Vec3, open: number, look: BookLook): Frame {
  const half = (BOOK.half * scaleOf(look) - BOOK.shut) * open + BOOK.shut;
  f.hands.L = grip(add3(c, dirToWorld(f.heading, [half, -0.01, 0])), BOOK.hands.L);
  f.hands.R = grip(add3(c, dirToWorld(f.heading, [-half, -0.01, 0])), BOOK.hands.R);
  f.look = { p: c, w: 0.9 };
  return f;
}

export function halves(ctx: Ctx, c: Vec3, opacity: number, fold: number, tilt = BOOK.tilt): Held[] {
  const kind = kindsIn(ctx).half;
  const a = BOOK.open + (Math.PI / 2 - BOOK.open) * fold;
  return [held(kind, null, opacity, { at: c, rot: [tilt, 0, a] }), held(kind, null, opacity, { at: c, rot: [-tilt, Math.PI, a] })];
}

export function bookAt(ctx: Ctx, c: Vec3, open: number): Held[] {
  return [held(kindsIn(ctx).book, null, 1 - open, { at: c, rot: [BOOK.tilt, 0, Math.PI / 2] }), ...halves(ctx, c, open, 0)].filter((h) => h.opacity > 0.001);
}

export function turnPage(f: Frame, ctx: Ctx, c: Vec3, t: number, span: [number, number]): Frame {
  const [f0, f1] = span;
  if (t <= f0 || t >= f1) return f;
  const P = BOOK.page;
  const s = scaleOf(lookIn(ctx));
  const turnEnd = f0 + (f1 - f0) * P.share;
  const flip = sm(t, f0, turnEnd);
  const a = P.from + (Math.PI - 2 * P.from) * flip;
  const page = sm(t, f0, f0 + P.start) * (1 - sm(t, turnEnd - P.back, turnEnd + P.settle));
  if (page > 0.001) f.held.push(held(kindsIn(ctx).page, null, page, { at: add3(c, [0, P.lift, 0]), rot: [BOOK.tilt, 0, a] }));
  const arc = add3(c, dirToWorld(f.heading, [-Math.cos(a) * BOOK.arc * s, Math.sin(a) * BOOK.arc * s, 0]));
  const home = f.hands.R!.p;
  const p = t < turnEnd ? lerp3(home, arc, sm(t, f0, f0 + P.home)) : lerp3(arc, home, sm(t, turnEnd, f1));
  f.hands.R = grip(p, BOOK.hands.R);
  return f;
}

export function closing(f: Frame, ctx: Ctx, c: Vec3, heading: number, k: number, to: Vec3): Frame {
  const look = lookIn(ctx);
  const C = BOOK.cut;
  const move = sm(k, C.go, C.drop);
  const rest = add3(to, [0, BOOK.cut.lift, 0]);
  const at = lerp3(c, rest, move);
  const half = BOOK.half * scaleOf(look);
  const fold = sm(k, 0, C.shut);
  const above = add3(at, [0, look.size.t / 2 + C.above, 0]);
  const side = add3(c, dirToWorld(heading, [-half, -0.01, 0]));
  f.hands.R = grip(lerp3(side, above, sm(k, 0, C.go)), { ...BOOK.hands.R, w: 1 - sm(k, C.drop - C.ease, C.drop + C.release) });
  f.hands.L = grip(add3(c, dirToWorld(heading, [half, -0.01, 0])), { ...BOOK.hands.L, w: 1 - sm(k, C.shut, C.free) });
  f.held = halves(ctx, at, 1, fold, BOOK.tilt * (1 - move));
  f.look = { p: at, w: 0.8 * (1 - sm(k, C.drop, 1)) };
  return f;
}
