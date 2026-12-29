import * as THREE from "three";
import { toWorld } from "../../items/place";
import type { Placement } from "../../items/spec";
import { cube, merged, type Parts } from "../kafe/scene";
import { KAMP_DIMS as D } from "./dims";
import { doorAt } from "./models";
import { KAMP_TONES as T } from "./theme";
import { STATION } from "../rules";

// The tents' door flaps. A flap is a door: it rolls up for whoever comes to its tent's door, the engram or anything
// that passes through doors (the house's own rule, scene/doorway.ts: the camp scene gets `doorwayActors`), and rolls
// down again when they have gone, eased as the house doors and the airlock's leaves are. Each flap is one merged mesh
// (the house's matte class, coloured per vertex), hung from its top at the front wall of its tent.

export const FLAP = {
  // How near the door's middle (on the floor) someone has to be for it to open (a tent's door is small: nearer than
  // the station's doors, so it is shut while the engram sits or sleeps inside), and how fast it rolls, at the
  // station's door rate (1/s).
  trigger: 1.0,
  rate: STATION.airlock.rate,
  // How much of the flap is rolled away when it is open, and the roll's size.
  rolled: 0.86,
  roll: 0.07,
  layers: 7,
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
  const lh = P.ridge / FLAP.layers;
  const top = P.ridge - 0.04;
  for (let k = 0; k < FLAP.layers - 1; k++) {
    const open = doorAt(k, FLAP.layers) + 0.02;
    const y0 = -top + k * lh;
    cube(parts, { surface: "matte", color: fly }, -open / 2, y0 - 0.001, -0.008, open / 2, y0 + lh + 0.001, 0.008);
  }
  cube(parts, { surface: "matte", color: T.frame }, -FLAP.zip / 2, -top + 0.05, 0.009, FLAP.zip / 2, -0.03, 0.013);
  return parts;
}

function rollParts(variant: number): Parts {
  const parts: Parts = new Map();
  const deep = T.canvasDeep[variant % T.canvasDeep.length];
  cube(parts, { surface: "matte", color: deep }, -D.tent.door / 2 - 0.02, -FLAP.roll / 2, -FLAP.roll / 2 + 0.004, D.tent.door / 2 + 0.02, FLAP.roll / 2, FLAP.roll / 2 + 0.004);
  return parts;
}

export type Flaps = {
  group: THREE.Group;
  doors: TentDoor[];
  update(dt: number, actors: readonly { x: number; y: number }[], still?: boolean): void;
  open(): number[];
  moving(): boolean;
};

export function buildFlaps(tents: Placement[]): Flaps {
  const group = new THREE.Group();
  group.name = "kamp.flaps";
  const doors = tents.map(tentDoor);
  const P = D.tent;
  const top = P.ridge - 0.04;
  const rigs = tents.map((p, i) => {
    const d = doors[i];
    const hinge = new THREE.Group();
    hinge.name = `kamp.flap.${p.id}`;
    hinge.position.set(d.at.x, top, d.at.y);
    hinge.rotation.y = p.yaw;
    const cloth = new THREE.Group();
    for (const m of merged(flapParts(p.variant), `kamp.flap.${p.id}`)) cloth.add(m);
    const roll = new THREE.Group();
    for (const m of merged(rollParts(p.variant), `kamp.flap.roll.${p.id}`)) roll.add(m);
    hinge.add(cloth, roll);
    group.add(hinge);
    return { cloth, roll };
  });
  const open = tents.map(() => 0);
  const moving = tents.map(() => false);
  const lay = (i: number) => {
    const k = open[i] * open[i] * (3 - 2 * open[i]);
    const r = rigs[i];
    const drop = top * (1 - FLAP.rolled * k);
    r.cloth.scale.y = 1 - FLAP.rolled * k;
    r.roll.position.y = -drop;
    r.roll.visible = k > 0.002;
  };
  tents.forEach((_, i) => lay(i));
  return {
    group,
    doors,
    update(dt, actors, still = false) {
      doors.forEach((d, i) => {
        const want = actors.some((a) => Math.hypot(a.x - d.at.x, a.y - d.at.y) < FLAP.trigger) ? 1 : 0;
        moving[i] = want !== open[i];
        const step = 1 - Math.exp(-FLAP.rate * Math.max(0, dt));
        open[i] = still ? want : open[i] + (want - open[i]) * step;
        if (Math.abs(want - open[i]) < 1e-3) open[i] = want;
        lay(i);
      });
    },
    open: () => [...open],
    moving: () => moving.some((m) => m),
  };
}
