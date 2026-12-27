import * as THREE from "three";
import { G, M, mat, put } from "../../../items/kit";
import type { Look } from "../../../character/outfit";
import type { SkillHost } from "../skill3d/host";
import { gradient } from "../../../scene/aim-canvas";
import { TINTABLE } from "../../../scene/theme";
import { disc, flatten, instanced, lights, type Pool } from "./common";
import { facets } from "../../../items/facet";
import { paneArrow } from "./props/arrow";
import { createBow, nockAt, type BowRig } from "./props/bow";
import { bowHand } from "./props/hand";
import { humAt, kickAt, makeArcher, type Archer } from "./props/poses";
import { BOW } from "./props/sizes";
import { AIM_TONES as T, BOW_SCENE as B, DRIFT_TONES, PANE_ARROW as A } from "./rules";
import { headingAt, pointAt, type Plan } from "./flight";

export type Tone = "mine" | "theirs";
export type Season = keyof typeof DRIFT_TONES;

export type Flight = { plan: Plan; alt: Plan | null; mix: number; t: number; tone: Tone; from: "owner" | "engram" };

export type BowFrame = {
  view: "rest" | "aim" | "chase" | "close" | "engram";
  draw: number;
  aim: [number, number];
  nocked: boolean;
  loose?: number;
  stuck: { x: number; y: number; tone: Tone }[];
  quiver?: { index: number; t: number } | null;
  flying: Flight | null;
  trail?: { flight: Flight; fade: number } | null;
  focus?: [number, number];
  archer: { raise: number; draw: number; nocked: boolean; after?: number } | null;
  wind: { speed: number; from: number };
  time: number;
  still: boolean;
  fov?: number;
  orbit?: number;
};

export type Probe = { nock: THREE.Vector3; tip: THREE.Vector3; radius: number; vane: number; shown: boolean };

export type ArcheryScene = {
  draw(f: BowFrame): void;
  dispose(): void;
  faceAt(x: number, y: number): THREE.Vector3;
  faceInto(out: THREE.Vector3, x: number, y: number): THREE.Vector3;
  launch(who: "owner" | "engram", out: THREE.Vector3): THREE.Vector3;
  probe(): Probe;
};

const FACE = [
  { r: 1.0, c: "faceWhite" },
  { r: 0.8, c: "faceBlack" },
  { r: 0.6, c: "faceBlue" },
  { r: 0.4, c: "faceRed" },
  { r: 0.2, c: "faceGold" },
] as const;

export function range(): { still: THREE.Group; shade: THREE.Group } {
  const g = new THREE.Group();
  const caster = new THREE.Group();
  const far = -B.distance;
  put(g, G.box(90, 0.1, 170), mat(T.grass, { rough: 0.95 }), [0, -0.05, -50]);
  B.lanes.forEach((x, i) => {
    if (i % 2) put(g, G.box(2.5, 0.004, B.distance + 8), mat(T.grassLight, { rough: 0.95 }), [x, 0.002, far / 2 + 2], { shadow: false });
  });
  const paint = M.white();
  put(g, G.box(20, 0.006, 0.08), paint, [0, 0.004, 0]);
  put(g, G.box(20, 0.006, 0.05), paint, [0, 0.004, 4.5]);
  for (const x of [...B.lanes.map((v) => v - 1.25), B.lanes[B.lanes.length - 1] + 1.25]) put(g, G.box(0.04, 0.006, B.distance), paint, [x, 0.004, far / 2], { shadow: false });
  for (const d of [10, 20, 30, 40])
    for (const x of [B.lanes[0] - 1.25, B.lanes[B.lanes.length - 1] + 1.25]) {
      put(g, G.bev(0.08, 0.5, 0.08), paint, [x, 0.25, -d]);
      put(g, G.bev(0.36, 0.22, 0.03), paint, [x, 0.55, -d]);
    }
  const boss = mat(T.boss, { rough: 0.95 });
  const bossDeep = mat(T.bossDeep, { rough: 0.95 });
  const wood = mat(T.stand, { rough: 0.8 });
  for (const x of B.lanes) {
    const tgt = new THREE.Group();
    tgt.position.set(x, B.centre, far);
    tgt.rotation.x = -B.tilt;
    put(tgt, G.bev(1.32, 1.32, 0.32, 0.03), boss, [0, 0, -0.16]);
    for (let k = -2; k <= 2; k++) put(tgt, G.box(1.33, 0.012, B.band), bossDeep, [0, k * 0.26, B.band / 2], { shadow: false });
    caster.add(tgt);
    for (const s of [-1, 1]) put(caster, G.bev(0.07, 1.25, 0.07), wood, [x + s * 0.55, 0.6, far - 0.16], { rot: [-B.tilt, 0, 0] });
    put(caster, G.bev(0.07, 1.7, 0.07), wood, [x, 0.8, far - 0.75], { rot: [0.45, 0, 0] });
    put(g, G.bev(0.04, 1.12, 0.04), mat(T.pole, { rough: 0.4, metal: 0.4 }), [x + 0.58, B.centre + 1.08, far - 0.25]);
    put(g, G.bev(0.38, 0.16, 0.03), paint, [x, 0.35, far + 0.15]);
  }
  put(g, G.bev(0.05, 3.4, 0.05), mat(T.pole, { rough: 0.4, metal: 0.4 }), [2.6, 1.7, 1.0]);
  for (const [x, z] of streamerSpots()) put(g, G.bev(0.035, 2.32, 0.035), mat(T.pole, { rough: 0.4, metal: 0.4 }), [x, 1.16, z]);
  const trunk = mat(T.trunk, { rough: 0.85 });
  const leaf = M.leaf();
  const deep = M.leafDeep();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {
    const x = -38 + i * 1.7 + rnd() * 1.2;
    const z = far - 12 - rnd() * 9;
    const h = 5 + rnd() * 4;
    put(g, G.bev(0.4, h * 0.45, 0.4), trunk, [x, h * 0.22, z]);
    put(g, G.bev(h * 0.55, h * 0.42, h * 0.55, 0.12), i % 3 ? leaf : deep, [x, h * 0.55, z], { rot: [0, rnd() * 1.5, 0] });
    put(g, G.bev(h * 0.38, h * 0.3, h * 0.38, 0.1), i % 2 ? deep : leaf, [x + 0.2, h * 0.86, z], { rot: [0, rnd() * 1.5, 0] });
  }
  const hill = mat(T.hillFar, { rough: 1 });
  for (let i = 0; i < 8; i++) {
    const x = -70 + i * 20 + rnd() * 6;
    put(g, G.bev(34, 10 + rnd() * 10, 18, 0.5), hill, [x, 2, -112 - rnd() * 10], { rot: [0, 0.785, 0] });
  }
  const tent = mat(T.shelter, { rough: 0.7 });
  const roof = mat(T.shelterRoof, { rough: 0.6 });
  for (const x of [-9, -3, 3, 9]) for (const z of [5.2, 9.5]) put(g, G.bev(0.08, 2.6, 0.08), M.steel(), [x, 1.3, z]);
  put(g, G.bev(19, 0.12, 4.8, 0.03), roof, [0, 2.66, 7.35], { rot: [-0.06, 0, 0] });
  put(g, G.bev(18.96, 0.5, 0.06), tent, [0, 2.4, 5.0]);
  return { still: flatten(g, "range"), shade: flatten(caster, "range.bosses", { shadow: true }) };
}

function zone(r: number): (typeof FACE)[number]["c"] {
  let c: (typeof FACE)[number]["c"] = FACE[0].c;
  for (const ring of FACE) if (r <= ring.r + 1e-9) c = ring.c;
  return c;
}

function rim(r: number, depth: number): THREE.BufferGeometry {
  const n = facets(72);
  const pos: number[] = [];
  const nor: number[] = [];
  const at = (t: number, z: number) => [r * Math.sin(t), r * Math.cos(t), z];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    const b = (Math.PI * 2 * (i + 1)) / n;
    const m = (a + b) / 2;
    const out = [Math.sin(m), Math.cos(m), 0];
    for (const v of [at(a, 0), at(b, 0), at(b, depth), at(a, 0), at(b, depth), at(a, depth)]) {
      pos.push(...v);
      nor.push(...out);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

export function faces(): THREE.Group {
  const g = new THREE.Group();
  const half = B.face / 2;
  const lw = B.faceLine;
  const paint = (c: (typeof FACE)[number]["c"]) => mat(T[c], { rough: 0.85 });
  const tone = { faceWhite: paint("faceWhite"), faceBlack: paint("faceBlack"), faceBlue: paint("faceBlue"), faceRed: paint("faceRed"), faceGold: paint("faceGold") };
  const line = mat(T.faceBlack, { rough: 0.8 });
  const lineLight = mat(T.faceWhite, { rough: 0.8 });
  const bounds = [0.05, ...Array.from({ length: 9 }, (_, k) => (k + 1) / 10)];
  for (const x of B.lanes) {
    const f = new THREE.Group();
    f.position.set(x, B.centre, -B.distance);
    f.rotation.x = -B.tilt;
    let r = 0;
    for (const b of bounds) {
      const edge = b * half;
      put(f, disc(r, edge - lw / 2, 72), tone[zone((r / half + b) / 2)], [0, 0, B.faceLift], { shadow: false });
      const inBlack = zone(b - 0.01) === "faceBlack" && zone(b + 0.01) === "faceBlack";
      put(f, disc(edge - lw / 2, edge + lw / 2, 72), inBlack ? lineLight : line, [0, 0, B.faceLift], { shadow: false });
      r = edge + lw / 2;
    }
    put(f, disc(r, half - lw, 72), tone[zone(0.95)], [0, 0, B.faceLift], { shadow: false });
    put(f, disc(half - lw, half, 72), line, [0, 0, B.faceLift], { shadow: false });
    put(f, rim(half, B.faceLift), tone.faceWhite, [0, 0, 0], { shadow: false });
    g.add(f);
  }
  return flatten(g, "faces");
}

type Flag = { at: [number, number, number]; len: number; high: number; droop: number };

function cloth(track: SkillHost["track"], name: string, tone: string, list: Flag[]): { mesh: THREE.Mesh; step(speed: number, from: number, t: number): void } {
  const cols = 8;
  const rows = 3;
  const pos = new Float32Array(list.length * cols * rows * 6 * 3);
  const geo = track(new THREE.BufferGeometry());
  geo.name = `bev:${name}`;
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mesh = new THREE.Mesh(geo, mat(tone, { rough: 0.7, side: THREE.DoubleSide }));
  mesh.name = name;
  mesh.frustumCulled = false;
  const step = (speed: number, from: number, t: number) => {
    let o = 0;
    const lift = Math.min(1, speed / 6);
    const dir = ((from + 180) * Math.PI) / 180;
    const sx = -Math.sin(dir);
    const sz = -Math.cos(dir);
    for (const f of list) {
      const [px, py, pz] = f.at;
      const at = (u: number, v: number): [number, number, number] => {
        const d = u * f.len;
        const wave = Math.sin(t * (4 + speed * 1.3) - u * 6 + px * 0.7) * f.high * 0.35 * (0.25 + lift) * u;
        const reach = d * (0.25 + 0.75 * lift);
        const sag = d * (1 - lift) * f.droop;
        return [px + sx * reach + Math.cos(dir) * wave, py - v * f.high - sag, pz + sz * reach - Math.sin(dir) * wave];
      };
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const a = at(i / cols, j / rows);
          const b = at((i + 1) / cols, j / rows);
          const c = at((i + 1) / cols, (j + 1) / rows);
          const d = at(i / cols, (j + 1) / rows);
          for (const q of [a, b, c, a, c, d]) {
            pos[o++] = q[0];
            pos[o++] = q[1];
            pos[o++] = q[2];
          }
        }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return { mesh, step };
}

export function streamerSpots(): [number, number][] {
  const out: [number, number][] = [];
  for (const d of B.streamers) for (const x of [B.lanes[0] - 1.25, B.lanes[B.lanes.length - 1] + 1.25]) out.push([x, -d]);
  return out;
}

function flags(track: SkillHost["track"]): { meshes: THREE.Mesh[]; step(speed: number, from: number, t: number): void } {
  const far = -B.distance;
  const lane = cloth(track, "range.flags", T.flag, [...B.lanes.map((x): Flag => ({ at: [x + 0.58, B.centre + 1.62, far - 0.25], len: 0.62, high: 0.4, droop: 0.9 })), { at: [2.6, 3.35, 1.0], len: 0.8, high: 0.5, droop: 0.9 }]);
  const tails = cloth(track, "range.streamers", T.streamer, streamerSpots().map(([x, z]): Flag => ({ at: [x, 2.3, z], len: 0.95, high: 0.13, droop: 1.6 })));
  return {
    meshes: [lane.mesh, tails.mesh],
    step(speed, from, t) {
      lane.step(speed, from, t);
      tails.step(speed, from, t);
    },
  };
}

function drift(season: Season): { mesh: THREE.InstancedMesh; step(speed: number, from: number, t: number): void } {
  const n = B.drift.count;
  const leaf = season === "autumn";
  const size: [number, number, number] = leaf ? [0.035, 0.022, 0.002] : [0.012, 0.012, 0.004];
  const mesh = new THREE.InstancedMesh(G.box(...size), mat(TINTABLE, { rough: 0.8, side: THREE.DoubleSide }), n);
  mesh.name = "fx.drift";
  mesh.frustumCulled = false;
  const tones = DRIFT_TONES[season].map((c) => new THREE.Color(c));
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const base = Array.from({ length: n }, () => [(rnd() - 0.5) * B.drift.spread, B.drift.height[0] + rnd() * (B.drift.height[1] - B.drift.height[0]), -rnd() * B.drift.depth + 1, rnd() * 6.28]);
  base.forEach((_, i) => mesh.setColorAt(i, tones[i % tones.length]));
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const step = (speed: number, from: number, t: number) => {
    const dir = ((from + 180) * Math.PI) / 180;
    const dx = -Math.sin(dir) * speed;
    const dz = -Math.cos(dir) * speed;
    const half = B.drift.spread / 2;
    base.forEach(([x, y, z, ph], i) => {
      const k = 0.55 + ((i * 37) % 10) / 25;
      const wx = ((((x + dx * t * k + half) % (half * 2)) + half * 2) % (half * 2)) - half;
      const span = B.drift.depth;
      const wz = ((((z + dz * t * k * 0.3 - 1) % span) - span) % span) + 1;
      const bob = Math.sin(t * 1.3 + ph) * (leaf ? 0.12 : 0.06);
      p.set(wx, Math.max(0.05, y + bob - (leaf ? (t * 0.15 + ph) % 0.6 : 0)), wz);
      e.set(t * (leaf ? 2.2 : 0.6) + ph, t * 1.4 + ph, 0);
      q.setFromEuler(e);
      m4.compose(p, q, one);
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, step };
}

function ribbon(track: SkillHost["track"], points: number): { mesh: THREE.Mesh; pos: Float32Array; col: Float32Array; geo: THREE.BufferGeometry } {
  const pos = new Float32Array(points * 2 * 3);
  const col = new Float32Array(points * 2 * 4);
  const index: number[] = [];
  for (let i = 0; i + 1 < points; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = track(new THREE.BufferGeometry());
  geo.name = "fx:trail";
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 4));
  geo.setIndex(index);
  const material = track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  material.name = "[fx.trail]";
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = "fx.trail";
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  return { mesh, pos, col, geo };
}

export function createArcheryScene(host: SkillHost, look: Look, tones: { mine: string; theirs: string }, season: Season): ArcheryScene {
  const scene = host.scene;
  const camera = host.camera;
  const sky = host.track(gradient(T.skyTop, T.skyLow, T.skyMid));
  scene.background = sky;
  scene.fog = new THREE.Fog(T.skyLow, 45, 170);
  lights(scene, [-14, 22, 10], 1, true);
  const r = range();
  scene.add(r.still, r.shade, faces());
  const fl = flags(host.track);
  scene.add(...fl.meshes);
  const dr = drift(season);
  scene.add(dr.mesh);
  const mine = new THREE.Color(tones.mine);
  const theirs = new THREE.Color(tones.theirs);
  const pool: Pool = instanced(paneArrow(TINTABLE, "arrow.proto"), (m) => (m as THREE.MeshStandardMaterial).color?.getHex() === 0xffffff, B.arrows, "arrow");
  for (const m of pool.mesh) scene.add(m);
  const trail = ribbon(host.track, B.trail.points);
  scene.add(trail.mesh);
  const vm = new THREE.Scene();
  vm.name = "archery.view";
  vm.environment = scene.environment;
  vm.environmentIntensity = scene.environmentIntensity;
  lights(vm, [-14, 22, 10], 1, false);
  const vmCam = new THREE.PerspectiveCamera(B.view.fov, camera.aspect, B.view.near, B.view.far);
  const flat = (g: THREE.Object3D, name: string) => flatten(g, name);
  const viewBow: BowRig = createBow({ soft: true, arm: false, flat });
  const viewHand = flatten(bowHand(tones.mine), "bow.hand");
  viewBow.group.add(viewHand);
  const vmArrow = flatten(paneArrow(tones.mine, "bow.arrow"), "bow.arrow");
  viewBow.group.add(vmArrow);
  const holder = new THREE.Group();
  holder.name = "bow.view";
  holder.add(viewBow.group);
  vm.add(holder);
  scene.onAfterRender = (renderer) => {
    if (!holder.visible) return;
    const gl = renderer as THREE.WebGLRenderer;
    if (vmCam.aspect !== camera.aspect) {
      vmCam.aspect = camera.aspect;
      vmCam.updateProjectionMatrix();
    }
    const auto = gl.autoClear;
    gl.autoClear = false;
    gl.clearDepth();
    gl.render(vm, vmCam);
    gl.autoClear = auto;
  };
  scene.add(camera);
  const archer: Archer = makeArcher({ look, tone: null, flat });
  archer.rig.root.position.set(...B.archer.at);
  archer.rig.root.updateMatrixWorld(true);
  archer.set(1, 1);
  const engramLaunch = archer.arrowWorld().from.clone();
  archer.rig.root.visible = false;
  archer.rig.root.traverse((o) => (o.castShadow = false));
  scene.add(archer.rig.root);
  const tilt = new THREE.Euler(-B.tilt, 0, 0);
  const centre = new THREE.Vector3(0, B.centre, -B.distance);
  const faceInto = (out: THREE.Vector3, x: number, y: number) => out.set(x / 100, y / 100, B.faceLift).applyEuler(tilt).add(centre);
  const faceAt = (x: number, y: number) => faceInto(new THREE.Vector3(), x, y);
  const eye = new THREE.Vector3(...B.eye);
  const eyeDown = new THREE.Vector3(0, -0.09, 0);
  const ownerLaunch = eye.clone().add(eyeDown);
  viewBow.set(1);
  const anchorNock = viewBow.nock();
  const eyeB = anchorNock.clone().add(new THREE.Vector3(...BOW.eye));
  const toPin = viewBow.pin.clone().sub(eyeB).normalize();
  const cant = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), B.view.cant);
  const anchorQ = cant.clone().multiply(new THREE.Quaternion().setFromUnitVectors(toPin, new THREE.Vector3(0, 0, -1)));
  const anchorP = eyeB.clone().applyQuaternion(anchorQ).negate().add(new THREE.Vector3(...B.view.shift));
  const restQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(...B.rest.rot));
  const restP = new THREE.Vector3(...B.rest.pos);
  const grip = new THREE.Vector3(0, (BOW.grip.y[0] + BOW.grip.y[1]) / 2, -0.02);
  viewBow.set(0);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const into = new THREE.Vector3(0, 0, -1);
  const up = new THREE.Vector3(0, 1, 0);
  const tone = (t: Tone) => (t === "mine" ? mine : theirs);
  const dirN = new THREE.Vector3();
  const place = (i: number, nockAt: THREE.Vector3, dir: THREE.Vector3, t: Tone) => {
    q.setFromUnitVectors(into, dirN.copy(dir).normalize());
    m4.compose(nockAt, q, one);
    pool.set(i, m4, tone(t));
  };
  const lens = { fov: 0 };
  const look3 = (from: THREE.Vector3, at: THREE.Vector3, fov: number) => {
    camera.position.copy(from);
    if (lens.fov !== fov) {
      lens.fov = fov;
      camera.fov = fov;
      camera.near = 0.02;
      camera.far = B.far;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(at);
  };
  const overEye = new THREE.Vector3(...B.over.eye);
  const overLook = new THREE.Vector3(...B.over.look);
  const lookAt = new THREE.Vector3();
  const camAt = new THREE.Vector3();
  const hit = new THREE.Vector3();
  const stuckDir = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const alt = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const back = new THREE.Vector3();
  const side = new THREE.Vector3();
  const chaseEye = new THREE.Vector3();
  const chaseLook = new THREE.Vector3();
  const closeEye = new THREE.Vector3();
  const kickQ = new THREE.Quaternion();
  const kickAxis = new THREE.Vector3(1, 0, 0);
  const rollQ = new THREE.Quaternion();
  const rollAxis = new THREE.Vector3(0, 0, 1);
  const pivot = new THREE.Vector3();
  const tipV = new THREE.Vector3();
  const trailP = Array.from({ length: B.trail.points }, () => new THREE.Vector3());
  const tangent = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const probe: Probe = { nock: new THREE.Vector3(), tip: new THREE.Vector3(), radius: A.shaft.r, vane: A.vane.high, shown: false };
  const flightAt = (out: THREE.Vector3, f: Flight, t: number) => {
    pointAt(out, f.plan, t);
    if (f.alt && f.mix < 1) out.lerp(pointAt(alt, f.alt, t), 1 - f.mix);
    return out;
  };
  const headAt = (out: THREE.Vector3, f: Flight, t: number) => {
    headingAt(out, f.plan, t);
    if (f.alt && f.mix < 1) out.lerp(headingAt(alt, f.alt, t), 1 - f.mix).normalize();
    return out;
  };
  const bowView = (draw: number, loose: number, nocked: boolean) => {
    const k = THREE.MathUtils.smoothstep(draw, 0, 1);
    const loosed = loose >= 0;
    if (loosed) {
      const kick = kickAt(loose);
      const braced = nockAt(0);
      braced.z += humAt(loose);
      viewBow.set(0, braced);
      holder.quaternion.copy(anchorQ).multiply(kickQ.setFromAxisAngle(kickAxis, -B.loose.kick * kick)).multiply(rollQ.setFromAxisAngle(rollAxis, -B.loose.roll * kick));
      pivot.copy(grip).applyQuaternion(anchorQ).add(anchorP);
      holder.position.copy(grip).applyQuaternion(holder.quaternion).negate().add(pivot);
      holder.position.z -= B.loose.push * kick;
      holder.position.y -= B.loose.drop * kick;
    } else {
      viewBow.set(draw);
      holder.quaternion.copy(restQ).slerp(anchorQ, k);
      holder.position.copy(restP).lerp(anchorP, k);
    }
    const n = viewBow.nock();
    const from = n.clone().setX(viewBow.rest.x * 0.4);
    const d = viewBow.rest.clone().sub(from).normalize();
    vmArrow.visible = loosed ? loose < 0.02 : nocked;
    vmArrow.position.copy(from).addScaledVector(d, loosed ? loose * 56 : 0);
    vmArrow.quaternion.setFromUnitVectors(into, d);
  };
  const drawTrail = (f: Flight, fade: number) => {
    const N = B.trail.points;
    const tt = Math.max(0.001, f.t);
    const c = tone(f.tone);
    const lead = A.length - A.bury;
    for (let i = 0; i < N; i++) flightAt(trailP[i], f, (tt * i) / (N - 1));
    camera.updateMatrixWorld();
    for (let i = 0; i < N; i++) {
      const p = trailP[i];
      if (i + 1 < N) tangent.copy(trailP[i + 1]).sub(p);
      else tangent.copy(p).sub(trailP[i - 1]);
      tangent.normalize();
      const shown = p.clone().addScaledVector(tangent, -lead);
      toCam.copy(camera.position).sub(shown);
      const dist = toCam.length();
      side.crossVectors(tangent, toCam).normalize();
      const k = i / (N - 1);
      const w = Math.max(B.trail.width * (0.3 + 0.7 * k), dist * B.trail.px) / 2;
      const a = (0.1 + 0.75 * Math.pow(k, 1.6)) * (1 - fade) * (holder.visible ? THREE.MathUtils.smoothstep(dist, B.view.clear * 0.3, B.view.clear * 0.6) : THREE.MathUtils.smoothstep(dist, 0.3, 1.2));
      for (let s = 0; s < 2; s++) {
        const o = (i * 2 + s) * 3;
        const sign = s === 0 ? 1 : -1;
        trail.pos[o] = shown.x + side.x * w * sign;
        trail.pos[o + 1] = shown.y + side.y * w * sign;
        trail.pos[o + 2] = shown.z + side.z * w * sign;
        const ci = (i * 2 + s) * 4;
        trail.col[ci] = Math.min(1, c.r * 0.7 + 0.3);
        trail.col[ci + 1] = Math.min(1, c.g * 0.7 + 0.3);
        trail.col[ci + 2] = Math.min(1, c.b * 0.7 + 0.3);
        trail.col[ci + 3] = a;
      }
    }
    trail.geo.attributes.position.needsUpdate = true;
    trail.geo.attributes.color.needsUpdate = true;
    trail.mesh.visible = fade < 1;
  };
  return {
    faceAt,
    faceInto,
    launch(who, out) {
      return out.copy(who === "owner" ? ownerLaunch : engramLaunch);
    },
    probe: () => probe,
    draw(f) {
      const fly = f.flying;
      archer.rig.root.visible = f.view === "engram";
      holder.visible = f.view === "rest" || f.view === "aim";
      if (holder.visible) {
        const k = THREE.MathUtils.smoothstep(f.draw, 0, 1);
        const fov = f.fov ?? B.wideFov + (B.aimFov - B.wideFov) * k;
        if (f.view === "aim") faceInto(lookAt, f.aim[0], f.aim[1]);
        else faceInto(lookAt, 0, -40);
        look3(eye, lookAt, fov);
        const loose = f.loose ?? -1;
        if (loose >= 0 && !f.still) {
          const shake = B.loose.shake * Math.exp(-loose / 0.06) * Math.sin(loose * 90);
          camera.rotateX(shake);
          camera.rotateY(shake * 0.6);
        }
        bowView(f.draw, f.nocked ? -1 : loose, f.nocked);
      } else if (f.view === "engram") look3(overEye, overLook, B.over.fov);
      else if (f.view === "close") {
        faceInto(lookAt, ...(f.focus ?? [0, 0]));
        const o = f.orbit ?? 1;
        const [ex, ey, ez] = B.chase.end;
        look3(camAt.set(lookAt.x + ex + (B.close.side - ex) * o, lookAt.y + ey + (B.close.up - ey) * o, lookAt.z + ez + (B.close.distance - ez) * o), lookAt, f.fov ?? B.close.fov);
      }
      if (f.archer) archer.set(f.archer.raise, f.archer.draw, f.archer.after ?? -1);
      let slot = 0;
      if (archer.rig.root.visible && f.archer?.nocked) {
        const a = archer.arrowWorld();
        place(slot, a.from, a.dir, "theirs");
      } else pool.set(slot, null);
      slot++;
      for (let i = 0; i < 7; i++) {
        const s = f.stuck[i];
        if (!s) {
          pool.set(slot + i, null);
          continue;
        }
        faceInto(hit, s.x, s.y);
        stuckDir.set(0.012 * ((i % 3) - 1), -0.075, -1).normalize();
        if (f.quiver && f.quiver.index === i && !f.still) {
          const qt = f.quiver.t;
          const wob = B.quiver.amp * Math.exp(-qt * (5 / B.quiver.time)) * Math.sin(Math.PI * 2 * B.quiver.hz * qt);
          stuckDir.y += wob;
          stuckDir.x += wob * 0.4;
          stuckDir.normalize();
        }
        place(slot + i, back.copy(hit).addScaledVector(stuckDir, -(A.length - A.bury)), stuckDir, s.tone);
      }
      slot += 7;
      probe.shown = false;
      if (fly) {
        flightAt(pos, fly, fly.t);
        headAt(dir, fly, fly.t);
        back.copy(pos).addScaledVector(dir, -(A.length - A.bury));
        const near = holder.visible && back.distanceTo(eye) < B.view.clear;
        if (near) pool.set(slot, null);
        else place(slot, back, dir, fly.tone);
        probe.nock.copy(back);
        probe.tip.copy(back).addScaledVector(dir, A.length);
        probe.shown = !near;
        if (f.view === "chase") {
          side.crossVectors(dir, up).normalize();
          const bh = B.chase.behind;
          const g = THREE.MathUtils.smoothstep(fly.t / fly.plan.time, bh.from, bh.to);
          chaseEye.copy(back).addScaledVector(dir, -(B.chase.back + (bh.back - B.chase.back) * g)).addScaledVector(up, B.chase.up + (bh.up - B.chase.up) * g).addScaledVector(side, B.chase.side + (bh.side - B.chase.side) * g);
          chaseLook.copy(pos).addScaledVector(dir, B.chase.ahead);
          tipV.copy(fly.plan.to);
          closeEye.set(tipV.x + B.chase.end[0], tipV.y + B.chase.end[1], tipV.z + B.chase.end[2]);
          const s = THREE.MathUtils.smoothstep(fly.t / fly.plan.time, B.chase.settle[0], B.chase.settle[1]);
          camAt.copy(chaseEye).lerp(closeEye, s);
          camAt.z = Math.max(camAt.z, back.z + B.chase.gap);
          lookAt.copy(chaseLook).lerp(tipV, s * s);
          look3(camAt, lookAt, B.chase.fov + (B.close.fov - B.chase.fov) * s);
        }
      } else pool.set(slot, null);
      const tr = f.trail ?? (fly ? { flight: fly, fade: 0 } : null);
      if (tr && !f.still) drawTrail(tr.flight, tr.fade);
      else trail.mesh.visible = false;
      fl.step(f.wind.speed, f.wind.from, f.still ? 0 : f.time);
      dr.mesh.visible = !f.still;
      if (!f.still) dr.step(f.wind.speed, f.wind.from, f.time);
    },
    dispose() {
      scene.onAfterRender = () => {};
      scene.remove(archer.rig.root);
    },
  };
}
