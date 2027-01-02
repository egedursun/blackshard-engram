import * as THREE from "three";
import { TONES } from "../scene/theme";
import { CHESS_STOOL_BACK, CHESS_TOP } from "./corridor";
import { ASIDE, SEAT_HEIGHT, seatExtra, stool } from "./furniture";
import { mergeSafe } from "../scene/geometry";
import { C, G, M, block, lensProfile, mat, put, shared } from "./kit";
import { toLocal } from "./place";
import type { Extra, ModelSpec, Placement, Size } from "./spec";

const T = TONES.go;

// The Go table is a late item (items/late.ts LATE_ITEMS): its model loads after the screen starts, so the startup
// bundle stays within its budget; it is placed exactly as the game room's startup items are.

// The board is a kaya slab on the table top; its grid is inlaid: every line is a strip sunk `inlay.sink` into the kaya
// with its top just proud of it (`across`, the lines running along the board `along`, the hoshi dots `hoshi`, each clear
// of the one below by more than the coplanar gap), so no line fights the kaya or another line for depth. A stone rests
// on the grid (`stone.rest` over the kaya, above the hoshi and the contact shadow it casts, `stone.shade`, a disc `halo`
// times its radius), a lens `stone.h` times its radius thick, `stone.fill` of the point pitch across. The bowls (go-ke)
// are turned and open, their stones showing at the mouth (`bowl.heap` under the rim); each one's lid lies upturned
// beside it, on the player's right past the board's edge, and holds the stones that player has captured.
export const GO_TABLE = {
  top: CHESS_TOP,
  slab: { w: 0.46, d: 0.49, h: 0.05 },
  grid: { w: 0.414, d: 0.444 },
  line: 0.0014,
  inlay: { sink: 0.001, across: 0.0004, along: 0.0009, hoshi: 0.0014 },
  stone: { fill: 0.47, h: 0.74, shade: 0.0019, rest: 0.0022, halo: 1.14 },
  bowl: { r: 0.064, h: 0.066, mouth: 0.041, heap: 0.008, x: 0.27, z: 0.31 },
  lid: { r: 0.06, h: 0.016, floor: 0.0068, x: 0.31, z: 0.14 },
  sizes: [9, 13, 19] as const,
  shown: 19,
};

export function goSurface(): number {
  return GO_TABLE.top + GO_TABLE.slab.h;
}

// Where a stone's underside rests: on the inlaid grid, clear of its highest dot and of the shadow under it.
export function goStoneBase(): number {
  return goSurface() + GO_TABLE.stone.rest;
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
  return G.lathe(`go.stone.${r.toFixed(4)}`, lensProfile(r, r * GO_TABLE.stone.h), 8);
}

// The soft shadow a stone casts on the kaya: a dark disc a little wider than the stone, lying flat (its own matrix
// turns it face up), under the stone's lens.
export function goShadowGeometry(r: number): THREE.BufferGeometry {
  return G.facetDisc(r * GO_TABLE.stone.halo);
}

export const GO_STONE_MATS = {
  b: () => mat(T.slate, { rough: 0.26 }),
  w: () => mat(T.shell, { rough: 0.34 }),
  shadow: () => mat(T.contact, { rough: 1, opacity: 0.4 }),
};

const FACE_UP = new THREE.Matrix4().makeRotationX(-Math.PI / 2);

// A stone's matrix (and its shadow's) at board point (x, z) in the board's frame, `y` its underside.
export function goStoneMatrix(out: THREE.Matrix4, x: number, y: number, z: number): THREE.Matrix4 {
  return out.makeTranslation(x, y, z);
}

export function goShadowMatrix(out: THREE.Matrix4, x: number, z: number): THREE.Matrix4 {
  return out.makeTranslation(x, goSurface() + GO_TABLE.stone.shade, z).multiply(FACE_UP);
}

export function goGrid(size: number, name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const y = goSurface();
  const L = GO_TABLE;
  const I = L.inlay;
  const ink = mat(T.line, { rough: 0.8 });
  const half = { x: L.grid.w / 2, z: L.grid.d / 2 };
  const pitch = goPitch(size);
  const across = new THREE.InstancedMesh(G.box(L.grid.w + L.line, I.sink + I.across, L.line), ink, size);
  const along = new THREE.InstancedMesh(G.box(L.line, I.sink + I.along, L.grid.d + L.line), ink, size);
  across.name = `${name}.line`;
  along.name = `${name}.line`;
  const m = new THREE.Matrix4();
  for (let k = 0; k < size; k++) {
    across.setMatrixAt(k, m.makeTranslation(0, y - I.sink + (I.sink + I.across) / 2, -half.z + k * pitch.z));
    along.setMatrixAt(k, m.makeTranslation(-half.x + k * pitch.x, y - I.sink + (I.sink + I.along) / 2, 0));
  }
  g.add(across, along);
  const stars = hoshiOf(size);
  const dot = new THREE.InstancedMesh(G.cyl(L.line * 2.4, L.line * 2.4, I.sink + I.hoshi, 8), mat(T.hoshi, { rough: 0.8 }), stars.length);
  dot.name = `${name}.hoshi`;
  stars.forEach((p, i) => {
    const [x, z] = goPoint(p, size);
    dot.setMatrixAt(i, m.makeTranslation(x, y - I.sink + (I.sink + I.hoshi) / 2, z));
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

// A go-ke in profile, from the middle of its foot round the outside, over the rim and down the inside to the stones:
// a squat turned bowl widest under its middle, drawn in to a mouth with a rounded lip.
function bowlProfile(): [number, number][] {
  const B = GO_TABLE.bowl;
  const r = B.r;
  const h = B.h;
  const m = B.mouth;
  return [
    [0, 0],
    [r * 0.56, 0],
    [r * 0.62, h * 0.05],
    [r * 0.86, h * 0.2],
    [r, h * 0.44],
    [r * 0.95, h * 0.66],
    [r * 0.8, h * 0.86],
    [m + 0.004, h * 0.97],
    [m + 0.002, h],
    [m, h],
    [m - 0.001, h - B.heap - 0.004],
    [0, h - B.heap - 0.004],
  ];
}

// The lid turned over, in profile: it rests on its flat top, its rim up, a shallow dish for the captured stones.
function lidProfile(): [number, number][] {
  const L = GO_TABLE.lid;
  const r = L.r;
  const h = L.h;
  return [
    [0, 0],
    [r * 0.56, 0],
    [r * 0.82, h * 0.26],
    [r * 0.96, h * 0.62],
    [r, h],
    [r * 0.92, h],
    [r * 0.84, h * 0.7],
    [r * 0.6, h * 0.4],
    [0, h * 0.34],
  ];
}

// A moved copy of a shared geometry, as a plain BufferGeometry (cloning a LatheGeometry rebuilds it at its defaults).
function moved(geo: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  return new THREE.BufferGeometry().copy(geo).applyMatrix4(m);
}

// The stones showing at a bowl's mouth, in the bowl's frame, all in one mesh: the heap's top level with seven stones
// lying on it, a few tipped. Each bowl has its own (separate meshes, each at its bowl: a mesh spanning both bowls
// would be one box over the whole board to everything that reads the room by its meshes' boxes); fx swaps the two
// when the engram plays white.
export function bowlStones(): THREE.BufferGeometry {
  return shared("go.bowl.stones", () => {
    const B = GO_TABLE.bowl;
    const r = goStoneRadius(GO_TABLE.shown);
    const h = r * GO_TABLE.stone.h;
    const y = B.h - B.heap;
    const heap = moved(G.facetDisc(B.mouth - 0.001), new THREE.Matrix4().makeTranslation(0, y, 0).multiply(FACE_UP));
    const stone = goStoneGeometry(r);
    const lay: [number, number, number, number, number][] = [[0, 0, h * 0.1, 0, 0]];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      lay.push([Math.cos(a) * r * 2.02, Math.sin(a) * r * 2.02, -h * (0.35 + 0.1 * (k % 3)), 0.22 * Math.sin(a * 3), 0.22 * Math.cos(a * 2)]);
    }
    const stones = lay.map(([dx, dz, dy, rx, rz]) => moved(stone, new THREE.Matrix4().makeTranslation(dx, y + dy, dz).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)))));
    return mergeSafe([heap, ...stones]);
  });
}

// Where bowl `side` stands on the table (+1 the engram's, -1 the other player's), the table top under it.
export function bowlSpot(side: 1 | -1): THREE.Vector3Tuple {
  return [side * GO_TABLE.bowl.x, GO_TABLE.top, side * GO_TABLE.bowl.z];
}

// Where the captured stones lie in a lid (its centre's frame): one in the middle and six round it, then a second layer
// over the gaps; `n` of them.
export function lidSpots(n: number): [number, number, number][] {
  const r = goStoneRadius(GO_TABLE.shown);
  const h = r * GO_TABLE.stone.h;
  const out: [number, number, number][] = [];
  for (let layer = 0; layer < 2 && out.length < n; layer++) {
    const ring = layer === 0 ? r * 2.12 : r * 1.2;
    const y = GO_TABLE.lid.floor + layer * h * 0.78;
    if (layer === 0) out.push([0, y, 0]);
    for (let k = 0; k < (layer === 0 ? 6 : 3) && out.length < n; k++) {
      const a = (k / (layer === 0 ? 6 : 3)) * Math.PI * 2 + layer * 0.5;
      out.push([Math.cos(a) * ring, y, Math.sin(a) * ring]);
    }
  }
  return out.slice(0, n);
}

export const GO_LID_MAX = lidSpots(99).length;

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
  for (const side of [1, -1] as const) {
    put(g, G.lathe("go.bowl", bowlProfile(), 8), mat(T.bowl, { rough: 0.5 }), bowlSpot(side), { name: "go.bowl" });
    put(g, G.lathe("go.bowl.lid", lidProfile(), 8), mat(T.bowlLid, { rough: 0.45 }), [side * L.lid.x, L.top, side * L.lid.z], { name: "go.bowl.lid" });
    put(g, bowlStones(), GO_STONE_MATS[side === 1 ? "b" : "w"](), bowlSpot(side), { name: "go.bowl.stones", rot: [0, side === 1 ? 0 : Math.PI, 0] });
  }
  const r = goStoneRadius(L.shown);
  const geo = goStoneGeometry(r);
  const m = new THREE.Matrix4();
  for (const shade of ["b", "w"] as const) {
    const spots = IDLE.filter(([, c]) => c === shade);
    const im = new THREE.InstancedMesh(geo, GO_STONE_MATS[shade](), spots.length);
    im.name = "go.stone";
    im.castShadow = true;
    spots.forEach(([p], i) => {
      const [x, z] = goPoint(p, L.shown);
      im.setMatrixAt(i, goStoneMatrix(m, x, goStoneBase(), z));
    });
    g.add(im);
  }
  const shadow = new THREE.InstancedMesh(goShadowGeometry(r), GO_STONE_MATS.shadow(), IDLE.length);
  shadow.name = "go.stone.shadow";
  shadow.castShadow = false;
  IDLE.forEach(([p], i) => {
    const [x, z] = goPoint(p, L.shown);
    shadow.setMatrixAt(i, goShadowMatrix(m, x, z));
  });
  g.add(shadow);
  return g;
}

// The Go stools' top is 0.43 m square (the chess stool's is 0.34). Leant and slid forward over a 19x19 board's far rows
// (anim/kits/gameroom/go.ts GO.over), the seated pelvis comes 26 cm ahead of the stool's middle, past a 34 cm top's
// front edge with nothing under it. The stool itself cannot come further in under the seat (the seated feet are at
// its base's front edge), and a shorter slide leaves the far points out of the arm's reach. A deeper top does not
// come into the shins as a cut game's body rises from a lean (44 cm did).
function goExtras(p: Placement): Extra[] {
  const h = p.item!;
  const [x, z] = toLocal(p, h.stand[0], h.stand[1]);
  return [
    [x, z],
    [-x, -z],
  ].map(([lx, lz]) => seatExtra(p, "go.stool", lx + (lz > 0 ? ASIDE : -ASIDE), lz + (lz > 0 ? CHESS_STOOL_BACK : -CHESS_STOOL_BACK), lz > 0 ? Math.PI : 0, () => stool(SEAT_HEIGHT, C.cushionDeep, 0.43)));
}

export const ITEMS: Record<string, ModelSpec> = {
  go_table: { build: buildGo, extras: goExtras },
};

export const DECOR: Record<string, ModelSpec> = {};
