import * as THREE from "three";
import type { Box } from "../../house";
import { STATION } from "../rules";

// Sliding doors for the venues' doorways, on the station's door rule (the airlock's): a door opens while anyone,
// the engram or a robot, is within `trigger` of its centre, and closes when nobody is. The leaves run just inside
// the wall's face on `face`'s side and slide along it: two leaves part from the middle, one slides to `slide`.
//
// A door's leaves are drawn by the venue (`leaf` builds one leaf, centred on x = 0 and z = 0, standing on the
// floor, `width` wide and `height` tall, as the venue's own merged meshes); every leaf of a door is an instance of
// those meshes, so a door costs a draw per material however many leaves it has.
export const VENUE_DOOR = {
  trigger: STATION.airlock.trigger,
  rate: STATION.airlock.rate,
  // How far a leaf stands off the wall face, how thick it is, and how much of its width it slides out of the way.
  off: 0.03,
  leaf: 0.04,
  travel: 0.96,
};

export type DoorSpec = {
  name: string;
  box: Box;
  height: number;
  leaves: 1 | 2;
  // Which side of the wall the leaves run on (-1: the box's low side, 1: its high side), and where a single leaf
  // slides (-1 or 1 along the wall).
  face: -1 | 1;
  slide?: -1 | 1;
  leaf: (width: number, height: number) => THREE.Mesh[];
};

export type DoorLeafAt = { door: string; box: Box };

export type VenueDoors = {
  group: THREE.Group;
  update(dt: number, actors: readonly { x: number; y: number }[]): void;
  moving(): boolean;
  // Each door's name, centre, doorway and how far open it is (0 shut, 1 open).
  doors(): { name: string; center: { x: number; y: number }; box: Box; open: number }[];
  // Every leaf's floor box as it stands now.
  leaves(): DoorLeafAt[];
};

type Leaf = { door: number; closed: number; dir: number; travel: number; width: number };

export function venueDoors(specs: DoorSpec[], options: { still?: boolean } = {}): VenueDoors {
  const still = options.still ?? false;
  const group = new THREE.Group();
  group.name = "venue.doors";
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const one = new THREE.Vector3(1, 1, 1);
  const open = specs.map(() => 0);
  let moved = false;

  const geo = specs.map((s) => {
    const [x0, y0, x1, y1] = s.box;
    const along = x1 - x0 >= y1 - y0;
    const a = along ? x0 : y0;
    const b = along ? x1 : y1;
    const line = s.face < 0 ? (along ? y0 : x0) - VENUE_DOOR.off - VENUE_DOOR.leaf / 2 : (along ? y1 : x1) + VENUE_DOOR.off + VENUE_DOOR.leaf / 2;
    return { along, a, b, line, center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } };
  });

  const leaves: Leaf[] = [];
  const meshes: THREE.InstancedMesh[][] = [];
  specs.forEach((s, d) => {
    const g = geo[d];
    const span = g.b - g.a;
    const width = s.leaves === 2 ? span / 2 : span;
    const mine: Leaf[] =
      s.leaves === 2
        ? [
            { door: d, closed: g.a + width / 2, dir: -1, travel: width * VENUE_DOOR.travel, width },
            { door: d, closed: g.b - width / 2, dir: 1, travel: width * VENUE_DOOR.travel, width },
          ]
        : [{ door: d, closed: (g.a + g.b) / 2, dir: s.slide ?? 1, travel: width * VENUE_DOOR.travel, width }];
    leaves.push(...mine);
    const list = s.leaf(width, s.height).map((m) => {
      const inst = new THREE.InstancedMesh(m.geometry, m.material, mine.length);
      inst.name = `venue.door.${s.name}.${m.name}`;
      inst.castShadow = m.castShadow;
      inst.receiveShadow = m.receiveShadow;
      group.add(inst);
      return inst;
    });
    meshes.push(list);
  });

  const centerOf = (l: Leaf) => {
    const s = open[l.door];
    const e = s * s * (3 - 2 * s);
    return l.closed + l.dir * l.travel * e;
  };

  const place = () => {
    specs.forEach((_, d) => {
      const g = geo[d];
      const mine = leaves.filter((l) => l.door === d);
      mine.forEach((l, i) => {
        const c = centerOf(l);
        const at = g.along ? new THREE.Vector3(c, 0, g.line) : new THREE.Vector3(g.line, 0, c);
        m4.compose(at, g.along ? q : turn, one);
        for (const inst of meshes[d]) inst.setMatrixAt(i, m4);
      });
      for (const inst of meshes[d]) {
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
      }
    });
  };
  place();

  return {
    group,
    update(dt, actors) {
      moved = false;
      geo.forEach((g, d) => {
        const want = actors.some((p) => Math.hypot(p.x - g.center.x, p.y - g.center.y) < VENUE_DOOR.trigger) ? 1 : 0;
        const was = open[d];
        const step = 1 - Math.exp(-VENUE_DOOR.rate * Math.max(0, dt));
        open[d] = still ? want : open[d] + (want - open[d]) * step;
        if (Math.abs(want - open[d]) < 1e-3) open[d] = want;
        if (open[d] !== was) moved = true;
      });
      if (moved) place();
    },
    moving: () => moved,
    doors: () => specs.map((s, d) => ({ name: s.name, center: geo[d].center, box: s.box, open: open[d] })),
    leaves: () =>
      leaves.map((l) => {
        const g = geo[l.door];
        const c = centerOf(l);
        const h = l.width / 2;
        const t = VENUE_DOOR.leaf / 2;
        return { door: specs[l.door].name, box: g.along ? [c - h, g.line - t, c + h, g.line + t] : [g.line - t, c - h, g.line + t, c + h] };
      }),
  };
}
