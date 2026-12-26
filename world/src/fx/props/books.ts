import * as THREE from "three";
import { BOOK_LOOKS, DEFAULT_BOOK, pageOf, type BookLook, type Pattern } from "../../items/books";
import { C, G, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const COVER = { lift: 0.0012, layer: 0.0007, deep: 0.002, board: 0.006, spine: 0.02 };

type Mark = { u: number; v: number; w: number; h: number; tone: "ink" | "accent"; turn?: number; round?: boolean };

const grid = (n: number, m: number, gap: number, tone: (i: number, j: number) => "ink" | "accent" | null): Mark[] => {
  const out: Mark[] = [];
  const cw = (1 - gap * (n + 1)) / n;
  const ch = (1 - gap * (m + 1)) / m;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const t = tone(i, j);
      if (t) out.push({ u: -0.5 + gap + cw / 2 + i * (cw + gap), v: -0.5 + gap + ch / 2 + j * (ch + gap), w: cw, h: ch, tone: t });
    }
  return out;
};

export const MARKS: Record<Pattern, Mark[]> = {
  plain: [],
  band: [
    { u: 0, v: 0.22, w: 1, h: 0.12, tone: "accent" },
    { u: 0, v: -0.3, w: 0.6, h: 0.05, tone: "ink" },
  ],
  stripes: [
    { u: 0, v: 0.3, w: 1, h: 0.05, tone: "accent" },
    { u: 0, v: 0.18, w: 1, h: 0.05, tone: "accent" },
    { u: 0, v: -0.28, w: 0.55, h: 0.06, tone: "ink" },
  ],
  frame: [
    { u: 0, v: 0.42, w: 0.84, h: 0.03, tone: "accent" },
    { u: 0, v: -0.42, w: 0.84, h: 0.03, tone: "accent" },
    { u: 0.4, v: 0, w: 0.04, h: 0.84, tone: "accent" },
    { u: -0.4, v: 0, w: 0.04, h: 0.84, tone: "accent" },
    { u: 0, v: 0.08, w: 0.3, h: 0.2, tone: "ink", turn: Math.PI / 4 },
  ],
  heart: [
    { u: -0.11, v: 0.08, w: 0.26, h: 0.26, tone: "accent", round: true },
    { u: 0.11, v: 0.08, w: 0.26, h: 0.26, tone: "accent", round: true },
    { u: 0, v: -0.04, w: 0.3, h: 0.3, tone: "accent", turn: Math.PI / 4 },
  ],
  panels: grid(2, 3, 0.06, (i, j) => ((i + j) % 2 ? "accent" : "ink")),
  grid: [
    ...[-0.3, -0.1, 0.1, 0.3].map((u): Mark => ({ u, v: 0, w: 0.025, h: 0.9, tone: "ink" })),
    ...[-0.3, -0.1, 0.1, 0.3].map((v): Mark => ({ u: 0, v, w: 0.9, h: 0.018, tone: "ink" })),
    { u: 0.12, v: 0.2, w: 0.3, h: 0.2, tone: "accent", round: true },
  ],
  check: grid(4, 4, 0, (i, j) => ((i + j) % 2 ? "accent" : null)),
  circle: [{ u: 0, v: 0.08, w: 0.5, h: 0.36, tone: "accent", round: true }],
  drip: [
    { u: 0, v: 0.4, w: 1, h: 0.12, tone: "accent" },
    { u: -0.3, v: 0.26, w: 0.06, h: 0.18, tone: "accent" },
    { u: -0.05, v: 0.22, w: 0.06, h: 0.26, tone: "accent" },
    { u: 0.22, v: 0.28, w: 0.06, h: 0.14, tone: "accent" },
    { u: 0, v: -0.3, w: 0.6, h: 0.05, tone: "ink" },
  ],
  bars: [
    { u: -0.24, v: -0.22, w: 0.14, h: 0.2, tone: "accent" },
    { u: 0, v: -0.14, w: 0.14, h: 0.36, tone: "accent" },
    { u: 0.24, v: -0.04, w: 0.14, h: 0.56, tone: "accent" },
    { u: 0, v: 0.38, w: 0.7, h: 0.05, tone: "ink" },
  ],
  blocks: [
    { u: -0.2, v: 0.24, w: 0.5, h: 0.4, tone: "accent" },
    { u: 0.3, v: 0.24, w: 0.34, h: 0.4, tone: "ink" },
    { u: -0.3, v: -0.22, w: 0.3, h: 0.48, tone: "ink" },
    { u: 0.15, v: -0.22, w: 0.55, h: 0.48, tone: "accent" },
  ],
  sun: [
    { u: 0, v: 0.12, w: 0.42, h: 0.3, tone: "accent", round: true },
    { u: 0, v: -0.08, w: 1, h: 0.06, tone: "ink" },
    { u: 0, v: -0.22, w: 1, h: 0.04, tone: "ink" },
  ],
  portrait: [
    { u: 0, v: 0.16, w: 0.3, h: 0.22, tone: "accent", round: true },
    { u: 0, v: -0.12, w: 0.56, h: 0.26, tone: "accent" },
    { u: 0, v: -0.38, w: 0.7, h: 0.05, tone: "ink" },
  ],
  title: [
    { u: 0, v: 0.36, w: 0.9, h: 0.16, tone: "accent" },
    { u: -0.08, v: -0.08, w: 0.6, h: 0.5, tone: "ink" },
    { u: 0.3, v: -0.38, w: 0.2, h: 0.1, tone: "accent" },
  ],
  emblem: [
    { u: 0, v: 0.06, w: 0.36, h: 0.25, tone: "accent", turn: Math.PI / 4 },
    { u: 0, v: -0.34, w: 0.7, h: 0.04, tone: "ink" },
    { u: 0, v: 0.4, w: 0.7, h: 0.04, tone: "ink" },
  ],
  compass: [
    { u: 0, v: 0.06, w: 0.5, h: 0.36, tone: "accent", round: true },
    { u: 0, v: 0.06, w: 0.06, h: 0.5, tone: "ink" },
    { u: 0, v: 0.06, w: 0.5, h: 0.04, tone: "ink" },
  ],
  rings: [
    { u: 0, v: 0.05, w: 0.7, h: 0.5, tone: "accent" },
    { u: 0, v: 0.05, w: 0.5, h: 0.36, tone: "ink" },
    { u: 0, v: 0.05, w: 0.3, h: 0.22, tone: "accent" },
  ],
  atom: [
    { u: 0, v: 0.05, w: 0.7, h: 0.05, tone: "accent", turn: Math.PI / 4 },
    { u: 0, v: 0.05, w: 0.7, h: 0.05, tone: "accent", turn: -Math.PI / 4 },
    { u: 0, v: 0.05, w: 0.16, h: 0.12, tone: "ink", round: true },
  ],
};

type Face = { width: number; height: number; place(m: THREE.Mesh, u: number, v: number, turn: number, layer: number): void; geo(w: number, h: number, round: boolean): THREE.BufferGeometry };

function decorate(o: THREE.Object3D, look: BookLook, face: Face): void {
  const tones = { ink: mat(look.ink, { rough: 0.7 }), accent: mat(look.accent, { rough: 0.6 }) };
  for (const [n, k] of MARKS[look.pattern].entries()) {
    const w = Math.min(k.w, 1) * face.width;
    const h = Math.min(k.h, 1) * face.height;
    const m = put(o, face.geo(w, h, !!k.round), tones[k.tone], [0, 0, 0], { name: "prop.cover" });
    face.place(m, k.u * face.width, k.v * face.height, k.turn ?? 0, n * COVER.layer);
  }
}

function group(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export function closedBook(look: BookLook, name = "book"): THREE.Group {
  const o = group(name);
  const q = look.size;
  const cover = mat(look.cover, { rough: 0.8 });
  put(o, G.box(q.t, q.h, q.w), cover, [0, 0, 0], { name: "prop.board" });
  put(o, G.box(q.t - 0.006, q.h - 0.01, q.w - 0.008), mat(C.paper, { rough: 0.8 }), [0, 0, 0.005], { name: "prop.pages" });
  put(o, G.box(q.t + COVER.deep, COVER.spine, COVER.deep), mat(look.ink, { rough: 0.7 }), [0, q.h * 0.3, -q.w / 2], { name: "prop.spine" });
  for (const sx of [-1, 1])
    decorate(o, look, {
      width: q.w,
      height: q.h,
      geo: (w, h, round) => (round ? G.cyl(Math.min(w, h) / 2, Math.min(w, h) / 2, COVER.deep, 16) : G.box(COVER.deep, h, w)),
      place: (m, u, v, turn, layer) => {
        m.position.set(sx * (q.t / 2 + COVER.lift + layer), v, u);
        if (m.geometry.type === "CylinderGeometry") m.rotation.set(0, 0, Math.PI / 2);
        else m.rotation.set(turn, 0, 0);
      },
    });
  return o;
}

export function bookHalf(look: BookLook, name = "book_half"): THREE.Group {
  const o = group(name);
  const q = pageOf(look.size);
  const pages = 0.01;
  put(o, G.box(q.w, COVER.board, q.h), mat(look.cover, { rough: 0.85 }), [q.w / 2, -pages - COVER.board / 2, 0], { name: "prop.board" });
  put(o, G.box(q.w - 0.008, pages, q.h - 0.012), mat(C.paper, { rough: 0.8 }), [q.w / 2 - 0.002, -pages / 2, 0], { name: "prop.pages" });
  decorate(o, look, {
    width: q.w,
    height: q.h,
    geo: (w, h, round) => (round ? G.cyl(Math.min(w, h) / 2, Math.min(w, h) / 2, COVER.deep, 16) : G.box(w, COVER.deep, h)),
    place: (m, u, v, turn, layer) => {
      m.position.set(q.w / 2 + u, -pages - COVER.board - COVER.lift - layer, v);
      if (m.geometry.type !== "CylinderGeometry") m.rotation.set(0, turn, 0);
    },
  });
  return o;
}

export function loosePage(look: BookLook, name = "book_page"): THREE.Group {
  const o = group(name);
  const q = pageOf(look.size);
  put(o, G.box(q.w - 0.01, 0.003, q.h - 0.014), mat(C.paper, { rough: 0.8 }), [(q.w - 0.01) / 2, 0, 0], { name: "prop.page" });
  return o;
}

export const PROPS: Record<string, PropBuild> = Object.fromEntries([
  ["book_half", () => bookHalf(DEFAULT_BOOK)],
  ...Object.entries(BOOK_LOOKS).flatMap(([genre, look]) => [
    [`book.${genre}`, () => closedBook(look, `book.${genre}`)],
    [`book_half.${genre}`, () => bookHalf(look, `book_half.${genre}`)],
    [`book_page.${genre}`, () => loosePage(look, `book_page.${genre}`)],
  ]),
]);

addProps(PROPS);
