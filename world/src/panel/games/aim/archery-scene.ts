import * as THREE from "three";
import { G, M, mat, put } from "../../../items/kit";
import type { Look } from "../../../character/outfit";
import type { SkillHost } from "../skill3d/host";
import { gradient } from "../../../scene/aim-canvas";
import { TINTABLE } from "../../../scene/theme";
import { disc, flatten, instanced, lights, type Pool } from "./common";
import { facets } from "../../../items/facet";
import { arrow } from "./props/arrow";
import { createBow, type BowRig } from "./props/bow";
import { bowHand } from "./props/hand";
import { makeArcher, type Archer } from "./props/poses";
import { BOW } from "./props/sizes";
import { AIM_TONES as T, BOW_SCENE as B, DRIFT_TONES } from "./rules";

export type Tone = "mine" | "theirs";
export type Season = keyof typeof DRIFT_TONES;

export type BowFrame = {
  view: "rest" | "aim" | "chase" | "close" | "engram";
  draw: number;
  aim: [number, number];
  nocked: boolean;
  stuck: { x: number; y: number; tone: Tone }[];
  flying: { to: [number, number]; s: number; tone: Tone; from: "owner" | "engram" } | null;
  focus?: [number, number];
  archer: { raise: number; draw: number; nocked: boolean } | null;
  wind: { speed: number; from: number };
  time: number;
  still: boolean;
  fov?: number;
};

export type ArcheryScene = { draw(f: BowFrame): void; dispose(): void; faceAt(x: number, y: number): THREE.Vector3; faceInto(out: THREE.Vector3, x: number, y: number): THREE.Vector3 };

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
    put(g, G.bev(0.04, 1.05, 0.04), mat(T.pole, { rough: 0.4, metal: 0.4 }), [x + 0.58, B.centre + 1.05, far - 0.25]);
    put(g, G.bev(0.38, 0.16, 0.03), paint, [x, 0.35, far + 0.15]);
  }
  put(g, G.bev(0.05, 3.4, 0.05), mat(T.pole, { rough: 0.4, metal: 0.4 }), [2.6, 1.7, 1.0]);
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

function flags(track: SkillHost["track"]): { mesh: THREE.Mesh; step(speed: number, from: number, t: number): void } {
  const far = -B.distance;
  const cols = 8;
  const rows = 4;
  const spots: [number, number, number, number][] = [...B.lanes.map((x) => [x + 0.58, B.centre + 1.55, far - 0.25, 1] as [number, number, number, number]), [2.6, 3.35, 1.0, 1.6]];
  const pos = new Float32Array(spots.length * cols * rows * 6 * 3);
  const geo = track(new THREE.BufferGeometry());
  geo.name = "bev:range.flags";
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mesh = new THREE.Mesh(geo, mat(T.flag, { rough: 0.7, side: THREE.DoubleSide }));
  mesh.name = "range.flags";
  mesh.frustumCulled = false;
  const step = (speed: number, from: number, t: number) => {
    let o = 0;
    const lift = Math.min(1, speed / 6);
    const dir = ((from + 180) * Math.PI) / 180;
    for (const [px, py, pz, s] of spots) {
      const L = 0.42 * s;
      const H = 0.3 * s;
      const at = (u: number, v: number): [number, number, number] => {
        const d = u * L;
        const wave = Math.sin(t * (4 + speed) - u * 5 + px) * 0.06 * s * (0.3 + lift) * u;
        const droop = (1 - lift) * d * 0.9;
        const hx = -Math.sin(dir) * d * (0.35 + 0.65 * lift);
        const hz = -Math.cos(dir) * d * (0.35 + 0.65 * lift);
        return [px + hx + Math.cos(dir) * wave, py - v * H - droop * 0.6, pz + hz - Math.sin(dir) * wave];
      };
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const a = at(i / cols, j / rows);
          const b = at((i + 1) / cols, j / rows);
          const c = at((i + 1) / cols, (j + 1) / rows);
          const d = at(i / cols, (j + 1) / rows);
          for (const p of [a, b, c, a, c, d]) {
            pos[o++] = p[0];
            pos[o++] = p[1];
            pos[o++] = p[2];
          }
        }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return { mesh, step };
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
  scene.add(fl.mesh);
  const dr = drift(season);
  scene.add(dr.mesh);
  const mine = new THREE.Color(tones.mine);
  const theirs = new THREE.Color(tones.theirs);
  const pool: Pool = instanced(arrow(TINTABLE, "arrow.proto"), (m) => (m as THREE.MeshStandardMaterial).color?.getHex() === 0xffffff, B.arrows, "arrow");
  for (const m of pool.mesh) scene.add(m);
  const flat = (g: THREE.Object3D, name: string) => flatten(g, name);
  const viewBow: BowRig = createBow({ soft: true, ghost: true, arm: false, flat });
  const viewHand = flatten(bowHand(tones.mine), "bow.hand");
  viewBow.group.add(viewHand);
  const holder = new THREE.Group();
  holder.add(viewBow.group);
  camera.add(holder);
  scene.add(camera);
  const archer: Archer = makeArcher({ look, tone: null, flat });
  archer.rig.root.position.set(...B.archer.at);
  archer.rig.root.visible = false;
  archer.rig.root.traverse((o) => (o.castShadow = false));
  scene.add(archer.rig.root);
  const tilt = new THREE.Euler(-B.tilt, 0, 0);
  const faceAt = (x: number, y: number) => new THREE.Vector3(x / 100, y / 100, B.faceLift).applyEuler(tilt).add(new THREE.Vector3(0, B.centre, -B.distance));
  const eye = new THREE.Vector3(...B.eye);
  const full = viewBow.nock();
  viewBow.set(1);
  const anchorNock = viewBow.nock();
  const eyeB = anchorNock.clone().add(new THREE.Vector3(...BOW.eye));
  const toPin = viewBow.pin.clone().sub(eyeB).normalize();
  const anchorQ = new THREE.Quaternion().setFromUnitVectors(toPin, new THREE.Vector3(0, 0, -1));
  const anchorP = eyeB.clone().applyQuaternion(anchorQ).negate();
  const restQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(...B.rest.rot));
  const restP = new THREE.Vector3(...B.rest.pos);
  viewBow.set(0);
  void full;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const into = new THREE.Vector3(0, 0, -1);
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
  const centre = new THREE.Vector3(0, B.centre, -B.distance);
  const faceInto = (out: THREE.Vector3, x: number, y: number) => out.set(x / 100, y / 100, B.faceLift).applyEuler(tilt).add(centre);
  const launch = eye.clone();
  const eyeDown = new THREE.Vector3(0, -0.09, 0);
  const overEye = new THREE.Vector3(...B.over.eye);
  const overLook = new THREE.Vector3(...B.over.look);
  const chaseUp = new THREE.Vector3(B.chase.side, B.chase.up, 0);
  const lookAt = new THREE.Vector3();
  const camAt = new THREE.Vector3();
  const nockV = new THREE.Vector3();
  const restV = new THREE.Vector3();
  const hit = new THREE.Vector3();
  const stuckDir = new THREE.Vector3();
  const end = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const back = new THREE.Vector3();
  return {
    faceAt,
    faceInto,
    draw(f) {
      const engram = f.view === "engram" || (f.flying?.from === "engram" && f.view !== "close" && f.view !== "chase");
      archer.rig.root.visible = engram || (f.view === "chase" && f.flying?.from === "engram");
      holder.visible = f.view === "rest" || f.view === "aim";
      if (f.view === "rest" || f.view === "aim") {
        const k = THREE.MathUtils.smoothstep(f.draw, 0, 1);
        const fov = f.fov ?? B.wideFov + (B.aimFov - B.wideFov) * k;
        if (f.view === "aim") faceInto(lookAt, f.aim[0], f.aim[1]);
        else faceInto(lookAt, 0, -40);
        look3(eye, lookAt, fov);
        viewBow.set(f.draw);
        holder.quaternion.copy(restQ).slerp(anchorQ, k);
        holder.position.copy(restP).lerp(anchorP, k);
        launch.copy(eye).add(eyeDown);
      } else if (f.view === "engram") look3(overEye, overLook, B.over.fov);
      else if (f.view === "close") {
        faceInto(lookAt, ...(f.focus ?? [0, 0]));
        look3(camAt.set(lookAt.x + B.close.side, lookAt.y + B.close.up, lookAt.z + B.close.distance), lookAt, f.fov ?? B.close.fov);
      }
      if (f.archer) {
        archer.set(f.archer.raise, f.archer.draw);
        launch.copy(archer.arrowWorld().from);
      }
      let slot = 0;
      if (holder.visible && f.nocked) {
        holder.updateMatrixWorld(true);
        viewBow.group.localToWorld(nockV.copy(viewBow.nock()));
        viewBow.group.localToWorld(restV.copy(viewBow.rest));
        place(slot, nockV, restV.sub(nockV), "mine");
      } else if (archer.rig.root.visible && f.archer?.nocked) {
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
        stuckDir.set(0.01 * ((i % 3) - 1), -0.07, -1).normalize();
        place(slot + i, hit.addScaledVector(stuckDir, -0.66), stuckDir, s.tone);
      }
      slot += 7;
      if (f.flying) {
        faceInto(end, ...f.flying.to);
        const s = f.flying.s;
        const apex = 1.06;
        pos.copy(launch).lerp(end, s);
        pos.y += apex * 4 * s * (1 - s);
        dir.copy(end).sub(launch).normalize();
        dir.y += (apex * 4 * (1 - 2 * s)) / B.distance;
        dir.normalize();
        place(slot, back.copy(pos).addScaledVector(dir, -0.72), dir, f.flying.tone);
        if (f.view === "chase") {
          camAt.copy(pos).addScaledVector(dir, -0.72 - B.chase.back).add(chaseUp);
          look3(camAt, faceInto(lookAt, 0, 0), B.chase.fov);
        }
      } else pool.set(slot, null);
      fl.step(f.wind.speed, f.wind.from, f.still ? 0 : f.time);
      dr.mesh.visible = !f.still;
      if (!f.still) dr.step(f.wind.speed, f.wind.from, f.time);
    },
    dispose() {
      scene.remove(archer.rig.root);
    },
  };
}
