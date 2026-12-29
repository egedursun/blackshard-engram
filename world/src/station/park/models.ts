import * as THREE from "three";
import { G, mat as kitMat, put } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { PARK_DIMS as D } from "./dims";

// The park's furniture, equipment and water (placeholder massing; the finished models replace these boxes).
// Two surfaces only, matte and lit, both ones the house already draws.
const matte = (c: string) => kitMat(c, { rough: 0.6 });
const block = (s: Size, h: number, c: string) => {
  const g = new THREE.Group();
  put(g, G.box(s.w, h, s.d), matte(c), [0, h / 2, 0], { name: "park.block" });
  return g;
};

export const ITEMS: Record<string, ModelSpec> = {
  park_bench: { build: (s) => block(s, D.bench.seat, "#8a6a48"), front: "south" },
  park_lawn: { build: (s) => block(s, 0.004, "#6f9e52"), front: "south" },
  park_picnic: { build: (s) => block(s, 0.004, "#6f9e52"), front: "south" },
  park_mat: { build: (s) => block(s, 0.004, "#6f9e52"), front: "south" },
  park_mat_rack: { build: (s) => block(s, D.matRack.top, "#7a5c40"), front: "south" },
  park_kiosk: { build: (s) => block(s, D.kiosk.roof, "#b98d60"), front: "south" },
  park_book_shelf: { build: (s) => block(s, D.bookShelf.top, "#6e4a32"), front: "south" },
  park_pull_up_bar: { build: (s) => block(s, D.pullUp.bar, "#5a6068"), front: "south" },
  park_parallel_bars: { build: (s) => block(s, D.parallel.height, "#5a6068"), front: "south" },
  park_stretch: { build: (s) => block(s, D.stretch.high, "#5a6068"), front: "south" },
  park_track: { build: (s) => block(s, D.trackPost.h, "#c4673f"), front: "south" },
  park_trail: { build: (s) => block(s, D.trail.h, "#2f5b48"), front: "south" },
};

export const DECOR: Record<string, ModelSpec> = {
  "park citi": { build: (s) => block(s, 0.7, "#3d7a3a"), front: "south" },
  "park goleti": { build: (s) => block(s, 0.3, "#4a8fb8"), front: "south" },
  "park kamis tarhi": { build: (s) => block(s, 0.8, "#7a9a4a"), front: "south" },
  "park kapi saksisi": { build: (s) => block(s, 0.6, "#556b2f"), front: "south" },
};
