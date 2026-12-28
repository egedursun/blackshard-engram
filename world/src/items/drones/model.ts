import * as THREE from "three";
import { BRAND, ITEM, POOLS, TONES } from "../../scene/theme";
import { poolTexture } from "../../scene/pools";
import * as Facet from "../facet";
import { G, M, block, mat, put } from "../kit";
import { DRONES } from "./flight";

const T = TONES.robots;

export const BODY = { w: 0.2, h: 0.07, d: 0.2, top: 0.012 };
export const DUCT = { at: 0.13, r: 0.062, t: 0.012, h: 0.03 };
export const ROTOR = { len: 0.104, w: 0.016, t: 0.004 };
export const NOZZLE = { w: 0.05, h: 0.026, d: 0.05 };
export const STATUS = { r: 0.03, y: BODY.h / 2 + BODY.top + 0.003 };

export const DOCK = { plate: DRONES.dock_plate, t: 0.03, rail: 0.026, foot: 0.07, bar: 0.016, ringT: 0.02, pool: 0.75, poolOpacity: 0.5, lift: 0.004, beam: 0.6, beamOpacity: 0.05 };

export const COLOURS = {
  shell: ITEM.shell,
  deck: T.deck,
  stripe: BRAND.violet,
  rotor: ITEM.dark,
  lens: BRAND.cyan,
  charge: BRAND.success,
  idle: BRAND.cyan,
  mist: BRAND.cyan,
  scan: BRAND.violet,
  hologram: BRAND.lavender,
  wave: BRAND.pink,
  rail: T.rail,
  plate: T.plate,
};

export type DroneModel = { root: THREE.Group; tilt: THREE.Group; rotors: THREE.Object3D[]; blurs: THREE.Mesh[]; light: THREE.MeshStandardMaterial; lens: THREE.MeshStandardMaterial };

export type DockModel = { root: THREE.Group; glow: THREE.MeshStandardMaterial; pool: THREE.MeshBasicMaterial; beam: THREE.MeshBasicMaterial };

function own(color: string, glow: number): THREE.MeshStandardMaterial {
  const m = mat(color, { rough: 0.4, glow }).clone();
  m.name = `drone.${color}`;
  return m;
}

export function buildDrone(k: number): DroneModel {
  const root = new THREE.Group();
  root.name = `drone.${k}`;
  const tilt = new THREE.Group();
  tilt.name = "drone.tilt";
  root.add(tilt);
  const shell = M.shell();
  const deck = mat(COLOURS.deck, { rough: 0.45 });
  const rotor = mat(COLOURS.rotor, { rough: 0.5 });
  const stripe = mat(COLOURS.stripe, { rough: 0.4, glow: 0.35 });
  block(tilt, BODY.w, BODY.h, BODY.d, shell, [0, -BODY.h / 2, 0], { name: "drone.body" });
  block(tilt, BODY.w * 0.72, BODY.top, BODY.d * 0.72, deck, [0, BODY.h / 2, 0], { name: "drone.deck", sharp: true });
  put(tilt, G.box(BODY.w * 0.5, 0.008, 0.012), stripe, [0, BODY.h / 2 - 0.016, BODY.d / 2 + 0.004], { name: "drone.stripe" });
  const light = own(COLOURS.idle, 1.4);
  put(tilt, G.facetDisc(STATUS.r), light, [0, STATUS.y, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.status", shadow: false });
  const lens = own(COLOURS.lens, 1.1);
  block(tilt, NOZZLE.w, NOZZLE.h, NOZZLE.d, deck, [0, -BODY.h / 2 - NOZZLE.h, 0], { name: "drone.nozzle", sharp: true });
  put(tilt, G.facetDisc(0.014), lens, [0, -BODY.h / 2 - NOZZLE.h - 0.002, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.lens", shadow: false });
  const rotors: THREE.Object3D[] = [];
  const blurs: THREE.Mesh[] = [];
  const blur = mat(COLOURS.rotor, { rough: 0.6, opacity: 0.18, depthWrite: false });
  const reach = Math.hypot(DUCT.at, DUCT.at) - DUCT.r * 0.8;
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ] as const) {
    const x = sx * DUCT.at;
    const z = sz * DUCT.at;
    const arm = put(tilt, G.box(0.022, 0.016, reach), shell, [0, 0.004, 0], { name: "drone.arm" });
    arm.rotation.y = Math.atan2(x, z);
    arm.position.set((Math.sin(arm.rotation.y) * reach) / 2, 0.004, (Math.cos(arm.rotation.y) * reach) / 2);
    put(tilt, G.facetRing(DUCT.r, DUCT.t, DUCT.h), deck, [x, 0.004, z], { rot: [-Math.PI / 2, 0, 0], name: "drone.duct" });
    put(tilt, G.facetRing(DUCT.r + 0.0105, 0.006, 0.006), stripe, [x, 0.004 + DUCT.h / 2 - 0.005, z], { rot: [-Math.PI / 2, 0, 0], name: "drone.trim", shadow: false });
    put(tilt, G.facet(0.012, 0.012, 0.022, 8), deck, [x, 0.004, z], { name: "drone.hub" });
    const spin = new THREE.Group();
    spin.name = "drone.rotor";
    spin.position.set(x, 0.016, z);
    put(spin, G.box(ROTOR.len, ROTOR.t, ROTOR.w), rotor, [0, 0, 0], { name: "drone.blade", shadow: false });
    put(spin, G.box(ROTOR.w, ROTOR.t, ROTOR.len), rotor, [0, 0.0005, 0], { name: "drone.blade", shadow: false });
    tilt.add(spin);
    rotors.push(spin);
    const disc = put(tilt, G.facetDisc(DUCT.r - DUCT.t - 0.004), blur, [x, 0.0195, z], { rot: [-Math.PI / 2, 0, 0], name: "fx.blur", shadow: false });
    disc.visible = false;
    blurs.push(disc);
  }
  return { root, tilt, rotors, blurs, light, lens };
}

export function buildDock(k: number): DockModel {
  const root = new THREE.Group();
  root.name = `drone.dock.${k}`;
  const rail = mat(COLOURS.rail, { rough: 0.35, metal: 0.3 });
  const plate = mat(COLOURS.plate, { rough: 0.4 });
  const glow = own(COLOURS.charge, 1.2);
  const drop = DRONES.dock_drop;
  const P = DOCK.plate;
  const at = P / 2 - DOCK.rail / 2;
  const span = 2 * at;
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ] as const) {
    block(root, DOCK.rail, drop - DOCK.t, DOCK.rail, rail, [sx * at, -drop, sz * at], { name: "dock.rail", sharp: true });
    block(root, DOCK.foot, DOCK.t, DOCK.foot, plate, [sx * at, -DOCK.t, sz * at], { name: "dock.mount" });
  }
  for (const [y, h, material, name] of [
    [-DOCK.t - 0.016, DOCK.ringT, rail, "dock.frame"],
    [-drop + 0.004, DOCK.ringT, rail, "dock.frame"],
    [-drop + 0.1, 0.01, glow, "glow.charge"],
  ] as const) {
    const shadow = material !== glow;
    put(root, G.box(span, h, DOCK.bar), material, [0, y + h / 2, at], { name, shadow });
    put(root, G.box(span, h, DOCK.bar), material, [0, y + h / 2, -at], { name, shadow });
    put(root, G.box(DOCK.bar, h, span - DOCK.bar * 2), material, [at, y + h / 2, 0], { name, shadow });
    put(root, G.box(DOCK.bar, h, span - DOCK.bar * 2), material, [-at, y + h / 2, 0], { name, shadow });
  }
  const pool = new THREE.Mesh(G.plane(DOCK.pool * 2, DOCK.pool * 2), new THREE.MeshBasicMaterial({ color: COLOURS.charge, map: poolTexture(), transparent: true, opacity: DOCK.poolOpacity, depthWrite: false }));
  pool.name = "glow.pool";
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = -DRONES.ceiling + POOLS.y + DOCK.lift;
  pool.castShadow = false;
  pool.receiveShadow = false;
  root.add(pool);
  const fall = DRONES.ceiling - drop;
  const beam = new THREE.Mesh(Facet.cone(DOCK.beam, fall, 8, 1, true), new THREE.MeshBasicMaterial({ color: COLOURS.charge, transparent: true, opacity: DOCK.beamOpacity, depthWrite: false, side: THREE.DoubleSide }));
  beam.name = "fx.downlight";
  beam.position.y = -drop - fall / 2;
  beam.castShadow = false;
  beam.receiveShadow = false;
  root.add(beam);
  return { root, glow, pool: pool.material as THREE.MeshBasicMaterial, beam: beam.material as THREE.MeshBasicMaterial };
}
