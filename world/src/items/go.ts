import * as THREE from "three";
import { TONES } from "../scene/theme";
import { CHESS_STOOL_BACK, CHESS_TOP } from "./corridor";
import { ASIDE, SEAT_HEIGHT, seatExtra, stool } from "./furniture";
import { C, FLUSH, G, M, block, mat, put } from "./kit";
import { toLocal } from "./place";
import type { Extra, ModelSpec, Placement, Size } from "./spec";

const T = TONES.go;

export const GO_TABLE = {
  top: CHESS_TOP,
  slab: { w: 0.46, d: 0.49, h: 0.05 },
  grid: { w: 0.414, d: 0.444 },
  line: 0.0014,
  lift: 0.0006,
  stone: { fill: 0.47, h: 0.42 },
  bowl: { r: 0.062, h: 0.05, lid: 0.014, x: 0.27, z: 0.31 },
  sizes: [9, 13, 19] as const,
  shown: 19,
};

export function goSurface(): number {
  return GO_TABLE.top + GO_TABLE.slab.h;
}

export function goPitch(size: number): { x: number; z: number } {
  return { x: GO_TABLE.grid.w / (size - 1), z: GO_TABLE.grid.d / (size - 1) };
}

export function goPoint(p: number, size: number): [number, number] {
  const pitch = goPitch(size);
  const col = p % size;
  const row = Math.floor(p / size);
  return [((size - 1) / 2 - col) * pitch.x, (row - (size - 1) / 2) * pitch.z];
}

export function goStoneRadius(size: number): number {
  const pitch = goPitch(size);
  return Math.min(pitch.x, pitch.z) * GO_TABLE.stone.fill;
}

export function hoshiOf(size: number): number[] {
  const edge = size >= 13 ? 3 : 2;
  const far = size - 1 - edge;
  const mid = (size - 1) / 2;
  const lines = size === 19 ? [edge, mid, far] : [edge, far];
  const out = lines.flatMap((r) => lines.map((c) => r * size + c));
  if (size !== 19) out.push(mid * size + mid);
  return out;
}

export function goStoneGeometry(r: number): THREE.BufferGeometry {
  const h = r * GO_TABLE.stone.h;
  return G.lathe(`go.stone.${r.toFixed(4)}`, [
    [0, 0],
    [r * 0.62, h * 0.08],
    [r, h * 0.5],
    [r * 0.62, h * 0.92],
    [0, h],
  ], 16);
}

export function goGrid(size: number, name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const y = goSurface();
  const L = GO_TABLE;
  const ink = mat(T.line, { rough: 0.8 });
  const half = { x: L.grid.w / 2, z: L.grid.d / 2 };
  const pitch = goPitch(size);
  const across = new THREE.InstancedMesh(G.box(L.grid.w + L.line, L.lift, L.line), ink, size);
  const along = new THREE.InstancedMesh(G.box(L.line, L.lift, L.grid.d + L.line), ink, size);
  across.name = `${name}.line`;
  along.name = `${name}.line`;
  const m = new THREE.Matrix4();
  for (let k = 0; k < size; k++) {
    across.setMatrixAt(k, m.makeTranslation(0, y + L.lift / 2, -half.z + k * pitch.z));
    along.setMatrixAt(k, m.makeTranslation(-half.x + k * pitch.x, y + L.lift / 2 + FLUSH, 0));
  }
  g.add(across, along);
  const stars = hoshiOf(size);
  const dot = new THREE.InstancedMesh(G.cyl(L.line * 2.4, L.line * 2.4, L.lift, 8), mat(T.hoshi, { rough: 0.8 }), stars.length);
  dot.name = `${name}.hoshi`;
  stars.forEach((p, i) => {
    const [x, z] = goPoint(p, size);
    dot.setMatrixAt(i, m.makeTranslation(x, y + L.lift / 2 + FLUSH * 2, z));
  });
  g.add(dot);
  return g;
}

const IDLE: [number, "b" | "w"][] = [
  [72, "b"],
  [288, "w"],
  [60, "b"],
  [300, "w"],
  [116, "b"],
  [244, "w"],
  [97, "b"],
];

function bowl(g: THREE.Group, x: number, z: number, dark: boolean): void {
  const B = GO_TABLE.bowl;
  const y = GO_TABLE.top;
  put(g, G.cyl(B.r * 0.86, B.r * 0.7, B.h * 0.25, 8), mat(T.bowl, { rough: 0.55 }), [x, y + B.h * 0.125, z], { name: "go.bowl" });
  put(g, G.cyl(B.r, B.r * 0.86, B.h * 0.75, 8), mat(T.bowl, { rough: 0.55 }), [x, y + B.h * 0.25 + B.h * 0.375, z], { name: "go.bowl" });
  put(g, G.cyl(B.r * 0.94, B.r, B.lid, 8), mat(T.bowlLid, { rough: 0.5 }), [x, y + B.h + B.lid / 2, z], { name: "go.bowl.lid" });
  put(g, G.cyl(B.r * 0.3, B.r * 0.3, B.lid * 0.5, 8), dark ? M.ink() : M.white(), [x, y + B.h + B.lid + B.lid * 0.25, z], { name: "go.bowl.knob" });
}

function buildGo(s: Size): THREE.Group {
  const g = new THREE.Group();
  const L = GO_TABLE;
  const top = Math.min(s.w, s.d) - 0.02;
  block(g, 0.5, 0.035, 0.5, M.shell(), [0, 0, 0], { name: "go.foot" });
  block(g, 0.44, 0.006, 0.44, M.trim(), [0, 0.035, 0], { sharp: true, name: "go.foot" });
  block(g, 0.11, L.top - 0.16, 0.11, M.shell(), [0, 0.041, 0], { name: "go.column" });
  put(g, G.box(0.114, 0.008, 0.114), M.glow(T.rim, 1.0), [0, 0.16, 0], { name: "glow.go" });
  block(g, 0.24, 0.04, 0.24, M.shell(), [0, L.top - 0.125, 0], { name: "go.collar" });
  block(g, top - 0.06, 0.03, top - 0.06, M.trim(), [0, L.top - 0.085, 0], { name: "go.apron" });
  block(g, top, 0.045, top, M.shell(), [0, L.top - 0.045, 0], { name: "go.top" });
  put(g, G.box(top - 0.03, 0.006, 0.012), M.glow(T.rim, 0.8), [0, L.top - 0.03, top / 2 - 0.005], { name: "glow.go" });
  put(g, G.box(top - 0.03, 0.006, 0.012), M.glow(T.rim, 0.8), [0, L.top - 0.03, -top / 2 + 0.005], { name: "glow.go" });
  block(g, L.slab.w, L.slab.h - 0.008, L.slab.d, mat(T.kayaSide, { rough: 0.6 }), [0, L.top, 0], { name: "go.slab" });
  block(g, L.slab.w - 0.004, 0.008, L.slab.d - 0.004, mat(T.kaya, { rough: 0.55 }), [0, L.top + L.slab.h - 0.008, 0], { sharp: true, name: "go.surface" });
  g.add(goGrid(L.shown, "go.grid"));
  bowl(g, L.bowl.x, L.bowl.z, true);
  bowl(g, -L.bowl.x, -L.bowl.z, false);
  const r = goStoneRadius(L.shown);
  const geo = goStoneGeometry(r);
  const m = new THREE.Matrix4();
  for (const shade of ["b", "w"] as const) {
    const spots = IDLE.filter(([, c]) => c === shade);
    const im = new THREE.InstancedMesh(geo, shade === "b" ? M.ink() : M.white(), spots.length);
    im.name = "go.stone";
    im.castShadow = true;
    spots.forEach(([p], i) => {
      const [x, z] = goPoint(p, L.shown);
      im.setMatrixAt(i, m.makeTranslation(x, goSurface() + FLUSH * 3, z));
    });
    g.add(im);
  }
  return g;
}

// The Go stools' top (metres square; the chess stool's is 0.34). Leant and slid forward over a 19x19 board's far rows
// (anim/kits/gameroom/go.ts GO.over), the seated pelvis comes 26 cm ahead of the stool's middle, past a 34 cm top's
// front edge with nothing under it. The stool itself cannot come further in under the seat (the seated feet are at
// its base's front edge), and a shorter slide leaves the far points out of the arm's reach. A deeper top does not
// come into the shins as a cut game's body rises from a lean (44 cm did).
export const GO_STOOL_TOP = 0.43;

function goExtras(p: Placement): Extra[] {
  const h = p.item!;
  const [x, z] = toLocal(p, h.stand[0], h.stand[1]);
  return [
    [x, z],
    [-x, -z],
  ].map(([lx, lz]) => seatExtra(p, "go.stool", lx + (lz > 0 ? ASIDE : -ASIDE), lz + (lz > 0 ? CHESS_STOOL_BACK : -CHESS_STOOL_BACK), lz > 0 ? Math.PI : 0, () => stool(SEAT_HEIGHT, C.cushionDeep, GO_STOOL_TOP)));
}

export const ITEMS: Record<string, ModelSpec> = {
  go_table: { build: buildGo, extras: goExtras },
};

export const DECOR: Record<string, ModelSpec> = {};
