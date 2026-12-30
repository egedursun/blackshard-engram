import * as THREE from "three";
import { toWorld } from "../../items/place";
import type { Placement } from "../../items/spec";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { add, cube, type Parts } from "../kafe/scene";
import { GHOST_OPACITY } from "../../scene/instancer";
import { KAMP_DIMS as D } from "./dims";
import { doorWidth, prism } from "./models";
import { KAMP_TONES as T } from "./theme";
import { STATION } from "../rules";

// The tents' door flaps. A flap is a door: it rolls up for whoever comes to its tent's door, the engram or anything
// that passes through doors (the house's own rule, scene/doorway.ts: the camp scene gets `doorwayActors`), and rolls
// down again when they have gone, eased as the house doors and the airlock's leaves are. The flaps and their rolls are
// part of the camp floor's one matte mesh (station/kamp/scene.ts): their vertices are laid again from each tent's door
// frame as the flap rolls, so the doors cost no draw call of their own.

export const FLAP = {
  // How near the door's middle (on the floor) someone has to be for it to open (a tent's door is small: nearer than
  // the station's doors, so it is shut while the engram sits or sleeps inside), and how fast it rolls, at the
  // station's door rate (1/s).
  trigger: 1.0,
  rate: STATION.airlock.rate,
  // How much of the flap is rolled away when it is open, and the roll's size.
  rolled: 0.86,
  roll: 0.07,
  // How far the flap overlaps the door's edges.
  lap: 0.01,
  zip: 0.02,
};

export type TentDoor = { id: string; at: { x: number; y: number }; yaw: number; front: number; top: number };

// Where a tent's door is: the front wall's plane (model z `front`) and the flap's hinge (model y `top`), from the tent
// model's own measures (models.ts tent()).
export function tentDoor(p: Placement): TentDoor {
  const P = D.tent;
  const len = p.d - P.inset * 2 - 0.3;
  const front = -0.1 + len / 2 - 0.02;
  const [x, y] = toWorld(p, 0, front + 0.025);
  return { id: p.id, at: { x, y }, yaw: p.yaw, front, top: P.ridge - 0.04 };
}

// A flap's geometry, in its own frame: its hinge at the origin, hanging down (-y), its face to +z.
function flapParts(variant: number): Parts {
  const P = D.tent;
  const parts: Parts = new Map();
  const fly = T.canvas[variant % T.canvas.length];
  const top = P.ridge - 0.04;
  // One triangle over the door (a little wider than it all the way up), hanging from its hinge to the floor.
  const w = (y: number) => doorWidth(y) / 2 + FLAP.lap;
  const cloth = prism([[-w(0), -top], [w(0), -top], [w(top), 0], [-w(top), 0]], 0.016);
  add(parts, { surface: "matte", color: fly }, cloth.index ? cloth.toNonIndexed() : cloth);
  cube(parts, { surface: "matte", color: T.frame }, -FLAP.zip / 2, -top + 0.05, 0.009, FLAP.zip / 2, -0.03, 0.013);
  return parts;
}

function rollParts(variant: number): Parts {
  const parts: Parts = new Map();
  const deep = T.canvasDeep[variant % T.canvasDeep.length];
  cube(parts, { surface: "matte", color: deep }, -D.tent.door / 2 - 0.02, -FLAP.roll / 2, -FLAP.roll / 2 + 0.004, D.tent.door / 2 + 0.02, FLAP.roll / 2, FLAP.roll / 2 + 0.004);
  return parts;
}

// How far each tent's door flap is ghosted (by tent id, 0..1): the tent's fx sets it as it ghosts the tent's shell
// (anim/kits/kamp/tent.ts), so a flap on a ghosted front gable fades with it.
const GHOSTS = new Map<string, number>();

export function tentGhost(id: string, k: number): void {
  GHOSTS.set(id, k);
}

export type Flaps = {
  doors: TentDoor[];
  // The flaps' ghost copies: drawn (a call of their own) only while a tent's flap is ghosted; the flap in the merged
  // mesh folds away meanwhile.
  ghosts: THREE.Group;
  // Adds every flap and roll to the camp's matte parts, before they are merged (keeps where their vertices land).
  addTo(parts: Parts): void;
  // Takes the merged mesh the parts went into and lays every flap in it.
  bind(mesh: THREE.Mesh): void;
  update(dt: number, actors: readonly { x: number; y: number }[], still?: boolean): void;
  open(): number[];
  moving(): boolean;
  // Where a tent's flap hangs to now (its lowest point over the floor, m): the test reads the laid geometry.
  hem(i: number): number;
};

type Piece = { start: number; count: number; base: Float32Array };

// A flap's or roll's own geometry (its hinge frame), kept to lay it again as it rolls.
function piece(parts: Parts): { geos: THREE.BufferGeometry[]; base: Float32Array; count: number } {
  const geos = parts.get("matte")?.geos ?? [];
  const count = geos.reduce((n, g) => n + g.getAttribute("position").count, 0);
  const base = new Float32Array(count * 3);
  let at = 0;
  for (const g of geos) {
    base.set(g.getAttribute("position").array as Float32Array, at * 3);
    at += g.getAttribute("position").count;
  }
  return { geos, base, count };
}

// A flap's (or roll's) own parts as one geometry, for its ghost copy.
function oneGeometry(parts: Parts): THREE.BufferGeometry {
  return mergeGeometries(parts.get("matte")?.geos ?? [], false)!;
}

export function buildFlaps(tents: Placement[]): Flaps {
  const doors = tents.map(tentDoor);
  const P = D.tent;
  const top = P.ridge - 0.04;
  const rigs: { cloth: Piece; roll: Piece; turn: THREE.Matrix4; at: THREE.Vector3; ghost: { cloth: THREE.Mesh; roll: THREE.Mesh; k: number } }[] = [];
  const ghosts = new THREE.Group();
  ghosts.name = "kamp.flaps.ghost";
  // Each tent's ghost flap in its own copy of the merged mesh's material (bind), so it looks the same and fades alone.
  const ghostOf = (base: THREE.Material) => {
    const own = base.clone();
    own.transparent = true;
    own.depthWrite = false;
    return own;
  };
  // A ghosted flap's place in the merged mesh: folded to nothing at its hinge.
  const folded = (at: THREE.Vector3) => new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new THREE.Matrix4().makeScale(0, 0, 0));
  let geometry: THREE.BufferGeometry | null = null;
  const open = tents.map(() => 0);
  const moving = tents.map(() => false);
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const write = (p: Piece, matrix: THREE.Matrix4) => {
    if (!geometry) return;
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      v.fromArray(p.base, k * 3).applyMatrix4(matrix);
      pos.setXYZ(p.start + k, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
  };
  const lay = (i: number) => {
    const r = rigs[i];
    if (!r) return;
    const k = open[i] * open[i] * (3 - 2 * open[i]);
    const drop = top * (1 - FLAP.rolled * k);
    // The cloth hangs from its hinge, shortened as it rolls; the roll sits at its hem, gone (folded to the hinge) while
    // the flap is down.
    const g = r.ghost.k > 0.001;
    m.makeTranslation(r.at.x, r.at.y, r.at.z).multiply(r.turn).multiply(new THREE.Matrix4().makeScale(1, 1 - FLAP.rolled * k, 1));
    r.ghost.cloth.matrix.copy(m);
    write(r.cloth, g ? folded(r.at) : m);
    const shown = k > 0.002 ? 1 : 0;
    m.makeTranslation(r.at.x, r.at.y, r.at.z).multiply(r.turn).multiply(new THREE.Matrix4().makeTranslation(0, -drop, 0)).multiply(new THREE.Matrix4().makeScale(shown, shown, shown));
    r.ghost.roll.matrix.copy(m);
    write(r.roll, g ? folded(r.at) : m);
    r.ghost.cloth.visible = g;
    r.ghost.roll.visible = g && shown > 0;
    r.ghost.cloth.matrixWorldNeedsUpdate = true;
    r.ghost.roll.matrixWorldNeedsUpdate = true;
  };
  return {
    doors,
    ghosts,
    addTo(parts) {
      let start = parts.get("matte")?.geos.reduce((n, g) => n + g.getAttribute("position").count, 0) ?? 0;
      tents.forEach((p, i) => {
        const d = doors[i];
        const turn = new THREE.Matrix4().makeRotationY(p.yaw);
        const at = new THREE.Vector3(d.at.x, top, d.at.y);
        const take = (local: Parts): Piece => {
          const got = piece(local);
          const e = parts.get("matte") ?? { geos: [] };
          // In the merged mesh the normals only turn with the tent (the roll's scale is along the hinge's own axes).
          for (const g of got.geos) {
            g.applyMatrix4(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(turn));
            e.geos.push(g);
          }
          parts.set("matte", e);
          const out = { start, count: got.count, base: got.base };
          start += got.count;
          return out;
        };
        const copy = (geo: THREE.BufferGeometry, name: string) => {
          const mesh = new THREE.Mesh(geo, ghostOf(new THREE.MeshStandardMaterial({ vertexColors: true })));
          mesh.name = name;
          mesh.matrixAutoUpdate = false;
          mesh.visible = false;
          mesh.castShadow = false;
          ghosts.add(mesh);
          return mesh;
        };
        const ghost = { cloth: copy(oneGeometry(flapParts(p.variant)), `kamp.flap.ghost.${p.id}`), roll: copy(oneGeometry(rollParts(p.variant)), `kamp.flap.roll.ghost.${p.id}`), k: 0 };
        rigs.push({ cloth: take(flapParts(p.variant)), roll: take(rollParts(p.variant)), turn, at, ghost });
      });
    },
    bind(mesh) {
      geometry = mesh.geometry;
      for (const r of rigs) {
        const own = ghostOf(mesh.material as THREE.Material);
        r.ghost.cloth.material = own;
        r.ghost.roll.material = own;
      }
      tents.forEach((_, i) => lay(i));
      geometry.computeBoundingSphere();
    },
    update(dt, actors, still = false) {
      doors.forEach((d, i) => {
        const want = actors.some((a) => Math.hypot(a.x - d.at.x, a.y - d.at.y) < FLAP.trigger) ? 1 : 0;
        moving[i] = want !== open[i];
        const step = 1 - Math.exp(-FLAP.rate * Math.max(0, dt));
        const was = open[i];
        open[i] = still ? want : open[i] + (want - open[i]) * step;
        if (Math.abs(want - open[i]) < 1e-3) open[i] = want;
        // The flap ghosts with its tent's shell: the house's ghost opacity at full.
        const r = rigs[i];
        const g = GHOSTS.get(d.id) ?? 0;
        const ghosted = r && g !== r.ghost.k;
        if (r && ghosted) {
          r.ghost.k = g;
          for (const mesh of [r.ghost.cloth, r.ghost.roll]) (mesh.material as THREE.Material).opacity = 1 + (GHOST_OPACITY - 1) * g;
        }
        if (open[i] !== was || ghosted) lay(i);
      });
    },
    open: () => [...open],
    moving: () => moving.some((x) => x),
    hem(i) {
      const r = rigs[i];
      if (!r || !geometry) return NaN;
      const pos = geometry.getAttribute("position");
      let low = Infinity;
      for (let k = 0; k < r.cloth.count; k++) low = Math.min(low, pos.getY(r.cloth.start + k));
      return low;
    },
  };
}
