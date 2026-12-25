import * as THREE from "three";
import type { Box } from "../house";
import { Kit } from "./kit";
import { station } from "./layout";
import { SERVICE } from "./rules";
import { STATION_TONES as T } from "./theme";

type P = { x: number; y: number };
type Seat = { item: string; route: [number, number][]; top: [number, number]; h: number; stand: P; sat: number };
type Phase = "home" | "load" | "out" | "place" | "back" | "unload";
type Bot = {
  id: string;
  root: THREE.Group;
  head: THREE.Group;
  tray: THREE.Group;
  cloche: THREE.Group;
  home: P;
  seats: Seat[];
  phase: Phase;
  clock: number;
  run: { seat: Seat; path: P[]; length: number; duration: number; clearing: boolean } | null;
  placed: Seat | null;
  heading: number;
};

export type Service = { group: THREE.Group; update(dt: number, actors: P[]): void; busy(): boolean; probe(): { id: string; phase: string; placed: string | null }[] };

const std = (color: string, roughness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
const glowing = (color: string, intensity: number) => std(color, 0.4, { emissive: new THREE.Color(color), emissiveIntensity: intensity });
const smooth = (u: number) => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const span = (u: number, a: number, b: number) => smooth((u - a) / (b - a));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function cube(kit: Kit, m: THREE.Material, w: number, h: number, d: number, x: number, y0: number, z: number): void {
  const b: Box = [x - w / 2, z - d / 2, x + w / 2, z + d / 2];
  kit.bevel(m, b, y0, y0 + h, Math.min(0.012, w * 0.08, h * 0.08, d * 0.08));
}

function livery() {
  const S = T.service;
  const F = SERVICE.finish;
  const plate = (c: string) => std(c, F.rough, { metalness: F.metal });
  return { body: plate(S.body), deep: plate(S.deep), trim: plate(S.trim), apron: plate(S.apron), visor: plate(S.visor), eye: glowing(S.eye, F.glow), glow: glowing(S.glow, F.glow), cloche: plate(S.cloche), plate: plate(S.plate) };
}

type Parts = { body: Kit; head: Kit; tray: Kit; cloche: Kit };

function parts(m: ReturnType<typeof livery>): Parts {
  const B = SERVICE.body;
  const R = SERVICE.tray;
  const body = new Kit();
  const y1 = B.hover + 0.08;
  body.box(m.glow, [-0.2, -0.2, 0.2, 0.2], 0.02, 0.035);
  cube(body, m.deep, B.base, 0.08, B.base, 0, B.hover, 0);
  body.box(m.trim, [-B.base / 2, -B.base / 2, B.base / 2, B.base / 2], y1 - 0.015, y1);
  cube(body, m.body, 0.42, B.skirt, 0.38, 0, y1, 0);
  const y2 = y1 + B.skirt;
  cube(body, m.body, 0.36, B.trunk, 0.32, 0, y2, 0);
  body.box(m.apron, [-0.13, 0.19, 0.13, 0.2], y1 + 0.06, y2 + B.trunk - 0.1);
  body.box(m.trim, [-0.13, 0.195, 0.13, 0.205], y2 + B.trunk - 0.1, y2 + B.trunk - 0.08);
  cube(body, m.trim, 0.38, 0.05, 0.34, 0, B.neck - 0.05, 0);
  body.box(m.trim, [-0.05, 0.17, 0.05, 0.19], B.neck - 0.1, B.neck - 0.05);
  cube(body, m.deep, 0.09, 0.09, 0.09, 0.22, B.neck - 0.14, 0);
  cube(body, m.body, 0.07, 0.38, 0.08, 0.23, B.neck - 0.52, 0);
  cube(body, m.trim, 0.075, 0.07, 0.075, 0.23, B.neck - 0.6, 0);
  cube(body, m.deep, 0.09, 0.09, 0.09, R.x, B.neck - 0.14, 0);

  const head = new Kit();
  cube(head, m.deep, 0.08, 0.06, 0.08, 0, 0, 0);
  cube(head, m.body, 0.28, 0.2, 0.24, 0, 0.06, 0);
  head.box(m.visor, [-0.11, 0.115, 0.11, 0.125], 0.12, 0.2);
  head.box(m.eye, [-0.08, 0.124, 0.08, 0.13], 0.15, 0.17);
  cube(head, m.trim, 0.12, 0.03, 0.12, 0, 0.26, 0);

  const tray = new Kit();
  cube(tray, m.body, 0.07, 0.07, R.arm, 0, -0.035, R.arm / 2);
  cube(tray, m.trim, 0.42, 0.025, 0.32, 0.02, 0, R.arm + 0.12);
  cube(tray, m.apron, 0.38, 0.01, 0.28, 0.02, 0.025, R.arm + 0.12);

  const cloche = new Kit();
  cube(cloche, m.plate, 0.24, 0.015, 0.24, 0, 0, 0);
  cube(cloche, m.cloche, 0.19, 0.06, 0.19, 0, 0.015, 0);
  cube(cloche, m.cloche, 0.13, 0.05, 0.13, 0, 0.075, 0);
  cube(cloche, m.trim, 0.035, 0.03, 0.035, 0, 0.125, 0);
  return { body, head, tray, cloche };
}

function anchors(): { root: THREE.Group; head: THREE.Group; tray: THREE.Group; cloche: THREE.Group } {
  const root = new THREE.Group();
  const head = new THREE.Group();
  head.position.y = SERVICE.body.neck;
  root.add(head);
  const tray = new THREE.Group();
  tray.position.set(SERVICE.tray.x, SERVICE.tray.y, SERVICE.tray.z);
  root.add(tray);
  const cloche = new THREE.Group();
  cloche.visible = false;
  return { root, head, tray, cloche };
}

function walk(points: P[]): { path: P[]; length: number } {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return { path: points, length };
}

function along(path: P[], s: number): { at: P; dir: number } {
  let left = s;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) continue;
    if (left <= len || i === path.length - 1) {
      const t = Math.min(1, left / len);
      return { at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, dir: Math.atan2(b.x - a.x, b.y - a.y) };
    }
    left -= len;
  }
  return { at: path[path.length - 1], dir: 0 };
}

export function buildService(options: { reducedMotion?: boolean } = {}): Service {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "station.service";
  const m = livery();
  const stands = new Map(station.items.map((i) => [i.id, { x: i.stand[0], y: i.stand[1] }]));
  const bots: Bot[] = station.service.map((s) => {
    const a = anchors();
    const home = { x: s.home[0], y: s.home[1] };
    a.root.position.set(home.x, 0, home.y);
    group.add(a.root, a.cloche);
    const seats = s.seats.map((q) => ({ ...q, stand: stands.get(q.item) ?? { x: q.top[0], y: q.top[1] }, sat: 0 }));
    return { id: s.id, ...a, home, seats, phase: "home", clock: 0, run: null, placed: null, heading: 0 };
  });
  const toTray = (b: Bot) => {
    b.tray.add(b.cloche);
    b.cloche.position.set(0.02, 0.03, SERVICE.tray.arm + 0.12);
    b.cloche.visible = true;
  };
  const kits = parts(m);
  const n = Math.max(1, bots.length);
  const layers = (["body", "head", "tray", "cloche"] as const).flatMap((k) =>
    kits[k].meshes(`service.${k}`).map((mesh) => {
      const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, n);
      inst.name = mesh.name;
      inst.castShadow = mesh.castShadow;
      inst.receiveShadow = mesh.receiveShadow;
      inst.frustumCulled = false;
      group.add(inst);
      return { part: k, inst };
    }),
  );
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const sync = () => {
    group.updateMatrixWorld(true);
    bots.forEach((b, i) => {
      for (const l of layers) {
        const a = l.part === "body" ? b.root : b[l.part];
        l.inst.setMatrixAt(i, l.part === "cloche" && !a.visible ? hidden : a.matrixWorld);
      }
    });
    for (const l of layers) l.inst.instanceMatrix.needsUpdate = true;
  };
  const toTable = (b: Bot, seat: Seat) => {
    group.add(b.cloche);
    b.cloche.position.set(seat.top[0], seat.h, seat.top[1]);
    b.cloche.rotation.y = 0;
  };
  const start = (b: Bot, seat: Seat, clearing: boolean) => {
    const pts = seat.route.map(([x, y]) => ({ x, y }));
    const { path, length } = walk(pts);
    b.run = { seat, path, length, duration: length / SERVICE.speed + SERVICE.ease * 2, clearing };
    b.phase = clearing ? "out" : "load";
    b.clock = 0;
  };
  const pose = (b: Bot, reach: number, bow: number) => {
    const R = SERVICE.tray;
    b.tray.position.set(R.x, R.y + R.lift * (1 - reach) - R.drop * reach, R.z + 0.18 * reach);
    b.head.rotation.x = bow * SERVICE.bow;
  };
  const place = (b: Bot, x: number, y: number, heading: number) => {
    b.root.position.set(x, 0, y);
    b.root.rotation.y = heading;
    b.heading = heading;
  };
  const step = (b: Bot, dt: number) => {
    const run = b.run;
    b.clock += dt;
    if (b.phase === "home") {
      if (b.placed && b.placed.sat <= 0) start(b, b.placed, true);
      else if (!b.placed) {
        const want = b.seats.find((q) => q.sat >= SERVICE.sit);
        if (want) start(b, want, false);
      }
      return;
    }
    if (!run) return;
    if (b.phase === "load" || b.phase === "unload") {
      const u = still ? 1 : b.clock / SERVICE.load;
      pose(b, Math.sin(Math.min(1, u) * Math.PI) * 0.5, 0);
      if (b.phase === "load" && u >= 0.5 && b.cloche.parent !== b.tray) toTray(b);
      if (b.phase === "unload" && u >= 0.5 && b.cloche.parent === b.tray) b.cloche.visible = false;
      if (u >= 1) {
        pose(b, 0, 0);
        b.phase = b.phase === "load" ? "out" : "home";
        if (b.phase === "home") b.run = null;
        b.clock = 0;
      }
      return;
    }
    if (b.phase === "out" || b.phase === "back") {
      const u = still ? 1 : b.clock / run.duration;
      const path = b.phase === "out" ? run.path : [...run.path].reverse();
      const { at, dir } = along(path, run.length * smooth(u));
      const k = still ? 1 : 1 - Math.exp(-SERVICE.turn * dt);
      const heading = b.heading + wrap(dir - b.heading) * k;
      place(b, at.x, at.y, heading);
      if (u >= 1) {
        b.clock = 0;
        if (b.phase === "out") b.phase = "place";
        else {
          b.phase = run.clearing ? "unload" : "home";
          if (!run.clearing) b.run = null;
        }
      }
      return;
    }
    if (b.phase === "place") {
      const S = SERVICE.steps;
      const u = still ? 1 : b.clock / SERVICE.place;
      const seat = run.seat;
      const pos = b.root.position;
      const face = Math.atan2(seat.top[0] - pos.x, seat.top[1] - pos.z);
      const turn = span(u, 0, S.face);
      b.root.rotation.y = b.heading + wrap(face - b.heading) * turn;
      const reach = u < S.let ? span(u, S.face, S.reach) : 1 - span(u, S.let, S.back);
      const bow = u > S.back ? Math.sin(((u - S.back) / (1 - S.back)) * Math.PI) : 0;
      pose(b, reach, bow);
      if (u >= S.reach && u < 1) {
        if (!run.clearing && b.cloche.parent === b.tray) toTable(b, seat);
        if (run.clearing && b.cloche.parent !== b.tray) toTray(b);
      }
      if (u >= 1) {
        if (!run.clearing && b.cloche.parent === b.tray) toTable(b, seat);
        if (run.clearing && b.cloche.parent !== b.tray) toTray(b);
        b.placed = run.clearing ? null : seat;
        b.heading = face;
        pose(b, 0, 0);
        b.phase = "back";
        b.clock = 0;
      }
    }
  };
  sync();
  return {
    group,
    update(dt, actors) {
      const d = Math.max(0, dt);
      for (const b of bots) {
        for (const q of b.seats) {
          const here = actors.some((a) => Math.hypot(a.x - q.stand.x, a.y - q.stand.y) < SERVICE.near);
          q.sat = here ? q.sat + d : 0;
        }
        step(b, d);
      }
      sync();
    },
    busy: () => bots.some((b) => b.phase !== "home" || (b.placed !== null && b.placed.sat <= 0) || (!b.placed && b.seats.some((q) => q.sat > 0))),
    probe: () => bots.map((b) => ({ id: b.id, phase: b.phase, placed: b.placed?.item ?? null })),
  };
}
