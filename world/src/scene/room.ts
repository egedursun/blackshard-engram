import * as THREE from "three";
import { CUT_WALL_HEIGHT, FULL_WALL_HEIGHT, doors, room, typewriter, walls, windows, type Wall, type WindowOpening } from "../layout";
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
};

const std = (color: string, roughness = 0.6, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

export type RoomScene = {
  group: THREE.Group;
  update(time: number): void;
};

type Span = { a: number; b: number; y0: number; y1: number };

function spansFor(wall: Wall, opening: WindowOpening[], gaps: { from: number; to: number }[]): Span[] {
  const horizontal = wall.from.y === wall.to.y;
  const a0 = horizontal ? Math.min(wall.from.x, wall.to.x) : Math.min(wall.from.y, wall.to.y);
  const a1 = horizontal ? Math.max(wall.from.x, wall.to.x) : Math.max(wall.from.y, wall.to.y);
  const h = wall.height === "full" ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT;
  const out: Span[] = [];
  let cursor = a0;
  const all = [...opening.map((w) => ({ ...w, door: false })), ...gaps.map((g) => ({ ...g, sill: 0, head: 0, door: true }))];
  for (const w of all.sort((p, q) => p.from - q.from)) {
    if (wall.height === "full" && !w.door) {
      out.push({ a: cursor, b: w.from, y0: 0, y1: h });
      out.push({ a: w.from, b: w.to, y0: 0, y1: w.sill });
      out.push({ a: w.from, b: w.to, y0: w.head, y1: h });
    } else {
      out.push({ a: cursor, b: w.from, y0: 0, y1: h });
    }
    cursor = w.to;
  }
  out.push({ a: cursor, b: a1, y0: 0, y1: h });
  return out.filter((s) => s.b - s.a > 1e-3);
}

function wallMesh(wall: Wall, span: Span, faceMat: THREE.Material, cutMat: THREE.Material): THREE.Mesh {
  const horizontal = wall.from.y === wall.to.y;
  const len = span.b - span.a;
  const h = span.y1 - span.y0;
  const geo = horizontal ? new THREE.BoxGeometry(len, h, wall.thickness) : new THREE.BoxGeometry(wall.thickness, h, len);
  const isTop = span.y1 === (wall.height === "full" ? FULL_WALL_HEIGHT : CUT_WALL_HEIGHT);
  const mats = [faceMat, faceMat, isTop ? cutMat : faceMat, faceMat, faceMat, faceMat];
  const m = new THREE.Mesh(geo, mats);
  const mid = (span.a + span.b) / 2;
  if (horizontal) m.position.set(mid, span.y0 + h / 2, wall.from.y);
  else m.position.set(wall.from.x, span.y0 + h / 2, mid);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function buildRoom(): RoomScene {
  const group = new THREE.Group();
  group.name = room.id;
  const wallMat = std(ROOM_COLORS.wall, 0.82);
  const cutMat = std(ROOM_COLORS.cut, 0.9);
  const seamMat = std(ROOM_COLORS.panelSeam, 0.9);
  const baseMat = std(ROOM_COLORS.base, 0.7);
  const stripMat = std(ROOM_COLORS.strip, 0.4, { emissive: new THREE.Color(ROOM_COLORS.strip), emissiveIntensity: 1.3 });

  const slab = new THREE.Mesh(new THREE.BoxGeometry(room.w + 0.4, 0.16, room.d + 0.4), std(ROOM_COLORS.slab, 0.9));
  slab.position.set(room.w / 2, -0.08 - 0.004, room.d / 2);
  slab.receiveShadow = true;
  group.add(slab);
  const gapFloor = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d), std(ROOM_COLORS.floorGap, 0.9));
  gapFloor.rotation.x = -Math.PI / 2;
  gapFloor.position.set(room.w / 2, -0.003, room.d / 2);
  gapFloor.receiveShadow = true;
  group.add(gapFloor);

  const tile = 1.0;
  const gap = 0.014;
  const cols = Math.round(room.w / tile);
  const rows = Math.round(room.d / tile);
  const tileGeo = new THREE.BoxGeometry(tile - gap, 0.02, tile - gap);
  tileGeo.translate(0, -0.01, 0);
  const tiles = new THREE.InstancedMesh(tileGeo, std("#ffffff", 0.55, { envMapIntensity: 0.6 }), cols * rows);
  const m4 = new THREE.Matrix4();
  const c = new THREE.Color();
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < cols; q++) {
      m4.makeTranslation(q * tile + tile / 2, 0, r * tile + tile / 2);
      tiles.setMatrixAt(i, m4);
      tiles.setColorAt(i, c.set((q + r) % 2 ? ROOM_COLORS.floorTile : ROOM_COLORS.floorTileAlt));
      i++;
    }
  }
  tiles.receiveShadow = true;
  group.add(tiles);

  for (const wall of walls) {
    const open = windows.filter((w) => w.wall === wall.id);
    const gaps = doors.filter((d) => d.wall === wall.id);
    for (const span of spansFor(wall, open, gaps)) group.add(wallMesh(wall, span, wallMat, cutMat));
  }

  const rugShape = (w: number, d: number, r: number) => {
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
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.012, bevelSegments: 2, curveSegments: 12 });
    g.rotateX(-Math.PI / 2);
    return g;
  };
  const rugX = typewriter.box.x + typewriter.box.w / 2;
  const rugZ = typewriter.box.y + 1.0;
  const rug = new THREE.Mesh(rugShape(2.3, 1.75, 0.22), std(ROOM_COLORS.rug, 0.95));
  rug.position.set(rugX, 0.003, rugZ);
  rug.receiveShadow = true;
  group.add(rug);
  const rugInner = new THREE.Mesh(rugShape(2.02, 1.47, 0.14), std(ROOM_COLORS.rugInner, 0.95));
  rugInner.position.set(rugX, 0.0075, rugZ);
  rugInner.receiveShadow = true;
  group.add(rugInner);

  const north = walls.find((w) => w.id === "north")!;
  const west = walls.find((w) => w.id === "west")!;
  const innerN = north.from.y + north.thickness / 2;
  const innerW = west.from.x + west.thickness / 2;
  const win = windows[0];
  const seamGeoV = new THREE.BoxGeometry(0.012, FULL_WALL_HEIGHT - 0.12, 0.006);
  const addSeam = (x: number, z: number, alongX: boolean, y0 = 0.1, y1 = FULL_WALL_HEIGHT - 0.02) => {
    const g = seamGeoV.clone();
    const s = new THREE.Mesh(g, seamMat);
    s.scale.y = (y1 - y0) / (FULL_WALL_HEIGHT - 0.12);
    s.position.set(x, (y0 + y1) / 2, z);
    if (!alongX) s.rotation.y = Math.PI / 2;
    s.receiveShadow = true;
    group.add(s);
  };
  for (let x = 1.0; x < room.w; x += 1.2) {
    if (x > win.from - 0.05 && x < win.to + 0.05) continue;
    addSeam(x, innerN + 0.003, true);
  }
  for (let z = 1.2; z < room.d; z += 1.2) addSeam(innerW + 0.003, z, false);

  const baseN = new THREE.Mesh(new THREE.BoxGeometry(room.w, 0.08, 0.02), baseMat);
  baseN.position.set(room.w / 2, 0.04, innerN + 0.01);
  const baseW = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, room.d), baseMat);
  baseW.position.set(innerW + 0.01, 0.04, room.d / 2);
  for (const b of [baseN, baseW]) {
    b.receiveShadow = true;
    group.add(b);
  }

  const stripY = FULL_WALL_HEIGHT - 0.24;
  const stripN = new THREE.Mesh(new THREE.BoxGeometry(room.w - 0.1, 0.025, 0.02), stripMat);
  stripN.position.set(room.w / 2, stripY, innerN + 0.012);
  const stripW = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, room.d - 0.1), stripMat);
  stripW.position.set(innerW + 0.012, stripY, room.d / 2);
  group.add(stripN, stripW);

  const frameMat = std(ROOM_COLORS.frame, 0.35, { metalness: 0.2 });
  const winW = win.to - win.from;
  const winH = win.head - win.sill;
  const wz = north.from.y;
  const frameT = 0.05;
  const addFrame = (w: number, h: number, x: number, y: number) => {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.07), frameMat);
    f.position.set(x, y, wz + 0.02);
    f.castShadow = true;
    f.receiveShadow = true;
    group.add(f);
  };
  addFrame(winW, frameT, win.from + winW / 2, win.sill + frameT / 2);
  addFrame(winW, frameT, win.from + winW / 2, win.head - frameT / 2);
  addFrame(frameT, winH, win.from + frameT / 2, win.sill + winH / 2);
  addFrame(frameT, winH, win.to - frameT / 2, win.sill + winH / 2);
  for (let k = 1; k < 3; k++) addFrame(0.035, winH - frameT * 2, win.from + (winW * k) / 3, win.sill + winH / 2);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.1, 0.03, 0.16), frameMat);
  sill.position.set(win.from + winW / 2, win.sill - 0.015, wz + 0.1);
  sill.receiveShadow = true;
  sill.castShadow = true;
  group.add(sill);

  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(winW, winH),
    new THREE.MeshPhysicalMaterial({ color: ROOM_COLORS.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false }),
  );
  glass.position.set(win.from + winW / 2, win.sill + winH / 2, wz);
  glass.renderOrder = 3;
  group.add(glass);

  const backW = winW + 0.9;
  const backH = 2.35;
  const space = spaceMaterial(backW, backH);
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(backW, backH), space);
  backdrop.position.set(win.from - 0.5 + backW / 2, 0.4 + backH / 2, wz - 0.25);
  group.add(backdrop);

  return {
    group,
    update(time: number) {
      space.uniforms.uTime.value = time;
    },
  };
}
