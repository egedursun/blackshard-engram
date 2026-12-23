import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { text } from "../../../fx/glyph";
import { CABINET_COLS, CABINET_HEIGHT, CABINET_ROWS, ORB_RADIUS } from "../../../items/library";
import type { Placement } from "../../../items/spec";
import type { Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { bump, num, ramp, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { effect, modelPoint, palmLocal, reach, tool } from "./common";

export const ORB_TONES = ["#62bdf5", "#a985f5", "#ff9f6b"];

export const CAB = {
  list: 3.2,
  map: 3.4,
  search: 2.8,
  msearch: 3.6,
  count: 3.2,
  sway: 0.42,
  steps: 4,
  stepLift: 0.06,
  touchGap: 0.03,
  counterStart: 1284,
  counterY: 0.08,
  counterZ: 0.056,
  digitH: 0.07,
  hover: 0.075,
  mapLift: 0.28,
  mapSpread: 1.35,
  ghostGlow: 1.1,
  orbGlow: 1.6,
  tagGlow: 2.2,
  cellGlow: 1.4,
  riseTop: 2.12,
  countRest: 0.17,
};

export type Cell = { r: number; c: number };

export function cabinetGeom(place: Pick<Placement, "w" | "d" | "glass">) {
  const inner = place.w - 0.08;
  const colW = inner / CABINET_COLS;
  const pitch = (CABINET_HEIGHT - 0.045 - 0.08) / CABINET_ROWS;
  const orbZ = (place.glass ? -1 : 1) * (place.d / 2 - 0.135);
  const x = (c: number) => -inner / 2 + (c + 0.5) * colW;
  const shelf = (r: number) => 0.08 + r * pitch;
  const y = (r: number) => shelf(r) + 0.025 + 0.014 + ORB_RADIUS * 0.94;
  const has = (r: number, c: number) => (r * 5 + c * 3) % 11 !== 4;
  const tone = (r: number, c: number) => (r * 2 + c) % ORB_TONES.length;
  return { inner, colW, pitch, orbZ, x, y, shelf, has, tone, front: place.d / 2, touchZ: place.d / 2 + CAB.touchGap };
}

const listRows = [3, 2, 3, 1];

function listCell(t: number, localX: number, place: Placement): Cell {
  const g = cabinetGeom(place);
  const c = Math.max(0, Math.min(CABINET_COLS - 1, Math.round((localX + g.inner / 2) / g.colW - 0.5)));
  const r = listRows[Math.floor((t / CAB.list) * listRows.length) % listRows.length];
  return { r, c };
}

function sway(t: number): number {
  return CAB.sway * Math.sin((t / CAB.list) * Math.PI * 2);
}

function stepFeet(f: Frame, t: number, period: number, steps: number, amount: number): Frame {
  const ph = Math.sin((t / period) * Math.PI * 2 * steps);
  for (const side of ["L", "R"] as const) {
    const foot = f.feet[side];
    if (!foot) continue;
    const up = Math.max(0, side === "L" ? ph : -ph) * amount;
    foot.p = [foot.p[0], ANKLE + CAB.stepLift * up, foot.p[2]];
  }
  return f;
}

const searchCells: Cell[] = [
  { r: 3, c: 4 },
  { r: 2, c: 3 },
  { r: 3, c: 5 },
];

const msearchCells: Cell[] = [
  { r: 1, c: 1 },
  { r: 3, c: 2 },
  { r: 2, c: 4 },
  { r: 4, c: 5 },
  { r: 1, c: 6 },
];

const mapCells: Cell[] = [2, 3, 4, 5].map((c) => ({ r: 3, c }));

const countCells: { c: number; side: "L" | "R" }[] = [
  { c: 2, side: "L" },
  { c: 3, side: "L" },
  { c: 4, side: "R" },
  { c: 5, side: "R" },
];

const COUNT_ROW = 3;

function countBeat(t: number): { i: number; local: number } {
  const span = CAB.count / countCells.length;
  const i = Math.min(countCells.length - 1, Math.floor(t / span));
  return { i, local: (t - i * span) / span };
}

function searchCell(cycle: number, place: Placement): Cell {
  const g = cabinetGeom(place);
  const c = searchCells[((cycle % searchCells.length) + searchCells.length) % searchCells.length];
  return g.has(c.r, c.c) ? c : searchCells[0];
}

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

const ListIndexTool = tool({
  id: "ListIndexTool",
  item: "orb_cabinet",
  loop: CAB.list,
  pose(_ctx, s, f, t) {
    const r = sway(t);
    const g = cabinetGeom(s.place);
    const p = m(s, r, 0, 0.72);
    const w = { ...f, x: p[0], y: p[2] };
    const speed = Math.abs(Math.cos((t / CAB.list) * Math.PI * 2));
    stepFeet(w, t, CAB.list, CAB.steps, speed);
    const q = CAB.list / listRows.length;
    const keys: [number, number][] = [[0, g.y(listRows[listRows.length - 1])]];
    listRows.forEach((row, k) => {
      keys.push([k * q + 0.3, g.y(row)]);
      keys.push([(k + 1) * q, g.y(row)]);
    });
    w.look = { p: m(s, r, num(t, keys), g.front), w: 1 };
    return w;
  },
});

const IndexMappingTool = tool({
  id: "IndexMappingTool",
  item: "orb_cabinet",
  loop: CAB.map,
  pose(_ctx, s, f, t) {
    const L = CAB.map;
    const spread = num(t, [
      [0, 0],
      [0.5, 0],
      [1.5, 1],
      [2.5, 1],
      [3.1, 0],
      [L, 0],
    ]);
    const y = 1.2 + 0.12 * spread;
    const x = 0.08 + 0.3 * spread;
    const z = 0.44 - 0.04 * spread;
    f.hands.L = reach(m(s, -x, y, z), "L", { wrist: [0, 0, -0.5 * spread] });
    f.hands.R = reach(m(s, x, y, z), "R", { wrist: [0, 0, 0.5 * spread] });
    f.look = { p: m(s, 0, 1.4, 0.3), w: 1 };
    return f;
  },
});

function searchPose(s: Spot, f: Frame, t: number): Frame {
  const L = CAB.search;
  const out = num(t, [
    [0, 0.25],
    [0.5, 1],
    [2.2, 1],
    [L, 0.25],
  ]);
  f.hands.R = reach(m(s, 0.15, 1.05 + 0.15 * out, 0.62 - 0.2 * out), "R", { twist: -1.3 * out, wrist: [0.15, 0, 0] });
  const g = cabinetGeom(s.place);
  const at = vec(t, [
    [0, [0.2, g.y(3), g.front]],
    [0.7, [0.2, g.y(3), g.front]],
    [1.4, [0.15, 1.3, 0.42]],
    [2.0, [0.15, 1.3, 0.42]],
    [2.6, [0.2, g.y(3), g.front]],
    [L, [0.2, g.y(3), g.front]],
  ]);
  f.look = { p: m(s, at[0], at[1], at[2]), w: 1 };
  return f;
}

const SearchIndexTool = tool({
  id: "SearchIndexTool",
  item: "orb_cabinet",
  loop: CAB.search,
  pose: (_ctx, s, f, t) => searchPose(s, f, t),
});

const MsearchTool = tool({
  id: "MsearchTool",
  item: "orb_cabinet",
  loop: CAB.msearch,
  pose(_ctx, s, f, t) {
    const L = CAB.msearch;
    const up = num(t, [
      [0, 0],
      [0.3, 0],
      [1.1, 1],
      [2.6, 1],
      [3.3, 0],
      [L, 0],
    ]);
    const lift = 0.04 * Math.sin((t / L) * Math.PI * 4) * up;
    f.hands.L = reach(m(s, -0.2 - 0.16 * up, 1.02 + 0.8 * up + lift, 0.62 - 0.1 * up), "L", { elbow: [1, -1 + 0.8 * up, -0.2], wrist: [-0.3 * up, 0, 0] });
    f.hands.R = reach(m(s, 0.2 + 0.16 * up, 1.02 + 0.8 * up - lift, 0.62 - 0.1 * up), "R", { elbow: [-1, -1 + 0.8 * up, -0.2], wrist: [-0.3 * up, 0, 0] });
    f.look = { p: m(s, 0, 1.4 + 0.5 * up, 0.1), w: 1 };
    return f;
  },
});

const CountTool = tool({
  id: "CountTool",
  item: "orb_cabinet",
  loop: CAB.count,
  pose(_ctx, s, f, t) {
    const g = cabinetGeom(s.place);
    const { i, local } = countBeat(t);
    const touch = bump(local, 0.05, 0.95, 0.25);
    for (const side of ["L", "R"] as const) {
      const cur = countCells[i].side === side ? countCells[i] : null;
      const rest: Vec3 = [side === "L" ? -CAB.countRest : CAB.countRest, 0.94, 0.5];
      const press: Vec3 = [cur ? g.x(cur.c) : rest[0], g.y(COUNT_ROW), g.touchZ];
      const k = cur ? touch : 0;
      const p: Vec3 = [rest[0] + (press[0] - rest[0]) * k, rest[1] + (press[1] - rest[1]) * k, rest[2] + (press[2] - rest[2]) * k];
      f.hands[side] = reach(m(s, p[0], p[1], p[2]), side, { wrist: [0.15, 0, 0], elbow: side === "L" ? [0.35, -1, -0.6] : [-0.35, -1, -0.6] });
    }
    const gaze = g.x(countCells[i].c);
    f.look = { p: m(s, gaze, g.y(COUNT_ROW) + 0.1 * ramp(local, 0.7, 1), g.front), w: 1 };
    return f;
  },
});

type Slot = { mesh: THREE.InstancedMesh; index: number; matrix: THREE.Matrix4; at: THREE.Vector3 };

function orbSlots(live: Live): Map<string, Slot> {
  const out = new Map<string, Slot>();
  const g = cabinetGeom(live.place);
  for (const o of live.parts("cabinet.orb")) {
    const mesh = o as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) continue;
    const mi = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, mi);
      const at = new THREE.Vector3().setFromMatrixPosition(mi);
      let best = "";
      let bd = Infinity;
      for (let r = 0; r < CABINET_ROWS; r++)
        for (let c = 0; c < CABINET_COLS; c++) {
          const d = Math.hypot(at.x - g.x(c), at.y - g.y(r));
          if (d < bd) {
            bd = d;
            best = `${r},${c}`;
          }
        }
      out.set(best, { mesh, index: i, matrix: mi.clone(), at });
    }
  }
  return out;
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function sphere(color: string, glow: number, radius = ORB_RADIUS): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 14), fxMat(color, glow));
  o.name = "fx.orb";
  o.castShadow = false;
  return o;
}

function cabinetFx(live: Live) {
  const g = cabinetGeom(live.place);
  const slots = orbSlots(live);
  const hidden = new Set<string>();
  const hide = (keys: string[]) => {
    const want = new Set(keys);
    for (const k of [...hidden]) {
      if (want.has(k)) continue;
      const s = slots.get(k);
      if (s) {
        s.mesh.setMatrixAt(s.index, s.matrix);
        s.mesh.instanceMatrix.needsUpdate = true;
      }
      hidden.delete(k);
    }
    for (const k of want) {
      if (hidden.has(k)) continue;
      const s = slots.get(k);
      if (!s) continue;
      s.mesh.setMatrixAt(s.index, ZERO);
      s.mesh.instanceMatrix.needsUpdate = true;
      hidden.add(k);
    }
  };
  const flyers = Array.from({ length: 5 }, () => {
    const o = sphere(ORB_TONES[0], CAB.orbGlow);
    live.overlay.add(o);
    return o;
  });
  const cell = new THREE.Mesh(new THREE.PlaneGeometry(g.colW * 3 - 0.03, g.pitch - 0.05), fxMat("#a8ecf5", CAB.cellGlow, 0.7));
  cell.name = "fx.cell";
  live.overlay.add(cell);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(g.inner - 0.02, 0.014, 0.014), fxMat("#59d6e8", 2.6));
  strip.name = "fx.cell.strip";
  live.overlay.add(strip);
  const ghosts = mapCells.map(() => {
    const grp = new THREE.Group();
    grp.name = "fx.ghost";
    const box = new THREE.Mesh(new THREE.BoxGeometry(g.colW - 0.04, g.pitch - 0.06, 0.26), fxMat("#a8ecf5", CAB.ghostGlow * 0.5, 0.34));
    box.name = "fx.ghost.box";
    const edge = new THREE.Mesh(new THREE.BoxGeometry(g.colW - 0.02, 0.012, 0.27), fxMat("#59d6e8", 2));
    edge.position.y = -(g.pitch - 0.06) / 2;
    edge.name = "fx.ghost.edge";
    const orb = sphere(ORB_TONES[0], CAB.orbGlow);
    orb.position.y = -0.03;
    const tag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.008), fxMat("#ffd45c", CAB.tagGlow));
    tag.position.set(0, -(g.pitch - 0.06) / 2 - 0.035, 0.14);
    tag.name = "fx.ghost.tag";
    grp.add(box, edge, orb, tag);
    live.overlay.add(grp);
    return { grp, orb, tag };
  });
  const halo = new THREE.Mesh(new THREE.RingGeometry(ORB_RADIUS * 0.95, ORB_RADIUS * 1.4, 32), fxMat("#ffd45c", 3.2));
  halo.name = "fx.touch";
  live.overlay.add(halo);
  const digits = live.parts("glow.digits");
  const counter = new THREE.Group();
  counter.name = "fx.counter";
  counter.position.set(0, CABINET_HEIGHT + CAB.counterY, 0.02 + CAB.counterZ);
  live.overlay.add(counter);
  const digitMat = fxMat("#59d6e8", 2.2);
  let shown = -1;
  const setCount = (n: number | null) => {
    for (const d of digits) d.visible = n === null;
    counter.visible = n !== null;
    if (n === null || n === shown) return;
    shown = n;
    counter.clear();
    counter.add(text(String(n), CAB.digitH, digitMat, 0.18));
  };
  const orbAt = (o: THREE.Mesh, cellOf: { r: number; c: number }, p: THREE.Vector3, vis: number) => {
    (o.material as THREE.MeshStandardMaterial).color.set(ORB_TONES[g.tone(cellOf.r, cellOf.c)]);
    (o.material as THREE.MeshStandardMaterial).emissive.set(ORB_TONES[g.tone(cellOf.r, cellOf.c)]);
    o.position.copy(p);
    fade(o, vis);
  };
  const slotAt = (c: Cell) => new THREE.Vector3(g.x(c.c), g.y(c.r), g.orbZ);
  return (st: FxState) => {
    for (const o of flyers) o.visible = false;
    for (const gh of ghosts) gh.grp.visible = false;
    cell.visible = false;
    strip.visible = false;
    halo.visible = false;
    const on = effect(st);
    let hide2: string[] = [];
    let count: number | null = null;
    if (st.move === "ListIndexTool" && on > 0 && st.actor) {
      const x = modelPoint(live.place, new THREE.Vector3(st.actor.x, 0, st.actor.y)).x;
      const c = listCell(st.phase === "loop" ? st.t : 0, x, live.place);
      cell.position.set(g.x(c.c), g.shelf(c.r) + g.pitch / 2, live.place.glass ? g.front - 0.03 : -g.front + 0.035);
      strip.position.set(0, g.shelf(c.r) + 0.03, g.front - 0.008);
      cell.visible = strip.visible = true;
      fade(cell, on * 0.9);
      fade(strip, on);
    }
    const frozen = st.phase === "loop" ? st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : null;
    const vis = st.phase === "loop" ? 1 : on;
    if (st.move === "SearchIndexTool" && on > 0) {
      const c = searchCell(st.cycle, live.place);
      const palm = palmLocal(live.place, st, "R");
      const k = frozen !== null ? bump(frozen, 0.5, 2.7, 0.75) : 0;
      if (palm && k > 0) {
        const hover = palm.clone().add(new THREE.Vector3(0, CAB.hover, 0));
        const p = slotAt(c).lerp(hover, k);
        p.y += Math.sin(k * Math.PI) * 0.05;
        orbAt(flyers[0], c, p, vis);
        hide2 = [`${c.r},${c.c}`];
      }
    }
    if (st.move === "MsearchTool" && on > 0) {
      const k = frozen !== null ? bump(frozen, 0.6, 3.4, 1.4) : 0;
      if (k > 0) {
        msearchCells.forEach((c, i) => {
          if (!g.has(c.r, c.c)) return;
          const a = (i / (msearchCells.length - 1) - 0.5) * 1.6;
          const top = new THREE.Vector3(Math.sin(a) * 0.62, CAB.riseTop + Math.cos(a * 1.6) * 0.16 + 0.04 * Math.sin(st.time * 3 + i), g.front + 0.42);
          const q = Math.min(1, Math.max(0, k * 1.15 - i * 0.03));
          orbAt(flyers[i], c, slotAt(c).lerp(top, q), vis);
          hide2.push(`${c.r},${c.c}`);
        });
      }
    }
    if (st.move === "IndexMappingTool" && on > 0) {
      const t = frozen ?? 0;
      const k = frozen !== null ? bump(t, 0.4, 3.2, 1.2) : 0;
      if (k > 0) {
        mapCells.forEach((c, i) => {
          const gh = ghosts[i];
          gh.grp.visible = true;
          const x = g.x(c.c) * (1 + (CAB.mapSpread - 1) * k);
          gh.grp.position.set(x, g.shelf(c.r) + g.pitch / 2 + CAB.mapLift * k + 0.04 * Math.sin(i * 1.7) * k, g.orbZ + (g.front + 0.12 - g.orbZ) * k);
          gh.orb.material = gh.orb.material as THREE.Material;
          (gh.orb.material as THREE.MeshStandardMaterial).color.set(ORB_TONES[g.tone(c.r, c.c)]);
          (gh.orb.material as THREE.MeshStandardMaterial).emissive.set(ORB_TONES[g.tone(c.r, c.c)]);
          gh.orb.visible = g.has(c.r, c.c);
          fade(gh.grp, Math.min(1, k * 1.5) * vis);
          const lit = Math.min(1, Math.max(0, (t - 1.2 - i * 0.25) / 0.2)) * (t < 2.8 ? 1 : Math.max(0, 1 - (t - 2.8) / 0.3));
          fade(gh.tag, lit * vis);
          if (g.has(c.r, c.c)) hide2.push(`${c.r},${c.c}`);
        });
      }
    }
    if (st.move === "CountTool" && st.phase !== "idle") {
      const t = st.phase === "loop" ? st.t : st.phase === "exit" ? CAB.count : 0;
      const { i, local } = countBeat(t);
      const done = st.phase === "enter" ? 0 : i + (local > 0.5 ? 1 : 0);
      count = CAB.counterStart + Math.max(0, st.cycle) * countCells.length + done;
      if (st.phase === "loop") {
        const pulse = bump(local, 0.4, 0.95);
        if (pulse > 0) {
          const c = { r: COUNT_ROW, c: countCells[i].c };
          const o = flyers[0];
          orbAt(o, c, slotAt(c), pulse);
          o.scale.setScalar(1.06);
          halo.visible = true;
          halo.position.set(g.x(c.c), g.y(COUNT_ROW), g.front + 0.005);
          halo.scale.setScalar(0.8 + 0.5 * pulse);
          fade(halo, pulse);
        }
      }
    } else flyers[0].scale.setScalar(1);
    hide(hide2);
    setCount(count);
  };
}

export const CABINET_KIT: Kit = {
  kind: "orb_cabinet",
  moves: [ListIndexTool, IndexMappingTool, SearchIndexTool, MsearchTool, CountTool],
  fx: cabinetFx,
};
