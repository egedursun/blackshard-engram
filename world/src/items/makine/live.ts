import * as THREE from "three";
import { roomBox } from "../../house";
import { itemPlacements, matrixOf } from "../catalog";
import type { Placement } from "../spec";
import type { ChoreView } from "../../protocol/ChoreView";
import type { StationView } from "../../protocol/StationView";
import { NEUTRAL } from "../../scene/theme";
import { BATTERY, CONSOLE, DIAL, GAUGE_RANGE, LAMP_BLINK, LAMP_EASE, LAMP_STAGES, LIVE_MOTION, MAINTENANCE, PANEL, PLANT_ROOM, PLANT_TONES as T, RECYCLER, SCRUBBER, SLOT } from "./dims";
import { dialFront } from "./models";

export type StationLayer = {
  group: THREE.Group;
  set(view: StationView | null): void;
  setChores(chores: ChoreView[]): void;
  update(time: number): void;
  moving(seen: (b: THREE.Box3) => boolean): boolean;
  stats(): { needles: number; lights: number; fills: number };
};

type Needle = { place: Placement; at: [number, number, number]; scale: number; value: (v: StationView) => number; range: [number, number]; seed: number };
type Light = { place: Placement; at: [number, number, number]; size: [number, number]; color: (v: StationView, time: number, stage: (chore: string) => number) => string; lamp?: boolean };
type Fill = { place: Placement; at: [number, number, number]; w: number; h: number; level: (v: StationView) => number };


export function needleAngle(value: number, range: [number, number]): number {
  const f = Math.min(1, Math.max(0, (value - range[0]) / (range[1] - range[0])));
  return -DIAL.sweep + 2 * DIAL.sweep * f;
}

export function litSegments(percent: number, n: number): number {
  return Math.max(0, Math.min(n, Math.round((percent / 100) * n)));
}

export function stageNow(c: ChoreView | undefined, now: number): number {
  if (!c) return 0;
  return Math.min(3, c.stages.filter((at) => at <= now).length);
}

function flowLit(i: number, n: number, time: number, forward: boolean, still: boolean): boolean {
  if (still) return i % 3 === 0;
  const x = forward ? i / n : 1 - i / n;
  const phase = (time * LIVE_MOTION.flowHz * 0.25) % 1;
  return (((x - phase) % 1) + 1) % 1 < 0.22;
}

export function stationLayer(now: () => number, reduced = false): StationLayer {
  const group = new THREE.Group();
  group.name = "station.live";
  const places = new Map(itemPlacements().map((p) => [p.kind, p]));
  const get = (kind: string) => places.get(kind) ?? null;
  const needles: Needle[] = [];
  const lights: Light[] = [];
  const fills: Fill[] = [];
  const range = (k: keyof typeof GAUGE_RANGE) => GAUGE_RANGE[k];
  const front = dialFront();
  const desk = get("control_console");
  const lamp = (chore: string) => (v: StationView, _t: number, stage: (c: string) => number) => {
    void v;
    return T[LAMP_STAGES[stage(chore)]];
  };
  if (desk) {
    const B = CONSOLE.board;
    const face = B.z + B.t / 2;
    const dialAt = (slot: number): [number, number, number] => [CONSOLE.slots[slot], CONSOLE.row, face + front];
    needles.push({ place: desk, at: dialAt(SLOT.water), scale: 1, value: (v) => v.water, range: range("water"), seed: 0.3 });
    needles.push({ place: desk, at: dialAt(SLOT.oxygen), scale: 1, value: (v) => v.oxygen, range: range("oxygen"), seed: 1.7 });
    needles.push({ place: desk, at: dialAt(SLOT.solar), scale: 1, value: (v) => v.solar_kw, range: range("solar"), seed: 2.9 });
    needles.push({ place: desk, at: dialAt(SLOT.draw), scale: 1, value: (v) => v.draw_kw, range: range("draw"), seed: 4.1 });
    const barZ = face + DIAL.housing + DIAL.faceT + 0.002 + 0.003;
    for (let k = 0; k < CONSOLE.bars; k++) {
      const y = CONSOLE.row - DIAL.face / 2 + 0.03 + k * ((DIAL.face - 0.06) / (CONSOLE.bars - 1));
      lights.push({ place: desk, at: [CONSOLE.slots[SLOT.battery], y, barZ], size: [0.1, 0.017], color: (v, t) => barColor(k, CONSOLE.bars, v, t) });
    }
    const F = CONSOLE.flow;
    for (let k = 0; k < F.chevrons; k++) {
      const x = -F.w / 2 + 0.1 + (k * (F.w - 0.2)) / (F.chevrons - 1);
      lights.push({ place: desk, at: [x, F.y, face + 0.0145], size: [0.1, 0.05], color: (v, t) => (flowLit(k, F.chevrons, t, v.solar_kw > v.draw_kw * 0.1, reduced) ? (v.solar_kw > v.draw_kw * 0.1 ? T.solar : T.screenGlow) : T.ledOff) });
    }
    const chores = Object.keys(MAINTENANCE);
    CONSOLE.lamps.xs.forEach((x, k) => lights.push({ place: desk, at: [x, CONSOLE.lamps.y, face + 0.023], size: [CONSOLE.lamps.size, CONSOLE.lamps.size], color: lamp(chores[k]), lamp: true }));
  }
  const recycler = get("water_recycler");
  if (recycler) {
    const K = RECYCLER.tank;
    const L = RECYCLER.glass;
    const f0 = K.z + K.d / 2;
    for (const x of RECYCLER.tanks) fills.push({ place: recycler, at: [x + L.x, RECYCLER.skid.h + L.y0 + 0.02, f0 + 0.019], w: L.fill - 0.012, h: L.h - 0.04, level: (v) => v.water / 100 });
    const C = RECYCLER.control;
    lights.push({ place: recycler, at: [C.x + 0.1, C.y - 0.05, f0 + C.d + 0.024], size: [RECYCLER.lamp, RECYCLER.lamp], color: lamp("tank_check"), lamp: true });
  }
  const scrubber = get("oxygen_scrubber");
  if (scrubber) {
    const mf = SCRUBBER.body.d / 2 + SCRUBBER.module.d + 0.001;
    needles.push({ place: scrubber, at: [SCRUBBER.dial.x, SCRUBBER.dial.y, mf + front * 0.7], scale: 0.7, value: (v) => v.oxygen, range: range("oxygen"), seed: 5.3 });
    const E = SCRUBBER.leds;
    for (let k = 0; k < E.n; k++) lights.push({ place: scrubber, at: [E.x + k * E.pitch, E.y, mf + 0.009], size: [E.size, E.size], color: (_v, t) => (reduced || Math.floor(t * LIVE_MOTION.ledHz * 3) % E.n === k ? T.oxygen : T.ledOff) });
    lights.push({ place: scrubber, at: [SCRUBBER.lamp.x, SCRUBBER.lamp.y, mf + 0.023], size: [0.06, 0.06], color: lamp("scrubber_filter"), lamp: true });
  }
  const panel = get("power_panel");
  if (panel) {
    const pf = PANEL.body.z + PANEL.body.d / 2 + 0.021;
    const H = PANEL.header;
    needles.push({ place: panel, at: [H.meters[0], H.y - 0.02, pf + front * 0.72], scale: 0.72, value: (v) => v.solar_kw, range: range("solar"), seed: 6.1 });
    needles.push({ place: panel, at: [H.meters[1], H.y - 0.02, pf + front * 0.72], scale: 0.72, value: (v) => v.draw_kw, range: range("draw"), seed: 7.7 });
    lights.push({ place: panel, at: [H.lamp[0], H.lamp[1], pf + 0.023], size: [0.06, 0.06], color: lamp("power_check"), lamp: true });
  }
  const battery = get("battery_bank");
  if (battery) {
    const C = BATTERY.cabinet;
    const df = C.z + C.d / 2 + BATTERY.door.t + 0.001;
    const L = BATTERY.leds;
    const Y = BATTERY.display;
    BATTERY.cabinets.forEach((x) => {
      for (let k = 0; k < L.n; k++) lights.push({ place: battery, at: [x + L.x, L.y0 + k * L.pitch, df + 0.008], size: [L.size, L.size * 0.7], color: (v, t) => barColor(k, L.n, v, t) });
      for (let k = 0; k < BATTERY.chevrons; k++) lights.push({ place: battery, at: [x + Y.x - 0.09 + k * 0.09, Y.y, df + 0.0115], size: [0.05, 0.05], color: (v, t) => chevron(k, v, t) });
    });
  }
  function barColor(k: number, n: number, v: StationView, t: number): string {
    const lit = litSegments(v.battery, n);
    if (k < lit - 1) return T.lampGreen;
    if (k === lit - 1) return v.state === "charging" && !reduced && Math.sin(t * Math.PI * 2 * LIVE_MOTION.ledHz) < 0 ? T.ledOff : T.lampGreen;
    return T.ledOff;
  }
  function chevron(k: number, v: StationView, t: number): string {
    if (v.state === "full") return T.lampGreen;
    if (v.state === "discharging") return k === 1 ? T.screenGlow : T.ledOff;
    if (reduced) return T.solar;
    return Math.floor(t * LIVE_MOTION.flowHz) % BATTERY.chevrons === k ? T.solar : T.ledOff;
  }
  const needleGeo = new THREE.BoxGeometry(...DIAL.needle).translate(0, DIAL.needle[1] / 2 - 0.018, 0);
  const capGeo = new THREE.BoxGeometry(DIAL.cap, DIAL.cap, 0.006);
  const unit = new THREE.BoxGeometry(1, 1, 0.003);
  const needleMat = new THREE.MeshStandardMaterial({ color: T.needle, roughness: 0.4, emissive: T.needle, emissiveIntensity: 0.35 });
  const capMat = new THREE.MeshStandardMaterial({ color: T.tick, roughness: 0.4, metalness: 0.3 });
  const glowMat = new THREE.MeshBasicMaterial({ color: NEUTRAL.white });
  const waterMat = new THREE.MeshStandardMaterial({ color: T.water, roughness: 0.3, emissive: T.water, emissiveIntensity: 0.45 });
  const needleMesh = new THREE.InstancedMesh(needleGeo, needleMat, Math.max(1, needles.length));
  const capMesh = new THREE.InstancedMesh(capGeo, capMat, Math.max(1, needles.length));
  const lightMesh = new THREE.InstancedMesh(unit, glowMat, Math.max(1, lights.length));
  const fillMesh = new THREE.InstancedMesh(unit, waterMat, Math.max(1, fills.length));
  for (const [m, name] of [
    [needleMesh, "station.needles"],
    [capMesh, "station.caps"],
    [lightMesh, "station.lights"],
    [fillMesh, "station.fills"],
  ] as [THREE.InstancedMesh, string][]) {
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = false;
    m.frustumCulled = false;
    group.add(m);
  }
  needleMesh.count = needles.length;
  capMesh.count = needles.length;
  lightMesh.count = lights.length;
  fillMesh.count = fills.length;
  const m4 = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const z = new THREE.Vector3(0, 0, 1);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  const place = (p: Placement, at: [number, number, number], angle: number, sx: number, sy: number, sz: number) => {
    q.setFromAxisAngle(z, angle);
    local.compose(pos.set(at[0], at[1], at[2]), q, scl.set(sx, sy, sz));
    return m4.multiplyMatrices(matrixOf(p.x, p.z, p.yaw), local);
  };
  needles.forEach((n, k) => capMesh.setMatrixAt(k, place(n.place, [n.at[0], n.at[1], n.at[2] + 0.004 * n.scale], 0, n.scale, n.scale, n.scale)));
  capMesh.instanceMatrix.needsUpdate = true;
  lights.forEach((l, k) => lightMesh.setMatrixAt(k, place(l.place, l.at, 0, l.size[0], l.size[1], 1)));
  lightMesh.instanceMatrix.needsUpdate = true;
  let view: StationView | null = null;
  let chores: ChoreView[] = [];
  const shown = needles.map(() => 0);
  // Each maintenance lamp's colour on screen, the colour it eases toward and when it started to.
  const eased = lights.map(() => ({ from: new THREE.Color(), to: "", at: 0, now: new THREE.Color() }));
  const off = new THREE.Color(T.ledOff);
  let last = -1;
  let changed = true;
  let key = "";
  const bounds = new THREE.Box3();
  const r = roomBox(PLANT_ROOM);
  bounds.set(new THREE.Vector3(r[0], 0, r[1]), new THREE.Vector3(r[2], 2.6, r[3]));
  const stageOf = (chore: string) => stageNow(chores.find((c) => c.chore === chore), now());
  const layer: StationLayer = {
    group,
    set(v) {
      view = v;
      changed = true;
    },
    setChores(c) {
      chores = c;
      changed = true;
    },
    update(time) {
      if (!view) {
        group.visible = false;
        return;
      }
      group.visible = true;
      const dt = last < 0 ? 1e3 : Math.max(0, time - last);
      const moved = time !== last;
      last = time;
      let next = "";
      needles.forEach((n, k) => {
        const target = needleAngle(n.value(view!), n.range) + (reduced ? 0 : LIVE_MOTION.jitter * Math.sin(time * Math.PI * 2 * LIVE_MOTION.jitterHz + n.seed));
        shown[k] = dt > 10 ? target : shown[k] + (target - shown[k]) * Math.min(1, dt * LIVE_MOTION.ease);
        needleMesh.setMatrixAt(k, place(n.place, n.at, -shown[k], n.scale, n.scale, n.scale));
      });
      needleMesh.instanceMatrix.needsUpdate = true;
      lights.forEach((l, k) => {
        const c = l.color(view!, time, stageOf);
        if (!l.lamp) {
          next += c;
          lightMesh.setColorAt(k, color.set(c));
          return;
        }
        const e = eased[k];
        if (e.to !== c) {
          e.from.copy(e.to ? e.now : color.set(c));
          e.to = c;
          e.at = time;
        }
        const f = reduced || dt > 10 ? 1 : Math.min(1, Math.max(0, (time - e.at) / LAMP_EASE));
        e.now.copy(e.from).lerp(color.set(c), f * f * (3 - 2 * f));
        if (!reduced && c === T.lampRed) e.now.lerp(off, LAMP_BLINK.dim * (0.5 + 0.5 * Math.cos(time * Math.PI * 2 * LAMP_BLINK.hz)));
        next += e.now.getHexString();
        lightMesh.setColorAt(k, e.now);
      });
      if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
      fills.forEach((f, k) => {
        const h = Math.max(0.01, f.h * Math.min(1, Math.max(0, f.level(view!))));
        fillMesh.setMatrixAt(k, place(f.place, [f.at[0], f.at[1] + h / 2, f.at[2]], 0, f.w, h, 1));
      });
      fillMesh.instanceMatrix.needsUpdate = true;
      changed = changed || next !== key || (moved && !reduced);
      key = next;
    },
    moving(seen) {
      const was = changed;
      changed = false;
      return was && group.visible && seen(bounds);
    },
    stats: () => ({ needles: needles.length, lights: lights.length, fills: fills.length }),
  };
  return layer;
}
