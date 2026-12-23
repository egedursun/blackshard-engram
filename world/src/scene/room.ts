import * as THREE from "three";
import type { Box } from "../house";
import { CUT_WALL_HEIGHT, FULL_WALL_HEIGHT, WINDOW_HEAD, WINDOW_SILL, decor, doors, room, roomRect, typewriters, walls, windows, type Opening, type Wall } from "../layout";
import { spaceMaterial } from "./space";

export const ROOM_COLORS = {
  wall: "#f4f6f9",
  panelSeam: "#d5dbe4",
  cut: "#2b303b",
  floorTile: "#e7ebf0",
  floorTileAlt: "#e1e6ec",
  floorGap: "#b9c1cc",
  slab: "#2b303b",
  strip: "#dff6ff",
  frame: "#e9edf2",
  glass: "#bfe3ff",
  base: "#cfd6df",
  rug: "#aab6ca",
  rugInner: "#c3ccdb",
  threshold: "#c9d0da",
  pot: "#f1f3f6",
  leaf: "#6fae8c",
  leafDeep: "#4f8f70",
  pouf: "#ff9b73",
  crate: "#dfe4eb",
  crateDark: "#9aa6b8",
};

const std = (color: string, roughness = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

export type RoomScene = {
  group: THREE.Group;
  update(time: number): void;
};

type Piece = { box: Box; y0: number; y1: number; glass: boolean };

function horizontal(b: Box): boolean {
  return b[2] - b[0] >= b[3] - b[1];
}

function piecesOf(wall: Wall, openings: Opening[]): Piece[] {
  const h = wall.height === "full" ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT;
  const along = horizontal(wall.box);
  const a0 = along ? wall.box[0] : wall.box[1];
  const a1 = along ? wall.box[2] : wall.box[3];
  const make = (s: number, e: number, y0: number, y1: number, glass = false): Piece => ({
    box: along ? [s, wall.box[1], e, wall.box[3]] : [wall.box[0], s, wall.box[2], e],
    y0,
    y1,
    glass,
  });
  const mine = openings.filter((o) => wall.outer === o.side && o.to > a0 && o.from < a1).sort((p, q) => p.from - q.from);
  const out: Piece[] = [];
  let cursor = a0;
  for (const o of mine) {
    const s = Math.max(o.from, a0);
    const e = Math.min(o.to, a1);
    if (s > cursor) out.push(make(cursor, s, 0, h));
    if (wall.height === "full") {
      out.push(make(s, e, 0, WINDOW_SILL));
      out.push(make(s, e, WINDOW_HEAD, h));
    } else {
      out.push(make(s, e, 0, h, true));
    }
    cursor = e;
  }
  if (a1 > cursor) out.push(make(cursor, a1, 0, h));
  return out.filter((p) => p.box[2] - p.box[0] > 1e-3 && p.box[3] - p.box[1] > 1e-3);
}

function boxMesh(b: Box, y0: number, y1: number, mats: THREE.Material | THREE.Material[]): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(b[2] - b[0], y1 - y0, b[3] - b[1]), mats);
  m.position.set((b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function rounded(w: number, d: number, r: number, depth: number): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-w / 2 + r, -d / 2);
  sh.lineTo(w / 2 - r, -d / 2);
  sh.absarc(w / 2 - r, -d / 2 + r, r, -Math.PI / 2, 0, false);
  sh.lineTo(w / 2, d / 2 - r);
  sh.absarc(w / 2 - r, d / 2 - r, r, 0, Math.PI / 2, false);
  sh.lineTo(-w / 2 + r, d / 2);
  sh.absarc(-w / 2 + r, d / 2 - r, r, Math.PI / 2, Math.PI, false);
  sh.lineTo(-w / 2, -d / 2 + r);
  sh.absarc(-w / 2 + r, -d / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.012, bevelSegments: 2, curveSegments: 12 });
  g.rotateX(-Math.PI / 2);
  return g;
}

function addFloor(group: THREE.Group, b: Box, tile: number, gapMat: THREE.Material, tileMat: THREE.Material): void {
  const w = b[2] - b[0];
  const d = b[3] - b[1];
  const gapFloor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), gapMat);
  gapFloor.rotation.x = -Math.PI / 2;
  gapFloor.position.set(b[0] + w / 2, -0.003, b[1] + d / 2);
  gapFloor.receiveShadow = true;
  group.add(gapFloor);
  const cols = Math.ceil(w / tile - 1e-6);
  const rows = Math.ceil(d / tile - 1e-6);
  const geo = new THREE.BoxGeometry(1, 0.02, 1);
  geo.translate(0, -0.01, 0);
  const tiles = new THREE.InstancedMesh(geo, tileMat, cols * rows);
  const m4 = new THREE.Matrix4();
  const c = new THREE.Color();
  const gap = 0.014;
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < cols; q++) {
      const x0 = b[0] + q * tile;
      const y0 = b[1] + r * tile;
      const x1 = Math.min(x0 + tile, b[2]);
      const y1 = Math.min(y0 + tile, b[3]);
      m4.compose(
        new THREE.Vector3((x0 + x1) / 2, 0, (y0 + y1) / 2),
        new THREE.Quaternion(),
        new THREE.Vector3(Math.max(x1 - x0 - gap, 0.001), 1, Math.max(y1 - y0 - gap, 0.001)),
      );
      tiles.setMatrixAt(i, m4);
      tiles.setColorAt(i, c.set((q + r) % 2 ? ROOM_COLORS.floorTile : ROOM_COLORS.floorTileAlt));
      i++;
    }
  }
  tiles.receiveShadow = true;
  group.add(tiles);
}

function plant(group: THREE.Group, b: Box): void {
  const cx = (b[0] + b[2]) / 2;
  const cz = (b[1] + b[3]) / 2;
  const r = Math.min(b[2] - b[0], b[3] - b[1]) / 2;
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.78, 0.42, 28), std(ROOM_COLORS.pot, 0.4));
  pot.position.set(cx, 0.21, cz);
  pot.castShadow = pot.receiveShadow = true;
  group.add(pot);
  const leaf = std(ROOM_COLORS.leaf, 0.7);
  const deep = std(ROOM_COLORS.leafDeep, 0.7);
  const blobs: [number, number, number, number, THREE.Material][] = [
    [0, 0.62, 0, r * 1.25, leaf],
    [r * 0.55, 0.78, r * 0.2, r * 0.95, deep],
    [-r * 0.5, 0.8, -r * 0.25, r * 0.9, leaf],
    [0.05, 0.98, -0.02, r * 0.8, deep],
  ];
  for (const [x, y, z, s, m] of blobs) {
    const s3 = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), m);
    s3.position.set(cx + x, y, cz + z);
    s3.castShadow = true;
    group.add(s3);
  }
}

function pouf(group: THREE.Group, b: Box): void {
  const r = Math.min(b[2] - b[0], b[3] - b[1]) / 2;
  const geo = new THREE.CylinderGeometry(r, r, 0.36, 32);
  const m = new THREE.Mesh(geo, std(ROOM_COLORS.pouf, 0.85));
  m.position.set((b[0] + b[2]) / 2, 0.18, (b[1] + b[3]) / 2);
  m.castShadow = m.receiveShadow = true;
  group.add(m);
}

function crates(group: THREE.Group, b: Box): void {
  const w = b[2] - b[0];
  const d = b[3] - b[1];
  const light = std(ROOM_COLORS.crate, 0.6);
  const dark = std(ROOM_COLORS.crateDark, 0.6);
  const a = boxMesh([b[0], b[1], b[0] + w * 0.55, b[3]], 0, 0.5, light);
  const c = boxMesh([b[0] + w * 0.6, b[1] + d * 0.1, b[2], b[3] - d * 0.1], 0, 0.34, dark);
  const e = boxMesh([b[0] + w * 0.05, b[1] + d * 0.15, b[0] + w * 0.5, b[3] - d * 0.2], 0.5, 0.76, dark);
  group.add(a, c, e);
}

export function buildRoom(): RoomScene {
  const group = new THREE.Group();
  group.name = room.id;
  const wallMat = std(ROOM_COLORS.wall, 0.82);
  const cutMat = std(ROOM_COLORS.cut, 0.9);
  const seamMat = std(ROOM_COLORS.panelSeam, 0.9);
  const baseMat = std(ROOM_COLORS.base, 0.7);
  const stripMat = std(ROOM_COLORS.strip, 0.4, { emissive: new THREE.Color(ROOM_COLORS.strip), emissiveIntensity: 1.3 });
  const frameMat = std(ROOM_COLORS.frame, 0.35, { metalness: 0.2 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: ROOM_COLORS.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false });
  const gapMat = std(ROOM_COLORS.floorGap, 0.9);
  const tileMat = std("#ffffff", 0.55, { envMapIntensity: 0.6 });
  const slabMat = std(ROOM_COLORS.slab, 0.9);

  let outer: Box = [...roomRect];
  for (const w of walls) outer = [Math.min(outer[0], w.box[0]), Math.min(outer[1], w.box[1]), Math.max(outer[2], w.box[2]), Math.max(outer[3], w.box[3])];
  group.add(boxMesh(outer, -0.164, -0.004, slabMat));
  addFloor(group, roomRect, 1.0, gapMat, tileMat);

  for (const d of doors) {
    const depth = 1.1;
    const pad = 0.35;
    const apron: Box =
      d.side === "bottom" ? [d.from - pad, outer[3], d.to + pad, outer[3] + depth]
      : d.side === "top" ? [d.from - pad, outer[1] - depth, d.to + pad, outer[1]]
      : d.side === "left" ? [outer[0] - depth, d.from - pad, outer[0], d.to + pad]
      : [outer[2], d.from - pad, outer[2] + depth, d.to + pad];
    group.add(boxMesh(apron, -0.164, -0.004, slabMat));
    addFloor(group, apron, 1.0, gapMat, tileMat);
    const sill: Box = d.side === "bottom" || d.side === "top" ? [d.from, outer[d.side === "bottom" ? 3 : 1] - 0.08, d.to, outer[d.side === "bottom" ? 3 : 1] + 0.08] : [outer[d.side === "left" ? 0 : 2] - 0.08, d.from, outer[d.side === "left" ? 0 : 2] + 0.08, d.to];
    const plate = boxMesh(d.side === "bottom" ? [sill[0], sill[1] - 0.08, sill[2], sill[3]] : sill, -0.004, 0.006, std(ROOM_COLORS.threshold, 0.5));
    plate.castShadow = false;
    group.add(plate);
  }

  for (const wall of walls) {
    for (const p of piecesOf(wall, windows)) {
      if (p.glass) {
        const g = boxMesh(p.box, 0, p.y1, glassMat);
        g.castShadow = false;
        g.renderOrder = 3;
        group.add(g);
        continue;
      }
      const top = p.y1 === (wall.height === "full" ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT);
      const w = boxMesh(p.box, p.y0, p.y1, [wallMat, wallMat, top ? cutMat : wallMat, wallMat, wallMat, wallMat]);
      w.name = wall.kind === "partition" ? "wall.partition" : "wall";
      group.add(w);
    }
  }

  const cx = (roomRect[0] + roomRect[2]) / 2;
  const cy = (roomRect[1] + roomRect[3]) / 2;
  for (const wall of walls.filter((w) => w.height === "full")) {
    const along = horizontal(wall.box);
    const face = along ? (cy > wall.box[3] ? wall.box[3] : wall.box[1]) : cx > wall.box[2] ? wall.box[2] : wall.box[0];
    const dir = along ? (cy > wall.box[3] ? 1 : -1) : cx > wall.box[2] ? 1 : -1;
    const a0 = Math.max(along ? wall.box[0] : wall.box[1], along ? roomRect[0] : roomRect[1]);
    const a1 = Math.min(along ? wall.box[2] : wall.box[3], along ? roomRect[2] : roomRect[3]);
    if (a1 - a0 < 0.2) continue;
    const at = (a: number, off: number): [number, number] => (along ? [a, face + dir * off] : [face + dir * off, a]);
    const strip = (a: number, b: number, y: number, h: number, t: number, mat: THREE.Material) => {
      const [x, z] = at((a + b) / 2, t / 2);
      const m = new THREE.Mesh(along ? new THREE.BoxGeometry(b - a, h, t) : new THREE.BoxGeometry(t, h, b - a), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      group.add(m);
    };
    strip(a0, a1, 0.04, 0.08, 0.02, baseMat);
    strip(a0 + 0.05, a1 - 0.05, FULL_WALL_HEIGHT - 0.24, 0.025, 0.02, stripMat);
    const open = windows.filter((o) => o.side === wall.outer);
    for (let a = a0 + 1.2; a < a1 - 0.1; a += 1.2) {
      if (open.some((o) => a > o.from - 0.05 && a < o.to + 0.05)) continue;
      strip(a - 0.006, a + 0.006, (0.1 + FULL_WALL_HEIGHT - 0.02) / 2, FULL_WALL_HEIGHT - 0.12, 0.006, seamMat);
    }
    for (const o of open) {
      const len = o.to - o.from;
      const mid = (o.from + o.to) / 2;
      const mid3 = along ? (wall.box[1] + wall.box[3]) / 2 : (wall.box[0] + wall.box[2]) / 2;
      const frame = (s: number, e: number, y0: number, y1: number) => {
        const m = new THREE.Mesh(along ? new THREE.BoxGeometry(e - s, y1 - y0, 0.07) : new THREE.BoxGeometry(0.07, y1 - y0, e - s), frameMat);
        m.position.set(along ? (s + e) / 2 : mid3 + dir * 0.02, (y0 + y1) / 2, along ? mid3 + dir * 0.02 : (s + e) / 2);
        m.castShadow = m.receiveShadow = true;
        group.add(m);
      };
      const ft = 0.05;
      frame(o.from, o.to, WINDOW_SILL, WINDOW_SILL + ft);
      frame(o.from, o.to, WINDOW_HEAD - ft, WINDOW_HEAD);
      frame(o.from, o.from + ft, WINDOW_SILL, WINDOW_HEAD);
      frame(o.to - ft, o.to, WINDOW_SILL, WINDOW_HEAD);
      const panes = Math.max(2, Math.round(len / 1.6));
      for (let k = 1; k < panes; k++) frame(o.from + (len * k) / panes - 0.018, o.from + (len * k) / panes + 0.018, WINDOW_SILL, WINDOW_HEAD);
      const [sx, sz] = at(mid, 0.08);
      const sillBoard = new THREE.Mesh(along ? new THREE.BoxGeometry(len + 0.1, 0.03, 0.16) : new THREE.BoxGeometry(0.16, 0.03, len + 0.1), frameMat);
      sillBoard.position.set(sx, WINDOW_SILL - 0.015, sz);
      sillBoard.castShadow = sillBoard.receiveShadow = true;
      group.add(sillBoard);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(len, WINDOW_HEAD - WINDOW_SILL), glassMat);
      glass.position.set(along ? mid : mid3, (WINDOW_SILL + WINDOW_HEAD) / 2, along ? mid3 : mid);
      if (!along) glass.rotation.y = Math.PI / 2;
      glass.renderOrder = 3;
      group.add(glass);
    }
  }

  const spaces: THREE.ShaderMaterial[] = [];
  for (const o of windows) {
    const wall = walls.find((w) => w.height === "full" && w.outer === o.side);
    if (!wall) continue;
    const along = horizontal(wall.box);
    const backW = o.to - o.from + 0.9;
    const backH = 2.3;
    const mat = spaceMaterial(backW, backH);
    spaces.push(mat);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(backW, backH), mat);
    const behind = along ? (wall.box[1] < roomRect[1] ? wall.box[1] - 0.1 : wall.box[3] + 0.1) : wall.box[0] < roomRect[0] ? wall.box[0] - 0.1 : wall.box[2] + 0.1;
    const centre = o.from - 0.5 + backW / 2;
    back.position.set(along ? centre : behind, 0.45 + backH / 2, along ? behind : centre);
    if (!along) back.rotation.y = Math.PI / 2;
    group.add(back);
  }

  const x0 = Math.min(...typewriters.map((t) => t.box[0])) - 0.3;
  const x1 = Math.max(...typewriters.map((t) => t.box[2])) + 0.3;
  const y0 = Math.min(...typewriters.map((t) => t.box[1])) - 0.1;
  const y1 = Math.max(...typewriters.map((t) => t.stand.y)) + 0.75;
  const rug = new THREE.Mesh(rounded(x1 - x0, y1 - y0, 0.22, 0.008), std(ROOM_COLORS.rug, 0.95));
  rug.position.set((x0 + x1) / 2, 0.003, (y0 + y1) / 2);
  rug.receiveShadow = true;
  const rugInner = new THREE.Mesh(rounded(x1 - x0 - 0.28, y1 - y0 - 0.28, 0.14, 0.008), std(ROOM_COLORS.rugInner, 0.95));
  rugInner.position.set((x0 + x1) / 2, 0.0075, (y0 + y1) / 2);
  rugInner.receiveShadow = true;
  group.add(rug, rugInner);

  for (const d of decor) {
    const g = new THREE.Group();
    g.name = `decor.${d.name}`;
    if (d.name === "saksi") plant(g, d.box);
    else if (d.name === "puf") pouf(g, d.box);
    else crates(g, d.box);
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.name = g.name;
    });
    group.add(g);
  }

  return {
    group,
    update(time: number) {
      for (const s of spaces) s.uniforms.uTime.value = time;
    },
  };
}
