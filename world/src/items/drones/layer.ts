import * as THREE from "three";
import type { DronesView } from "../../protocol/DronesView";
import type { DroneWork } from "../../protocol/DroneWork";
import type { StationView } from "../../protocol/StationView";
import { BRAND } from "../../scene/theme";
import { G, mat, put } from "../kit";
import { DRONES, chargeAt, docked, poseAt, type Pose } from "./flight";
import { COLOURS, NOZZLE, BODY, buildDock, buildDrone, type DockModel, type DroneModel } from "./model";
import type { DroneSound } from "./sound";

export { dronesParam } from "./still";

export const FX = {
  mist: { n: 48, size: 0.03, rate: 0.9, spread: 0.14, opacity: 0.6, cone: 0.1 },
  scan: { r: 0.22, opacity: 0.16, pulse: 1.4 },
  holo: { w: 0.56, bar: 0.09, h: 0.42, gap: 0.06, opacity: 0.6, spin: 0.5, cube: 0.2 },
  rotor: 70,
  charge: { lo: 0.5, hi: 1.8, hz: 0.6, full: 0.7 },
  blink: 2.2,
  bounds: 0.45,
  pool: 0.42,
  beam: 0.05,
};

export type DroneLayer = {
  group: THREE.Group;
  set(view: DronesView | null): void;
  setStation(view: StationView | null): void;
  update(serverMs: number, time: number): void;
  moving(seen: (b: THREE.Box3) => boolean): boolean;
  positions(): { x: number; y: number }[];
  due(serverMs: number): number;
  poses(): Pose[];
  listen(sound: DroneSound): void;
  stats(): { flying: number; mist: number; scans: number; holograms: number; waves: number };
};

type Fx = { mist: THREE.InstancedMesh; spray: THREE.Mesh; scan: THREE.Mesh; holo: THREE.Group; bars: THREE.Mesh[]; cube: THREE.LineSegments };

function hash(i: number, k: number): number {
  const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function buildFx(k: number): Fx {
  const mistMat = mat(BRAND.foreground, { rough: 0.3, glow: 0.4, opacity: FX.mist.opacity, depthWrite: false });
  const mist = new THREE.InstancedMesh(G.box(FX.mist.size, FX.mist.size, FX.mist.size), mistMat, FX.mist.n);
  mist.name = `fx.mist.${k}`;
  mist.frustumCulled = false;
  mist.visible = false;
  mist.castShadow = false;
  const spray = new THREE.Mesh(G.cone(FX.mist.cone, 1, 8), mat(BRAND.foreground, { rough: 0.4, glow: 0.6, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }));
  spray.name = `fx.spray.${k}`;
  spray.visible = false;
  spray.castShadow = false;
  const scanMat = mat(COLOURS.scan, { rough: 0.4, glow: 1, opacity: FX.scan.opacity, depthWrite: false, side: THREE.DoubleSide }).clone();
  const scan = new THREE.Mesh(G.cone(FX.scan.r, 1, 8), scanMat);
  scan.name = `fx.scan.${k}`;
  scan.visible = false;
  scan.castShadow = false;
  const holo = new THREE.Group();
  holo.name = `fx.holo.${k}`;
  holo.visible = false;
  const glass = mat(COLOURS.hologram, { rough: 0.3, glow: 0.9, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  put(holo, G.plane(FX.holo.w, FX.holo.h + 0.08), glass, [0, 0, -0.004], { name: "fx.holo.pane", shadow: false });
  const bars: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const m = mat(BRAND.success, { rough: 0.3, glow: 1.3, opacity: FX.holo.opacity, depthWrite: false }).clone();
    const bar = put(holo, G.box(FX.holo.bar, 1, 0.006), m, [(i - 1) * (FX.holo.bar + FX.holo.gap), 0, 0], { name: "fx.holo.bar", shadow: false });
    bars.push(bar);
  }
  const edges = new THREE.EdgesGeometry(G.box(FX.holo.cube, FX.holo.cube, FX.holo.cube));
  const cube = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: BRAND.cyan, transparent: true, opacity: 0.8 }));
  cube.name = "fx.holo.cube";
  cube.position.set(0, FX.holo.h / 2 + FX.holo.cube, 0);
  holo.add(cube);
  return { mist, spray, scan, holo, bars, cube };
}

function beam(mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
  const len = from.distanceTo(to);
  mesh.position.copy(from).lerp(to, 0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
}

const STATE_COLOUR: Record<DroneWork["kind"], string> = {
  mist: COLOURS.mist,
  scan: COLOURS.scan,
  hologram: COLOURS.hologram,
  wave: COLOURS.wave,
};

function readings(v: StationView | null): { value: number; ok: boolean }[] {
  if (!v) return [0.88, 0.96, 0.86].map((value) => ({ value, ok: true }));
  return [
    { value: v.water / 100, ok: v.water >= v.water_normal - 2 },
    { value: v.oxygen / 100, ok: v.oxygen >= v.oxygen_normal - 2 },
    { value: v.battery / 100, ok: v.battery >= v.battery_normal - 2 },
  ];
}

export function droneLayer(opts: { still?: DronesView | null; reduced?: boolean } = {}): DroneLayer {
  const group = new THREE.Group();
  group.name = "drones";
  const drones: DroneModel[] = [];
  const docks: DockModel[] = [];
  const fx: Fx[] = [];
  DRONES.docks.forEach((d, k) => {
    const dock = buildDock(k);
    dock.root.position.set(d[0], DRONES.ceiling, d[1]);
    group.add(dock.root);
    docks.push(dock);
    const drone = buildDrone(k);
    group.add(drone.root);
    drones.push(drone);
    const f = buildFx(k);
    group.add(f.mist, f.spray, f.scan, f.holo);
    fx.push(f);
  });
  let view: DronesView = opts.still ?? docked();
  let station: StationView | null = null;
  let poses: Pose[] = [];
  let sound: DroneSound | null = null;
  let lastServer = 0;
  const still = !!opts.still;
  const box = new THREE.Box3();
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  const counts = { flying: 0, mist: 0, scans: 0, holograms: 0, waves: 0 };

  const nozzle = (p: Pose) => new THREE.Vector3(p.x, p.y - BODY.h / 2 - NOZZLE.h, p.z);

  const place = (k: number, p: Pose, time: number, serverMs: number) => {
    const d = drones[k];
    d.root.position.set(p.x, p.y, p.z);
    d.root.rotation.set(0, p.heading, 0);
    d.tilt.rotation.set(p.pitch, 0, -p.roll, "XYZ");
    const spin = p.docked ? 0 : FX.rotor;
    d.rotors.forEach((r, i) => (r.rotation.y = still ? (i * Math.PI) / 5 : (time * spin * (i % 2 ? 1 : -1)) % (Math.PI * 2)));
    for (const b of d.blurs) b.visible = !p.docked;
    const charge = chargeAt(view.drones[k], serverMs);
    const colour = p.work ? STATE_COLOUR[p.work.kind] : p.docked && charge < 1 ? COLOURS.charge : COLOURS.idle;
    d.light.color.set(colour);
    d.light.emissive.set(colour);
    const blink = p.work?.kind === "wave" && !still ? 0.9 + 0.8 * Math.max(0, Math.sin(time * Math.PI * 2 * FX.blink)) : 1.4;
    d.light.emissiveIntensity = p.docked ? 0.6 + 0.8 * charge : blink;
    const dock = docks[k];
    const pulse = charge < 1 && !opts.reduced && !still ? FX.charge.lo + (FX.charge.hi - FX.charge.lo) * (0.5 + 0.5 * Math.sin(time * Math.PI * 2 * FX.charge.hz)) : charge < 1 ? FX.charge.hi : FX.charge.full;
    dock.glow.emissiveIntensity = p.docked ? pulse : 0.25;
    dock.pool.opacity = (p.docked ? 0.6 + 0.4 * Math.min(1, pulse / FX.charge.hi) : 0.35) * FX.pool;
    dock.beam.opacity = p.docked ? FX.beam : FX.beam * 0.5;
    const f = fx[k];
    const w = p.work;
    f.mist.visible = w?.kind === "mist";
    f.scan.visible = w?.kind === "scan";
    f.holo.visible = w?.kind === "hologram";
    if (w?.kind === "mist") {
      counts.mist++;
      const from = nozzle(p);
      const to = new THREE.Vector3(w.aim[0], w.aim[2], w.aim[1]);
      for (let i = 0; i < FX.mist.n; i++) {
        const phase = (((still ? 0.37 : time) * FX.mist.rate + i / FX.mist.n) % 1 + 1) % 1;
        const j = new THREE.Vector3((hash(i, 1) - 0.5) * 2, (hash(i, 2) - 0.5), (hash(i, 3) - 0.5) * 2).multiplyScalar(FX.mist.spread * (0.3 + phase));
        v.copy(from).lerp(to, phase * 0.92).add(j);
        const k2 = 0.6 + 1.2 * phase * (1 - phase) * 2;
        f.mist.setMatrixAt(i, mtx.compose(v, q, s.set(k2, k2, k2)));
      }
      f.mist.instanceMatrix.needsUpdate = true;
    }
    f.spray.visible = w?.kind === "mist";
    if (w?.kind === "mist") beam(f.spray, nozzle(p), new THREE.Vector3(w.aim[0], w.aim[2], w.aim[1]));
    if (w?.kind === "scan") {
      counts.scans++;
      beam(f.scan, nozzle(p), new THREE.Vector3(w.aim[0], w.aim[2], w.aim[1]));
      const m = f.scan.material as THREE.MeshStandardMaterial;
      m.opacity = still ? FX.scan.opacity : FX.scan.opacity * (0.7 + 0.3 * Math.sin(time * Math.PI * 2 * FX.scan.pulse));
    }
    if (w?.kind === "hologram") {
      counts.holograms++;
      f.holo.position.set(w.aim[0], w.aim[2], w.aim[1]);
      f.holo.rotation.set(0, p.heading + Math.PI, 0);
      readings(station).forEach((r, i) => {
        const bar = f.bars[i];
        const h = Math.max(0.02, FX.holo.h * r.value);
        bar.scale.set(1, h, 1);
        bar.position.y = -FX.holo.h / 2 + h / 2;
        const m = bar.material as THREE.MeshStandardMaterial;
        const c = r.ok ? BRAND.success : BRAND.warning;
        m.color.set(c);
        m.emissive.set(c);
      });
      f.cube.rotation.set(0.5, still ? 0.6 : time * FX.holo.spin, 0.3);
    }
    if (w?.kind === "wave") counts.waves++;
  };

  return {
    group,
    set(next) {
      view = opts.still ?? next ?? docked();
    },
    setStation(next) {
      station = next;
    },
    update(serverMs, time) {
      lastServer = serverMs;
      counts.flying = counts.mist = counts.scans = counts.holograms = counts.waves = 0;
      poses = view.drones.map((d) => poseAt(d, serverMs, still));
      poses.forEach((p, k) => {
        if (!p.docked) counts.flying++;
        place(k, p, time, serverMs);
      });
      sound?.update(poses, serverMs);
    },
    moving(seen) {
      return poses.some((p, k) => {
        const charging = p.docked && chargeAt(view.drones[k], lastServer) < 1 && !opts.reduced;
        if (p.docked && !charging) return false;
        box.setFromCenterAndSize(new THREE.Vector3(p.x, p.y, p.z), new THREE.Vector3(FX.bounds * 2, FX.bounds * 2, FX.bounds * 2));
        if (p.work) box.expandByPoint(new THREE.Vector3(p.work.aim[0], p.work.aim[2], p.work.aim[1]));
        return seen(box);
      });
    },
    positions() {
      return poses.filter((p) => !p.docked).map((p) => ({ x: p.x, y: p.z }));
    },
    poses() {
      return poses;
    },
    due(serverMs) {
      let soonest = Infinity;
      for (const d of view.drones) {
        const start = d.flight?.times[0];
        if (start !== undefined && start > serverMs) soonest = Math.min(soonest, start - serverMs);
      }
      return soonest;
    },
    listen(next) {
      sound = next;
    },
    stats() {
      return { ...counts };
    },
  };
}
