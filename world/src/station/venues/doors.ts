import * as THREE from "three";
import type { Box } from "../../house";
import { surfaceMaterial, type LeafPart, type Surface } from "../kafe/scene";
import { STATION } from "../rules";

// Sliding doors for the venues' doorways, on the station's door rule (the airlock's): a door opens while anyone,
// the engram or a robot, is within `trigger` of its centre, and closes when nobody is. The leaves run just inside
// the wall's face on `face`'s side and slide along it: two leaves part from the middle, one slides to `slide`.
//
// A door's leaves are described by the venue (`leaf` lists the blocks of one leaf, centred on x = 0 and z = 0,
// standing on the floor, `width` wide and `height` tall) and drawn by the station: `doorLeaves` draws every venue's
// leaves together as one instanced unit block per material, so all the station's doors cost a draw per material
// (and its shadow), however many venues, doors and leaves there are. A venue with doors hands its `VenueDoors` to
// the station through its layer's `sliding`.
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
  leaf: (width: number, height: number) => LeafPart[];
};

export type DoorLeafAt = { door: string; box: Box };

export type VenueDoors = {
  update(dt: number, actors: readonly { x: number; y: number }[]): void;
  moving(): boolean;
  // Each door's name, centre, doorway and how far open it is (0 shut, 1 open).
  doors(): { name: string; center: { x: number; y: number }; box: Box; open: number }[];
  // Every leaf's floor box as it stands now.
  leaves(): DoorLeafAt[];
  // Every leaf's blocks and where the leaf stands now, for the station's door leaves to draw.
  blocks(): { parts: LeafPart[]; at: THREE.Matrix4 }[];
  // The station's door leaves hear of every leaf that moves (by its index in `blocks`), so they redraw it.
  attach(moved: (leaf: number, at: THREE.Matrix4) => void): void;
};

type Leaf = { door: number; closed: number; dir: number; travel: number; width: number };

export function venueDoors(specs: DoorSpec[], options: { still?: boolean } = {}): VenueDoors {
  const still = options.still ?? false;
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
  const parts: LeafPart[][] = [];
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
    const leaf = s.leaf(width, s.height);
    for (const _ of mine) parts.push(leaf);
  });
  const at = leaves.map(() => new THREE.Matrix4());
  let heard: ((leaf: number, at: THREE.Matrix4) => void) | null = null;

  const centerOf = (l: Leaf) => {
    const s = open[l.door];
    const e = s * s * (3 - 2 * s);
    return l.closed + l.dir * l.travel * e;
  };

  const spot = new THREE.Vector3();
  const place = () => {
    leaves.forEach((l, i) => {
      const g = geo[l.door];
      const c = centerOf(l);
      if (g.along) spot.set(c, 0, g.line);
      else spot.set(g.line, 0, c);
      at[i].compose(spot, g.along ? q : turn, one);
      heard?.(i, at[i]);
    });
  };
  place();

  return {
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
    blocks: () => leaves.map((_, i) => ({ parts: parts[i], at: at[i] })),
    attach(moved) {
      heard = moved;
    },
  };
}

// Every venue's door leaves, drawn as one instanced unit block per material: each block of each leaf is an
// instance, placed by its leaf's transform times its own box. A leaf that slides rewrites only its own blocks. The
// painted classes take each block's colour per instance; glass keeps its own colour. Blocks that cast a shadow are
// the solid ones (frames, panels, pulls), as the venues' merged shells do.
// update() returns the instanced meshes whose leaves moved since the last call, for the walls' ghosting to follow.
export type DoorLeaves = { group: THREE.Group; meshes: THREE.InstancedMesh[]; update(): THREE.InstancedMesh[] };

export function doorLeaves(all: VenueDoors[]): DoorLeaves {
  const group = new THREE.Group();
  group.name = "station.doors";
  type Slot = { surface: Surface; mesh: number; index: number; local: THREE.Matrix4 };
  const bySurface = new Map<Surface, { paint: string; local: THREE.Matrix4 }[]>();
  const slots: Slot[][][] = all.map((d) =>
    d.blocks().map(({ parts }) =>
      parts.map((p) => {
        const [x0, y0, z0, x1, y1, z1] = p.box;
        const local = new THREE.Matrix4().compose(
          new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
          new THREE.Quaternion(),
          new THREE.Vector3(Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0)),
        );
        const list = bySurface.get(p.paint.surface) ?? [];
        bySurface.set(p.paint.surface, list);
        list.push({ paint: p.paint.color, local });
        return { surface: p.paint.surface, mesh: -1, index: list.length - 1, local } as Slot;
      }),
    ),
  );
  const surfaces = [...bySurface.keys()];
  const meshes = surfaces.map((surface) => {
    const list = bySurface.get(surface)!;
    const sheer = surface === "glass" || surface === "frosted";
    const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    box.deleteAttribute("uv");
    if (!sheer) box.setAttribute("color", new THREE.BufferAttribute(new Float32Array(box.attributes.position.count * 3).fill(1), 3));
    const mesh = new THREE.InstancedMesh(box, surfaceMaterial(surface), list.length);
    mesh.name = `station.doors.${surface}`;
    mesh.castShadow = !sheer;
    mesh.receiveShadow = true;
    if (!sheer) list.forEach((b, i) => mesh.setColorAt(i, new THREE.Color(b.paint)));
    group.add(mesh);
    return mesh;
  });
  for (const leaves of slots) for (const blocks of leaves) for (const b of blocks) b.mesh = surfaces.indexOf(b.surface);
  const m4 = new THREE.Matrix4();
  let dirty = false;
  all.forEach((d, k) => {
    const write = (leaf: number, at: THREE.Matrix4) => {
      for (const b of slots[k][leaf]) meshes[b.mesh].setMatrixAt(b.index, m4.multiplyMatrices(at, b.local));
      dirty = true;
    };
    d.blocks().forEach(({ at }, leaf) => write(leaf, at));
    d.attach(write);
  });
  const flush = (): THREE.InstancedMesh[] => {
    if (!dirty) return [];
    dirty = false;
    for (const m of meshes) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
    return meshes;
  };
  flush();
  return { group, meshes, update: flush };
}
