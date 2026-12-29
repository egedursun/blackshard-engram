import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { solve, type Frame, type Held } from "../../anim/frame";
import { glided, glideFrom, type Glide } from "../../live/catchup";
import { smooth } from "../../anim/sequence";
import { KIT } from "../../anim/kits/kafe/kitchen";
import { BUFFET_DIMS } from "../../anim/kits/plaj/buffet-dims";
import { GUEST, HANDOVER, clearSeconds, plajOrderOf, prepSeconds, timesOf, type PlajOrder } from "../../anim/kits/plaj/buffet-plan";
import { levelAt } from "../../anim/kits/plaj/buffet-guest";
import { BEACH_MEAL_IDS } from "../../anim/kits/plaj/buffet-plan";
import {
  BIN,
  CABINET,
  STACK,
  COUNTER_YAW,
  ICE,
  binFront,
  clearFrame,
  clearMoments,
  counterSpot,
  cutleryBase,
  doorX,
  emptiesHeld,
  homeFrame,
  homeSeconds,
  idleFrame,
  lidFront,
  orderHeld,
  placeSpot,
  kioskStrips,
  restHeld,
  robotFrame,
  robotMoments,
  traySlot,
  BUFFET_SOUNDS,
  type Kiosk,
  type Place,
} from "../../anim/kits/plaj/buffet-robot";
import { PLAJ_CLOCK, PLAJ_STATES } from "../../anim/kits/plaj/states";
import type { FxState } from "../../anim/kits/types";
import { applyPose } from "../../character/pose";
import { buildRobotRig, type RobotRig } from "../../character/robot";
import { cloneMaterials, fade } from "../../fx/glow";
import { heldLayer, type HeldLayer } from "../../fx/held";
import { TRAY, TRAY_FOOD } from "../../fx/props/plaj-buffet";
import { M, mat } from "../../items/kit";
import { buildProp } from "../../fx/props";
import { materialClass } from "../../scene/instancer";
import { station, type Venue } from "../layout";
import { KafeSound } from "../kafe/sound";
import { toWorld } from "../kafe/service";
import type { PlajPart } from "./part";
import { BUFFET_TONES as T } from "./buffet-models";

// The beach buffet's kiosk layer: the equipment on the back fitting (the café's drinks line measures, the ice cream
// well, the board and its shelves, the cutlery pot, the dish return, the cold cabinet with its trays and snacks), the
// cabinet's two sliding doors and the well's lid, and the kiosk robot. The robot is a pure function of time on the
// house robot rig, driven by the lounger orders' live state (anim/kits/plaj/states.ts PLAJ_STATES): it makes the
// order from the moment the engram has ordered, sets it on the counter at the exact moment the engram's move takes
// it, and clears the empties from the counter's west end when it is free. It never leaves its corridor behind the
// counter.

export type KioskEntry = { id: string; counter: string; kiosk: Kiosk };

export function kioskOf(v: Venue): KioskEntry | null {
  const g = station as unknown as { service?: (KioskEntry & { venue?: string })[] };
  return (g.service ?? []).find((s) => s.venue === v.id && "kiosk" in s) ?? null;
}

const paint = (surface: "matte" | "lit" | "metal" | "glass" | "frosted", color: string) => ({ surface, color });
const tone = {
  steel: () => paint("metal", T.steel),
  steelDeep: () => paint("metal", T.steelDeep),
  brass: () => paint("metal", "#c99b5b"),
  teak: () => paint("matte", T.teak),
  teakDeep: () => paint("matte", T.teakDeep),
  stone: () => paint("matte", T.stone),
  white: () => paint("matte", T.white),
  sea: () => paint("matte", T.sea),
  ink: () => paint("matte", T.ink),
  ceramic: () => paint("matte", "#f3efe6"),
  glass: () => paint("glass", T.glass),
  frosted: () => paint("frosted", T.white),
  lamp: () => paint("lit", T.lamp),
  ice: (k: number) => paint("matte", ["#c9e3b3", "#f6ead2", "#f2b8c0"][k % 3]),
  stock: (k: number) => paint("matte", [T.sea, "#e0a24a", "#d65f4a", T.white, "#7fb36a", T.sand][k % 6]),
};

const cz = (b: [number, number, number, number]) => (b[1] + b[3]) / 2;
const cx = (b: [number, number, number, number]) => (b[0] + b[2]) / 2;

// The static equipment as boxes, each named for what it is, with its surface class and colour: the kiosk draws them
// in one mesh per surface class (KioskMeshes).
export type Surface = "matte" | "metal" | "glass" | "frosted" | "lit";
export type Piece = { name: string; cls: Surface; color: string; box: [number, number, number, number, number, number] };

function equipment(k: Kiosk, out: Piece[] = []): void {
  let name = "plaj.buffet.kit";
  const cub = (p: ReturnType<typeof tone.steel>, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    out.push({ name, cls: p.surface, color: p.color, box: [x0, y0, z0, x1, y1, z1] });
  };
  const named = (n: string) => (name = `plaj.buffet.kit.${n}`);
  const D = k.drinks;
  const x0 = cx(D);
  // The drinks line's own centre line (the café station box, a little forward), and the work top's.
  const zd = cz(D);
  const z0 = cz(k.back);
  const y = KIT.top;
  const box = (p: ReturnType<typeof tone.steel>, x: number, w: number, y0: number, h: number, z: number, d: number) => cub(p, x - w / 2, y0, z - d / 2, x + w / 2, y0 + h, z + d / 2);
  named("rack");
  // The glasses, two by two on a teak tray on the top between the blender and the fountain (nothing hangs over the
  // top: the robot leans over everything it works at).
  const G = STACK.glass;
  box(tone.teakDeep(), k.glasses, 0.26, y, STACK.rack, z0 + (G.front + G.back) / 2, 0.26);
  named("glass");
  for (const dz of [G.front, G.back]) for (const dx of [-G.dx, G.dx]) box(tone.glass(), k.glasses + dx, 0.06, y + STACK.rack, 0.11, z0 + dz, 0.06);
  named("blender");
  // The blender's motor base and its button (the jar on it is drawn by the robot's layer).
  box(tone.ink(), x0 + KIT.drinks.blender, 0.16, y, 0.12, zd + KIT.blender.z, 0.16);
  box(tone.brass(), x0 + KIT.drinks.blender, 0.05, y + 0.035, 0.03, zd + KIT.blender.z + 0.086, 0.012);
  named("fountain");
  // The drinks fountain: tower, arm, nozzle over a drip grate, and the lever the robot holds down.
  const fx = x0 + KIT.drinks.fountain;
  box(tone.steel(), fx, 0.34, y, 0.48, zd - 0.13, 0.3);
  box(tone.ink(), fx, 0.1, 1.2, 0.04, zd + 0.08, 0.13);
  box(tone.brass(), fx, 0.03, 1.18, 0.02, zd + 0.13, 0.03);
  named("lever");
  box(tone.brass(), fx, 0.03, 1.25, 0.1, zd + 0.16, 0.02);
  named("grate");
  box(tone.ink(), fx, 0.2, y, 0.012, zd + 0.1, 0.16);
  // Its lit panel: drawn with the back fitting (buffet-models.ts), in the station's own batches.
  cub(tone.lamp(), ...kioskStrips(k).fountain);
  named("bin");
  // The dish return: a steel box with a slot in its front.
  const B = k.bin;
  const bz = binFront(k) - B.d / 2;
  const top = y + B.depth;
  cub(tone.steelDeep(), B.x - B.w / 2, y, bz - B.d / 2, B.x + B.w / 2, y + BIN.wall, bz + B.d / 2);
  cub(tone.steel(), B.x - B.w / 2, top - BIN.wall, bz - B.d / 2, B.x + B.w / 2, top, bz + B.d / 2);
  cub(tone.steel(), B.x - B.w / 2, y + BIN.wall, bz - B.d / 2, B.x + B.w / 2, top - BIN.wall, bz - B.d / 2 + BIN.wall);
  for (const s of [-1, 1]) cub(tone.steel(), B.x + s * (B.w / 2) - (s > 0 ? BIN.wall : 0), y + BIN.wall, bz - B.d / 2 + BIN.wall, B.x + s * (B.w / 2) + (s < 0 ? BIN.wall : 0), top - BIN.wall, bz + B.d / 2);
  cub(tone.steel(), B.x - B.w / 2 + BIN.wall, y + BIN.wall, bz + B.d / 2 - BIN.wall, B.x + B.w / 2 - BIN.wall, y + BIN.slot[0], bz + B.d / 2);
  cub(tone.steel(), B.x - B.w / 2 + BIN.wall, y + BIN.slot[1], bz + B.d / 2 - BIN.wall, B.x + B.w / 2 - BIN.wall, top - BIN.wall, bz + B.d / 2);
  cub(tone.ink(), B.x - B.w / 2 + BIN.wall + 0.002, y + BIN.wall + 0.002, bz - B.d / 2 + BIN.wall + 0.002, B.x + B.w / 2 - BIN.wall - 0.002, y + BIN.wall + 0.004, bz + B.d / 2 - BIN.wall - 0.002);
  named("tub");
  // The ice cream well: three tubs on the top under a glass hood (the lid is drawn apart, it slides), the house
  // counter's brass posts, and the scoop's cup of water at the front.
  const ix = k.ice.x;
  for (let i = 0; i < 3; i++) {
    const x = ix + ICE.tubs[i];
    box(tone.steel(), x, 0.13, y, 0.05, z0 + ICE.tubZ, 0.13);
    box(tone.ice(i), x, 0.11, y + 0.05, 0.02, z0 + ICE.tubZ, 0.11);
  }
  named("hood");
  const hw = 0.23;
  for (const s of [-1, 1]) cub(tone.glass(), ix + s * hw - 0.004, y, z0 + ICE.lidZ - ICE.lid / 2, ix + s * hw + 0.004, y + ICE.hood, z0 + ICE.lidZ + ICE.lid / 2);
  cub(tone.glass(), ix - hw + 0.004, y, z0 + ICE.lidZ - ICE.lid / 2, ix + hw - 0.004, y + ICE.hood, z0 + ICE.lidZ - ICE.lid / 2 + 0.008);
  for (const s of [-1, 1]) for (const e of [-1, 1]) box(tone.brass(), ix + s * (hw + 0.011), 0.014, y, ICE.hood + 0.016, z0 + ICE.lidZ + e * (ICE.lid / 2 - 0.007), 0.014);
  named("cup");
  box(tone.glass(), k.ice.cup, 0.06, y, ICE.cupH, z0 + ICE.cupZ, 0.06);
  named("board");
  // The prep board, the shelf over it with the plates and bowls, and the cutlery pot with its forks, spoons and
  // chopsticks standing in it.
  box(tone.teakDeep(), k.board.x, k.board.w, y, KIT.boardH, z0 + 0.1, k.board.d);
  named("plate");
  for (let n = 0; n < STACK.plates; n++) box(tone.ceramic(), k.plates, 0.22, y + n * STACK.plate, 0.012, z0 + STACK.z, 0.22);
  named("bowl");
  for (let n = 0; n < STACK.bowls; n++) box(tone.ceramic(), k.bowls, 0.16, y + n * STACK.bowl, 0.06, z0 + STACK.z, 0.16);
  named("cutlery");
  const cut = cutleryBase(k);
  box(tone.sea(), cut[0], 0.09, y, 0.11, cut[2], 0.09);
  for (const [dx, dz, h] of [
    [-0.02, -0.015, 0.21],
    [0.018, -0.012, 0.2],
    [-0.012, 0.02, 0.22],
    [0.02, 0.018, 0.19],
  ] as [number, number, number][])
    box(tone.steel(), cut[0] + dx, 0.012, y + 0.02, h - 0.02, cut[2] + dz, 0.008);
  named("cabinet");
  // The cold cabinet on the top, open-fronted behind its doors: carcass, the divider between the trays and the
  // snacks, the tray shelves, the snack shelves and their stock, the lit strip under its top, the door tracks.
  const C = k.cabinet.box;
  const ch = k.cabinet.height - KIT.top - 0.02;
  const back = C[1] + 0.035;
  const front = C[3] - CABINET.door.back - CABINET.door.t / 2 - 0.004;
  const W = CABINET.wall;
  cub(tone.white(), C[0], y, back, C[0] + W, y + ch, C[3]);
  cub(tone.white(), C[2] - W, y, back, C[2], y + ch, C[3]);
  cub(tone.white(), C[0] + W, y + ch - W, back, C[2] - W, y + ch, C[3]);
  cub(tone.white(), C[0] + W, y, back, C[2] - W, y + 0.03, C[3]);
  cub(tone.steelDeep(), C[0] + W, y + 0.03, back, C[2] - W, y + ch - W, back + 0.015);
  cub(tone.white(), k.cabinet.split - 0.012, y + 0.03, back + 0.015, k.cabinet.split + 0.012, y + ch - W, front);
  named("cabinet.shelf");
  for (const s of CABINET.shelves.west) cub(tone.steel(), C[0] + W, s - 0.012, back + 0.015, k.cabinet.split - 0.012, s, front);
  for (const s of [CABINET.snack.y, ...CABINET.shelves.east]) cub(tone.steel(), k.cabinet.split + 0.012, s - 0.012, back + 0.015, C[2] - W, s, front);
  named("cabinet.stock");
  // The snacks on their shelf, packed two deep, clear of the trays below and above.
  for (let i = 0; i < 6; i++) {
    const x = k.cabinet.split + 0.08 + i * ((C[2] - W - k.cabinet.split - 0.16) / 5);
    for (const dz of [0.1, 0.24]) box(tone.stock(i + (dz > 0.2 ? 1 : 0)), x, 0.07, CABINET.snack.y + 0.001, 0.12 + 0.03 * (i % 2), back + 0.015 + dz, 0.06);
  }
  named("cabinet");
  // The lit strip under its top: drawn with the back fitting, as the fountain's panel.
  cub(tone.lamp(), ...kioskStrips(k).cabinet);
  // The door tracks along the cabinet's foot and head.
  cub(tone.steelDeep(), C[0] + W, y + 0.03, C[3] - CABINET.door.back - CABINET.door.t, C[2] - W, y + 0.045, C[3] - 0.004);
  cub(tone.steelDeep(), C[0] + W, y + ch - W - 0.03, C[3] - CABINET.door.back - CABINET.door.t, C[2] - W, y + ch - W - 0.003, C[3] - 0.004);
}

// The kiosk's equipment as boxes, each named for what it is (for the tests that keep the robot clear of it).
export function kioskPieces(k: Kiosk): Piece[] {
  const out: Piece[] = [];
  equipment(k, out);
  return out;
}

type Box6 = [number, number, number, number, number, number];

// A sliding door's boxes about its own foot centre: a steel frame, its pull bar on its outer edge, and its pane (the
// west door glazed so the trays show through it, the east one frosted over the snacks).
function doorBoxes(k: Kiosk, side: "west" | "east"): Piece[] {
  const C = k.cabinet.box;
  const D = CABINET.door;
  const w = side === "west" ? k.cabinet.split - C[0] - CABINET.wall + 0.01 : C[2] - k.cabinet.split - CABINET.wall + 0.01;
  const h = D.h;
  const t = D.t;
  const f = 0.035;
  const name = `plaj.buffet.door.${side}`;
  const steel = tone.steel();
  const bar = side === "west" ? -w / 2 + D.pull : w / 2 - D.pull;
  const out: Piece[] = [
    { name, cls: "metal", color: steel.color, box: [-w / 2, 0, -t / 2, w / 2, f, t / 2] },
    { name, cls: "metal", color: steel.color, box: [-w / 2, h - f, -t / 2, w / 2, h, t / 2] },
    { name, cls: "metal", color: steel.color, box: [-w / 2, f, -t / 2, -w / 2 + f, h - f, t / 2] },
    { name, cls: "metal", color: steel.color, box: [w / 2 - f, f, -t / 2, w / 2, h - f, t / 2] },
    { name, cls: "metal", color: tone.brass().color, box: [bar - 0.01, D.bar - KIT.top - 0.16, t / 2, bar + 0.01, D.bar - KIT.top + 0.16, t / 2 + 0.03] },
  ];
  out.push({ name, cls: side === "west" ? "glass" : "frosted", color: side === "west" ? T.glass : T.white, box: [-w / 2 + f, f, -0.003, w / 2 - f, h - f, 0.003] });
  return out;
}

// A cold tray's boxes about its base (the prop plaj.tray's shape as boxes: floor, walls, ears) and its food fill.
function trayBoxes(id: string): Piece[] {
  const T0 = TRAY;
  const name = "plaj.buffet.trays";
  const steel = tone.steel().color;
  const m = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Piece => ({ name, cls: "metal", color: steel, box: [x0, y0, z0, x1, y1, z1] });
  const top = T0.h - T0.food;
  const ex = T0.w / 2 + T0.ear.w;
  return [
    // (the floor inside the walls, so no two faces of one tray lie on each other)
    m(-T0.w / 2 + T0.wall, 0, -T0.d / 2 + T0.wall, T0.w / 2 - T0.wall, T0.wall, T0.d / 2 - T0.wall),
    m(-T0.w / 2, 0, -T0.d / 2, T0.w / 2, T0.h, -T0.d / 2 + T0.wall),
    m(-T0.w / 2, 0, T0.d / 2 - T0.wall, T0.w / 2, T0.h, T0.d / 2),
    m(-T0.w / 2, 0, -T0.d / 2 + T0.wall, -T0.w / 2 + T0.wall, T0.h, T0.d / 2 - T0.wall),
    m(T0.w / 2 - T0.wall, 0, -T0.d / 2 + T0.wall, T0.w / 2, T0.h, T0.d / 2 - T0.wall),
    m(-ex, T0.h - T0.ear.h, -T0.ear.d / 2, -T0.w / 2, T0.h, T0.ear.d / 2),
    m(T0.w / 2, T0.h - T0.ear.h, -T0.ear.d / 2, ex, T0.h, T0.ear.d / 2),
    { name: `${name}.food`, cls: "matte", color: TRAY_FOOD[id], box: [-T0.w / 2 + T0.wall + 0.001, T0.wall, -T0.d / 2 + T0.wall + 0.001, T0.w / 2 - T0.wall - 0.001, top, T0.d / 2 - T0.wall - 0.001] },
  ];
}

// The kiosk's whole equipment, still and moving, as one mesh per surface class (the house's class materials, coloured
// per vertex, as the café's merged shell): the fittings, the cabinet, its two doors, the ice cream well's lid, the ten
// cold trays, and the blender jar's base parts and the scoop at rest. Five meshes; the matte and metal ones cast the
// kiosk's shadow, the sheer ones and the lit strips cast none (as the merged shell's). A moving box (a door, the lid,
// a tray) is written again into its mesh when it moves; a tray out of its slot and the tools off their rest are drawn
// by the robot instead, and the jar's glass, a material of its own, is its own small mesh.
const UNIT = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
const UNIT_N = UNIT.getAttribute("position").count;

class KioskMeshes {
  readonly meshes: THREE.Mesh[] = [];
  private readonly by = new Map<Surface, { mesh: THREE.Mesh; pos: Float32Array; boxes: number; rest: number }>();
  private readonly slots: { cls: Surface; at: number }[] = [];
  private readonly dirty = new Set<Surface>();
  private restShown = true;

  constructor(pieces: Piece[], rest: Map<Surface, THREE.BufferGeometry[]>) {
    const list = new Map<Surface, Piece[]>();
    for (const p of pieces) list.set(p.cls, [...(list.get(p.cls) ?? []), p]);
    for (const cls of new Set<Surface>([...list.keys(), ...rest.keys()])) {
      const boxes = list.get(cls) ?? [];
      const extra = rest.get(cls) ?? [];
      const restN = extra.reduce((a, g) => a + g.getAttribute("position").count, 0);
      const n = boxes.length * UNIT_N + restN;
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      const un = UNIT.getAttribute("normal").array as Float32Array;
      boxes.forEach((p, i) => {
        nor.set(un, i * UNIT_N * 3);
        const c = new THREE.Color(cls === "glass" || cls === "frosted" ? "#ffffff" : p.color);
        for (let v = 0; v < UNIT_N; v++) col.set([c.r, c.g, c.b], (i * UNIT_N + v) * 3);
        this.slots.push({ cls, at: i * UNIT_N });
      });
      let o = boxes.length * UNIT_N * 3;
      for (const g of extra) {
        pos.set(g.getAttribute("position").array as Float32Array, o);
        nor.set(g.getAttribute("normal").array as Float32Array, o);
        col.set(g.getAttribute("color").array as Float32Array, o);
        o += g.getAttribute("position").count * 3;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const mesh = new THREE.Mesh(geo, KioskMeshes.material(cls));
      mesh.name = `plaj.buffet.${cls}`;
      // The fittings stand between the counter and the back fitting (station models, which cast the kiosk's shadow),
      // so their own shadows fall on the kiosk's floor out of sight: none, which keeps the station in its draw budget.
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.by.set(cls, { mesh, pos, boxes: boxes.length * UNIT_N, rest: restN });
      this.meshes.push(mesh);
    }
    pieces.forEach((p, i) => this.place(i, p.box));
    this.settle();
    // The doors slide and the trays come out within the kiosk: one bound, taken with everything in place.
    for (const { mesh } of this.by.values()) {
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.boundingSphere!.radius += 0.5;
    }
  }

  private static material(cls: Surface): THREE.Material {
    if (cls === "glass") return M.glass();
    if (cls === "frosted") return M.frosted();
    if (cls === "lit") return materialClass(mat(T.lamp, { rough: 0.4, glow: 1.0 }))!;
    if (cls === "metal") return materialClass(mat(T.steel, { rough: 0.3, metal: 0.55 }))!;
    return materialClass(mat(T.white, { rough: 0.6 }))!;
  }

  // The n-th piece passed in, set to a box (or folded away to nothing).
  place(n: number, b: Box6 | null): void {
    const s = this.slots[n];
    const e = this.by.get(s.cls)!;
    const u = UNIT.getAttribute("position").array as Float32Array;
    const c = b ? [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2] : [0, 0, 0];
    const k = b ? [Math.max(1e-4, b[3] - b[0]), Math.max(1e-4, b[4] - b[1]), Math.max(1e-4, b[5] - b[2])] : [0, 0, 0];
    for (let v = 0; v < UNIT_N; v++) for (let a = 0; a < 3; a++) e.pos[(s.at + v) * 3 + a] = c[a] + u[v * 3 + a] * k[a];
    this.dirty.add(s.cls);
  }

  // The tools at rest drawn (or left to the robot's copies).
  rest(shown: boolean): void {
    if (shown === this.restShown) return;
    this.restShown = shown;
    for (const e of this.by.values()) if (e.rest) e.mesh.geometry.setDrawRange(0, shown ? e.boxes + e.rest : e.boxes);
  }

  settle(): void {
    for (const cls of this.dirty) this.by.get(cls)!.mesh.geometry.getAttribute("position").needsUpdate = true;
    this.dirty.clear();
  }
}

const shift = (b: Box6, x: number, y: number, z: number): Box6 => [b[0] + x, b[1] + y, b[2] + z, b[3] + x, b[4] + y, b[5] + z];

// The blender jar on its base and the ice cream scoop in its cup, as the props themselves (fx/props) where they rest:
// their solid parts by the kiosk class nearest their own material (to merge into the kiosk's meshes), their glass
// apart with its own material. No shadow: they are small and stand in the kiosk's own shadow.
function restParts(k: Kiosk): { solid: Map<Surface, THREE.BufferGeometry[]>; glass: { geo: THREE.BufferGeometry; material: THREE.Material }[] } {
  const solid = new Map<Surface, THREE.BufferGeometry[]>();
  const glass: { geo: THREE.BufferGeometry; material: THREE.Material }[] = [];
  for (const h of restHeld(k, 0)) {
    const o = buildProp(h.kind);
    const r = h.rot ?? [0, 0, 0];
    o.position.set(h.at![0], h.at![1], h.at![2]);
    o.rotation.set(r[0], r[1], r[2], "YXZ");
    o.updateMatrixWorld(true);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      const mt = m.material as THREE.MeshStandardMaterial;
      const g0 = m.geometry.clone().applyMatrix4(m.matrixWorld);
      const g = g0.index ? g0.toNonIndexed() : g0;
      for (const a of Object.keys(g.attributes)) if (a !== "position" && a !== "normal") g.deleteAttribute(a);
      if (mt.transparent) {
        glass.push({ geo: g, material: mt });
        return;
      }
      const n = g.getAttribute("position").count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([mt.color.r, mt.color.g, mt.color.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const cls: Surface = mt.emissiveIntensity > 0 && mt.emissive.getHex() !== 0 ? "lit" : mt.metalness >= 0.25 ? "metal" : "matte";
      solid.set(cls, [...(solid.get(cls) ?? []), g]);
    });
  }
  return { solid, glass };
}

// The same tools as props of their own, drawn only over a hand-over: fading out under the robot's copies as one is
// taken up, and in over them as both are set back (HANDOVER), the kiosk's still copy hidden meanwhile.
function restCopy(k: Kiosk): { group: THREE.Group; fade(q: number): void } {
  const group = new THREE.Group();
  group.name = "plaj.buffet.rest";
  for (const h of restHeld(k, 0)) {
    const o = buildProp(h.kind);
    cloneMaterials(o);
    const r = h.rot ?? [0, 0, 0];
    o.position.set(h.at![0], h.at![1], h.at![2]);
    o.rotation.set(r[0], r[1], r[2], "YXZ");
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) c.castShadow = false;
    });
    group.add(o);
  }
  group.visible = false;
  return { group, fade: (q: number) => fade(group, q) };
}

// --- the robot's jobs ----------------------------------------------------------------------------------------------

// An order: the lounger it is for, its clock (the move's origin), its pace, and what the robot has seen of its exit.
type Job = { lounger: string; order: PlajOrder; origin: number; walk: number | null; exit: number | null; stopped: FxState["stopped"]; cycle: number; done: boolean };

// Something left on the counter for the robot to take away: from `from` on, at `place`. Set down by the engram, it
// fades in under the engram's own copy over the HANDOVER before `from` (the end of the engram's move).
type Left = { order: PlajOrder; fill: number; place: Place; from: number; fade: boolean; empty: boolean };

// The order as the robot's layer sees it at `time`: where its clock is, and whether the engram has it.
function clockOf(st: FxState): number {
  return st.origin ?? st.started!;
}

// How long the empties stand on the counter before the robot, free, takes them away.
const CLEAR_WAIT = 1.0;

export function buildPlajBuffet(v: Venue, options: { reducedMotion?: boolean } = {}): PlajPart {
  const group = new THREE.Group();
  group.name = "plaj.buffet";
  const entry = kioskOf(v);
  if (!entry) return { group, update: () => {}, moving: () => false, listen: () => {}, roots: () => [] };
  const still = options.reducedMotion ?? false;
  const k = entry.kiosk;
  const C = k.cabinet.box;
  const D = CABINET.door;
  // Every box: the fittings, then the doors' boxes about their foot centres, the lid, the trays about their bases.
  // (the lit strips are the back fitting's, drawn in the station's batches: buffet-models.ts)
  const pieces = kioskPieces(k).filter((p) => p.cls !== "lit");
  const doorAt = { west: pieces.length, east: 0 };
  const west = doorBoxes(k, "west");
  doorAt.east = doorAt.west + west.length;
  const east = doorBoxes(k, "east");
  const lidAt = doorAt.east + east.length;
  const lidBox: Box6 = [-0.22, 0, -ICE.lid / 2, 0.22, 0.014, ICE.lid / 2];
  const trayAt = lidAt + 1;
  const trayPieces = BEACH_MEAL_IDS.map(trayBoxes);
  const parts = restParts(k);
  const boxes = new KioskMeshes([...pieces, ...west, ...east, { name: "plaj.buffet.ice.lid", cls: "glass", color: T.glass, box: lidBox }, ...trayPieces.flat()], parts.solid);
  for (const m of boxes.meshes) group.add(m);
  // The jar's glass at rest: its own material, faded with the hand-over itself (no still copy to hide).
  const jarGlass = [...new Set(parts.glass.map((p) => p.material))].map((material) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts.glass.filter((p) => p.material === material).map((p) => p.geo), false)!, material.clone());
    mesh.name = "plaj.buffet.rest.glass";
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  });
  const rest = restCopy(k);
  group.add(rest.group);
  // Each moving box is written into its mesh only when it has moved (no upload while the kiosk stands still).
  let doorsShown = "";
  let lidShown = -1;
  const placeDoors = (w: number, e: number) => {
    const key = `${w}|${e}`;
    if (key === doorsShown) return;
    doorsShown = key;
    const wx = doorX(k, "west", w);
    const ex = doorX(k, "east", e);
    west.forEach((p, i) => boxes.place(doorAt.west + i, shift(p.box, wx, KIT.top + 0.03, C[3] - D.back)));
    east.forEach((p, i) => boxes.place(doorAt.east + i, shift(p.box, ex, KIT.top + 0.03, C[3] - D.front)));
  };
  const placeLid = (open: number) => {
    if (open === lidShown) return;
    lidShown = open;
    const p = lidFront(k, open);
    boxes.place(lidAt, shift(lidBox, k.ice.x, KIT.top + ICE.hood, p[2] - ICE.lid / 2));
  };
  let trayShown: string | null | undefined;
  const placeTrays = (out: string | null) => {
    if (out === trayShown) return;
    trayShown = out;
    let n = trayAt;
    BEACH_MEAL_IDS.forEach((id, i) => {
      const at = traySlot(k, id);
      for (const p of trayPieces[i]) boxes.place(n++, id === out ? null : shift(p.box, at[0], at[1], at[2]));
    });
  };
  placeDoors(0, 0);
  placeLid(0);
  placeTrays(null);
  boxes.settle();
  // The rest tools' static copy and the robot's own: crossfaded over HANDOVER when one is taken up or both are back.
  let toolsOut = false;
  let toolsSince = -Infinity;

  const rig: RobotRig = buildRobotRig({ merged: true });
  // The robot works behind the counter, between it and the back fitting, where its shadow falls on the kiosk's own
  // floor out of sight: it casts none, as the park's kiosk robot, which keeps the station inside its draw budget.
  rig.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = false;
  });
  for (const m of rig.materials as THREE.MeshStandardMaterial[]) {
    const c = ({ plate: T.sea, shade: T.white, joint: T.ink, visor: "#141a17", eyes: T.lamp, core: T.lamp } as Record<string, string>)[m.name];
    if (c) m.color.set(c);
  }
  rig.setEyes(1, T.lamp);
  const held: HeldLayer = heldLayer();
  group.add(rig.root, held.group);
  const loungers = station.items.filter((i) => i.item === "plaj_lounger").map((i) => i.id);

  let job: Job | null = null;
  const left: Left[] = [];
  let clearing: { left: Left; from: number } | null = null;
  let shown: Frame | null = null;
  let glide: Glide | null = null;
  let fading: { held: Held[]; from: number }[] = [];
  let lastDrawn: number | null = null;
  let clock: { key: string; at: number } | null = null;
  const sounds: { sound: string; gain: number }[] = [];
  let sound: KafeSound | null = null;
  let busy = false;

  // A new order: whatever the robot was doing ends there. The catch-up rule (live/catchup.ts) decides how it gets
  // to the new frame: seen, the root glides there no faster than a walk; unseen (the window was away, or this layer
  // has not drawn for a while), it is simply drawn at its new frame, so nothing races through the missed time.
  const switchTo = (time: number) => {
    glide = glideFrom(shown ? { ...shown, held: [] } : null, time, lastDrawn);
  };

  const observe = (time: number) => {
    for (const id of loungers) {
      const st = PLAJ_STATES.get(id);
      const order = st ? plajOrderOf(st.move) : null;
      if (!st || !order || st.phase === "idle" || st.started === undefined) {
        if (job && job.lounger === id && !job.done) job.done = true;
        continue;
      }
      const origin = clockOf(st);
      if (!job || job.lounger !== id || job.origin !== origin) {
        if (job && !job.done) job.done = true;
        if (job) retire(job, time);
        if (clearing) {
          const f = clearFrame(k, clearing.left.order, clearing.left.fill, clearing.left.place, time - clearing.from, time, clearing.left.empty).frame;
          fading.push({ held: toWorld(f.held, f.heading), from: time });
          clearing = null;
        }
        switchTo(time);
        job = { lounger: id, order, origin, walk: st.walk ?? null, exit: null, stopped: null, cycle: 0, done: false };
      }
      if (st.phase === "exit" && job.exit === null) {
        job.exit = time - st.t;
        job.stopped = st.stopped;
        job.cycle = st.cycle;
      }
    }
  };

  // What an order leaves on the counter once its move is over: the empties at the west end, or (taken back before
  // the engram left the counter, or never taken) the order on the middle.
  const leftOf = (j: Job): Left | null => {
    const T = timesOf(j.order, j.walk);
    const stopped = j.stopped;
    const atCounter = !!stopped && stopped.phase === "enter" && stopped.t < T.leave;
    const taken = !stopped || stopped.phase !== "enter" || stopped.t >= T.grab;
    const made = !stopped || stopped.phase !== "enter" || stopped.t >= T.start;
    if (!made) return null;
    const end = j.exit === null ? j.origin + T.enter : j.exit + T.exit;
    if (!taken) return { order: j.order, fill: 1, place: "set", from: j.origin + T.ready, fade: false, empty: false };
    // Taken back before the engram had it on its lap, the order goes back untouched (a pack still shut).
    const settled = !stopped || stopped.phase !== "enter" || stopped.t >= T.leave + T.walk + GUEST.sit;
    return { order: j.order, fill: levelAt(j.order, stopped, j.cycle), place: atCounter ? "set" : "back", from: end, fade: true, empty: settled };
  };

  const retire = (j: Job, _time: number) => {
    const l = leftOf(j);
    if (l && !left.some((x) => x.from === l.from && x.place === l.place)) left.push(l);
  };

  // The robot's frame and what it draws at `time`, and what stands on the counter.
  const step = (time: number): { frame: Frame; extra: Held[]; doors: { west: number; east: number }; lid: number; tray: string | null; toolsOut: boolean } => {
    const none = { west: 0, east: 0 };
    const shown = (l: Left): Held[] => {
      const a = l.fade ? Math.min(1, (time - (l.from - HANDOVER)) / HANDOVER) : time >= l.from ? 1 : 0;
      if (a <= 0) return [];
      return l.empty ? emptiesHeld(l.order, placeSpot(k, l.place), COUNTER_YAW, 0, l.fill, a) : orderHeld(l.order, placeSpot(k, l.place), COUNTER_YAW, 0, l.fill, a);
    };
    const j = job;
    // What the current order will leave, once its exit is known: drawn coming in under the engram's copy.
    const coming = j && j.exit !== null ? leftOf(j) : null;
    const counter: Held[] = [...left.filter((l) => clearing?.left !== l), ...(coming && coming.fade && !left.some((x) => x.from === coming.from) ? [coming] : [])].flatMap(shown);
    if (j) {
      const T = timesOf(j.order, j.walk);
      const s = time - j.origin - T.start;
      const prep = prepSeconds(j.order);
      const made = !j.stopped || j.stopped.phase !== "enter" || j.stopped.t >= T.start;
      if (made && s >= 0 && s < prep) {
        const r = robotFrame(k, j.order, still ? prep + 1 : s, time);
        busy = true;
        return { frame: r.frame, extra: counter, doors: r.doors, lid: r.lid, tray: r.trayOut, toolsOut: r.toolsOut };
      }
      // The order on the counter until the engram's hand closes on it.
      const taken = !j.stopped || j.stopped.phase !== "enter" || j.stopped.t >= T.grab;
      // The order stands on the counter until the engram's own copy has faded in over it (HANDOVER from its grab).
      const handed = time - (j.origin + T.grab);
      const onCounter = made && s >= prep && (!taken || handed < HANDOVER) && !(j.done && !taken) ? orderHeld(j.order, counterSpot(k), COUNTER_YAW, 0, 1, taken && handed > 0 ? 1 - handed / HANDOVER : 1) : [];
      if (made && s >= prep && s < prep + homeSeconds(k)) {
        busy = true;
        return { frame: homeFrame(k, s - prep, time), extra: [...counter, ...onCounter], doors: none, lid: 0, tray: null, toolsOut: false };
      }
      if (j.done) {
        retire(j, time);
        job = null;
      } else if (s < prep + homeSeconds(k)) {
        busy = true;
        return { frame: idleFrame(k, time), extra: [...counter, ...onCounter], doors: none, lid: 0, tray: null, toolsOut: false };
      } else {
        // The engram has the order (or it waits on the counter): the robot is free to clear.
        const extra = [...counter, ...onCounter];
        const c = clearStep(time);
        if (c) return { ...c, extra: [...extra, ...c.extra] };
        busy = false;
        return { frame: idleFrame(k, time), extra, doors: none, lid: 0, tray: null, toolsOut: false };
      }
    }
    const c = clearStep(time);
    if (c) return { ...c, extra: [...counter, ...c.extra] };
    busy = false;
    return { frame: idleFrame(k, time), extra: counter, doors: none, lid: 0, tray: null, toolsOut: false };
  };

  // Clearing what was left, oldest first, once it has stood there a moment and while no order is being made.
  const clearStep = (time: number) => {
    const none = { west: 0, east: 0 };
    if (!clearing) {
      const next = left.filter((l) => time >= l.from + CLEAR_WAIT).sort((a, b) => a.from - b.from)[0];
      if (!next) return null;
      clearing = { left: next, from: time };
      clock = null;
    }
    const c = clearing;
    const s = time - c.from;
    if (still || s >= clearSeconds()) {
      left.splice(left.indexOf(c.left), 1);
      clearing = null;
      return null;
    }
    busy = true;
    const r = clearFrame(k, c.left.order, c.left.fill, c.left.place, s, time, c.left.empty);
    return { frame: r.frame, extra: [] as Held[], doors: none, lid: 0, tray: null as string | null, toolsOut: false };
  };

  const draw = (f: Frame, extra: Held[], time: number) => {
    let s0 = f;
    if (glide) {
      const g = glided(glide, f, time);
      if (g.done) glide = null;
      s0 = g.frame;
    }
    shown = s0;
    const fades = fading.flatMap((x) => x.held.map((h) => ({ ...h, opacity: h.opacity * (1 - smooth((time - x.from) / 0.6)) })));
    fading = fading.filter((x) => time - x.from < 0.6);
    const sol = solve({ ...s0, held: [...s0.held, ...toWorld([...extra, ...fades], -s0.heading)] }, null);
    rig.root.position.set(sol.x, sol.rootY, sol.y);
    rig.root.rotation.y = sol.heading;
    applyPose(rig, sol.pose);
    held.update(sol);
    lastDrawn = time;
  };

  draw(idleFrame(k, 0), [], 0);

  return {
    group,
    update(animTime) {
      const time = PLAJ_CLOCK.frame === PLAJ_CLOCK.now ? PLAJ_CLOCK.time : animTime;
      observe(time);
      const at = step(time);
      placeDoors(at.doors.west, at.doors.east);
      placeLid(at.lid);
      placeTrays(at.tray);
      if (at.toolsOut !== toolsOut) {
        toolsOut = at.toolsOut;
        toolsSince = time;
      }
      const q = still ? 1 : Math.min(1, (time - toolsSince) / HANDOVER);
      // Over a hand-over the props' own copy fades (its glass with it); else the kiosk draws them in its meshes.
      const over = q < 1;
      boxes.rest(!toolsOut && !over);
      boxes.settle();
      rest.group.visible = over;
      if (over) rest.fade(toolsOut ? 1 - q : q);
      for (const g of jarGlass) g.visible = !toolsOut && !over;
      if (toolsOut && q < 1) at.frame.held = at.frame.held.map((h) => (h.kind === "bev.jar" || h.kind.startsWith("ice_cream_scoop") ? { ...h, opacity: h.opacity * q } : h));
      if (!toolsOut && q < 1) at.extra = [...at.extra, ...restHeld(k, 0).map((h) => ({ ...h, opacity: 1 - q }))];
      // The robot's sounds: the order's beats while it is made, the clearing's while it clears.
      const key = job && time - job.origin >= timesOf(job.order, job.walk).start ? `job:${job.origin}` : clearing ? `clear:${clearing.from}` : null;
      if (key) {
        const now = key.startsWith("job") ? time - job!.origin - timesOf(job!.order, job!.walk).start : time - clearing!.from;
        const list = key.startsWith("job") ? robotMoments(job!.order) : clearMoments(clearing!.left.order);
        if (clock?.key === key) for (const m of list) if (clock.at < m.at && now >= m.at) sounds.push({ sound: m.sound, gain: m.gain });
        clock = { key, at: now };
      } else clock = null;
      draw(at.frame, at.extra, time);
      sound?.update([{ id: entry.id, x: shown?.x ?? k.post[0], y: shown?.y ?? k.post[1], heading: shown?.heading ?? Math.PI, sounds: sounds.splice(0) }], time);
    },
    moving: () => busy || glide !== null || fading.length > 0 || left.length > 0,
    listen(audio, bank) {
      sound ??= new KafeSound(audio, bank, BUFFET_SOUNDS);
    },
    roots: () => (shown ? [{ id: entry.id, x: shown.x, y: shown.y }] : []),
  };
}

export { GUEST, BUFFET_DIMS };
