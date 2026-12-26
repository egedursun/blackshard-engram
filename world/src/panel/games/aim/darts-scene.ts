import * as THREE from "three";
import { G, M, mat, put } from "../../../items/kit";
import type { Look } from "../../../character/outfit";
import type { SkillHost } from "../skill3d/host";
import { labelTexture } from "../../../scene/aim-canvas";
import { AIM_LIGHT, TINTABLE } from "../../../scene/theme";
import { disc, flatten, instanced, sector, type Pool } from "./common";
import { dart, dartSpan } from "./props/dart";
import { dartHand } from "./props/hand";
import { makeThrower, type Thrower } from "./props/poses";
import { AIM_TONES as T, DART_SCENE as D } from "./rules";

const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export type Tone = "mine" | "theirs";

export type Flying = { x0: [number, number, number]; v: [number, number, number]; t: number; tone: Tone };

export type DartsFrame = {
  view: "owner" | "engram" | "push" | "land";
  focus?: [number, number];
  hand: { from: "aim" | "cocked" | "pushed"; to: "aim" | "cocked" | "pushed"; k: number } | null;
  holding: boolean;
  reticle: { x: number; y: number; tone: Tone; scale?: number } | null;
  stuck: { x: number; y: number; tone: Tone; dir?: [number, number, number] }[];
  flying: Flying | null;
  thrower: { back: number; forward: number; holding: boolean } | null;
};

export type DartsScene = { draw(f: DartsFrame): void; dispose(): void; release(): [number, number, number] };

export function board(track?: <R extends { dispose(): void }>(r: R) => R): THREE.Group {
  const g = new THREE.Group();
  const red = mat(T.red, { rough: 0.85 });
  const green = mat(T.green, { rough: 0.85 });
  const cream = mat(T.cream, { rough: 0.9 });
  const black = mat(T.black, { rough: 0.9 });
  const span = (Math.PI * 2) / 20;
  const rings: [number, number, boolean][] = [
    [D.double[0], D.double[1], true],
    [D.triple[1], D.double[0], false],
    [D.triple[0], D.triple[1], true],
    [D.outer, D.triple[0], false],
  ];
  for (let k = 0; k < 20; k++) {
    const a = -span / 2 + k * span;
    for (const [r0, r1, scoring] of rings) put(g, sector(r0, r1, a, span), scoring ? (k % 2 ? green : red) : k % 2 ? cream : black, [0, 0, 0.001], { shadow: false });
  }
  put(g, disc(D.bull_, D.outer, 24), green, [0, 0, 0.0012], { shadow: false });
  put(g, disc(0, D.bull_, 16), red, [0, 0, 0.0013], { shadow: false });
  put(g, disc(D.double[1], D.board, 80), mat(T.surround, { rough: 0.95 }), [0, 0, 0.0009], { shadow: false });
  const wire = M.chrome();
  for (const r of [D.bull_, D.outer, D.triple[0], D.triple[1], D.double[0], D.double[1]]) put(g, G.torus(r, 0.0007, 64), wire, [0, 0, 0.0025], { shadow: false });
  for (let k = 0; k < 20; k++) {
    const a = -span / 2 + k * span;
    const len = D.double[1] - D.outer;
    const mid = (D.double[1] + D.outer) / 2;
    put(g, G.box(0.0011, len, 0.0012), wire, [mid * Math.sin(a), mid * Math.cos(a), 0.0025], { rot: [0, 0, -a], shadow: false });
  }
  const flat = flatten(g, "darts.board");
  const tex = labelTexture((x, s) => {
    x.clearRect(0, 0, s, s);
    x.fillStyle = T.number;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = `700 ${Math.round(s * 0.05)}px system-ui, sans-serif`;
    const r = ((D.numbers[0] + D.numbers[1]) / 2 / D.board) * (s / 2);
    ORDER.forEach((n, i) => {
      const a = i * span;
      x.save();
      x.translate(s / 2 + r * Math.sin(a), s / 2 - r * Math.cos(a));
      x.rotate(a);
      x.fillText(String(n), 0, 0);
      x.restore();
    });
  });
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const numbersMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, name: "[darts.numbers]" });
  const numbersGeo = new THREE.PlaneGeometry(D.board * 2, D.board * 2);
  numbersGeo.name = "pl:darts.numbers";
  if (track) {
    track(tex);
    track(numbersMat);
    track(numbersGeo);
  }
  const numbers = new THREE.Mesh(numbersGeo, numbersMat);
  numbers.position.z = 0.0016;
  numbers.name = "darts.numbers";
  flat.add(numbers);
  return flat;
}

function room(): THREE.Group {
  const g = new THREE.Group();
  const wall = mat(T.wall, { rough: 0.9 });
  const panel = mat(T.wallPanel, { rough: 0.85 });
  const trim = mat(T.wallTrim, { rough: 0.6 });
  put(g, G.box(9, 4, 0.1), wall, [0, 2, -0.12]);
  for (let i = -3; i <= 3; i++) put(g, G.bev(1.16, 2.2, 0.03, 0.01), panel, [i * 1.22, 1.5, -0.06]);
  put(g, G.bev(9, 0.06, 0.05), trim, [0, 0.4, -0.05]);
  put(g, G.bev(9, 0.06, 0.05), trim, [0, 2.62, -0.05]);
  for (const s of [-1, 1]) put(g, G.box(0.1, 4, 8), wall, [s * 2.6, 2, 3.6]);
  put(g, G.box(5.4, 0.1, 8.5), mat(T.floor, { rough: 0.7 }), [0, -0.05, 3.6]);
  for (let i = 0; i < 9; i++) put(g, G.box(0.58, 0.004, 8.5), mat(i % 2 ? T.floorA : T.floorB, { rough: 0.7 }), [-2.32 + i * 0.58, 0.002, 3.6], { shadow: false });
  put(g, G.bev(0.9, 0.012, 3.2, 0.004), mat(T.mat, { rough: 0.95 }), [0, 0.008, 1.6]);
  put(g, G.bev(0.62, 0.038, 0.05, 0.008), M.chrome(), [0, 0.02, D.oche + 0.025]);
  put(g, G.box(0.6, 0.004, 0.01), M.glow(T.owner, 1.6), [0, 0.04, D.oche + 0.026], { name: "glow.oche" });
  const cab = mat(T.cabinet, { rough: 0.55 });
  const back = D.backboard;
  put(g, G.bev(back, back, 0.04, 0.012), mat(T.surround, { rough: 0.9 }), [0, D.bull, -0.02]);
  for (const s of [-1, 1]) {
    const door = new THREE.Group();
    door.position.set(s * (back / 2 + 0.02), D.bull, 0.0);
    door.rotation.y = s * -1.05;
    put(door, G.bev(back / 2, back + 0.04, 0.035, 0.01), cab, [s * (back / 4), 0, 0.02]);
    put(door, G.bev(back / 2 - 0.12, back - 0.16, 0.006, 0.003), panel, [s * (back / 4), 0, 0.04]);
    g.add(door);
  }
  put(g, G.bev(back + 0.08, 0.05, 0.08, 0.012), cab, [0, D.bull - back / 2 - 0.025, 0.02]);
  put(g, G.bev(back + 0.3, 0.07, 0.34, 0.015), cab, [0, D.bull + back / 2 + 0.22, 0.17]);
  put(g, G.box(back + 0.18, 0.006, 0.05), M.glow(T.light, 2.4), [0, D.bull + back / 2 + 0.183, 0.3], { name: "glow.bar" });
  return flatten(g, "darts.room");
}

function reticle(tone: string): THREE.Mesh {
  const g = new THREE.Group();
  const m = M.glow(tone, 2.4);
  const R = D.reticle;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      put(g, G.box(R.bar, R.line, 0.001), m, [sx * (R.size - R.bar / 2), sy * R.size, 0], { shadow: false });
      put(g, G.box(R.line, R.bar, 0.001), m, [sx * R.size, sy * (R.size - R.bar / 2), 0], { shadow: false });
    }
  put(g, G.box(0.003, 0.003, 0.001), m, [0, 0, 0], { shadow: false });
  const flat = flatten(g, "fx.reticle");
  const mesh = flat.children[0] as THREE.Mesh;
  mesh.name = "fx.reticle";
  return mesh;
}

const POSES = { aim: D.hand, cocked: D.cocked, pushed: D.pushed };

export function createDartsScene(host: SkillHost, look: Look, tones: { mine: string; theirs: string }): DartsScene {
  const scene = host.scene;
  const camera = host.camera;
  scene.background = new THREE.Color(T.wall);
  scene.fog = new THREE.Fog(T.wall, 5, 10);
  scene.add(new THREE.HemisphereLight(AIM_LIGHT.sky, AIM_LIGHT.ground, 0.75));
  const spot = new THREE.SpotLight(AIM_LIGHT.spot, 24, 7, 0.45, 0.55, 1.3);
  spot.position.set(0, 3.2, 1.8);
  spot.target.position.set(0, D.bull, 0);
  scene.add(spot, spot.target);
  const key = new THREE.DirectionalLight(AIM_LIGHT.key, 1.1);
  key.position.set(1.5, 3, 4);
  scene.add(key);
  scene.add(room());
  const b = board(host.track);
  b.position.set(0, D.bull, 0);
  scene.add(b);
  const mine = new THREE.Color(tones.mine);
  const theirs = new THREE.Color(tones.theirs);
  const proto = dart(TINTABLE, "dart.proto");
  const pool: Pool = instanced(proto, (m) => (m as THREE.MeshStandardMaterial).color?.getHex() === 0xffffff, D.darts, "dart");
  for (const m of pool.mesh) scene.add(m);
  const marks = { mine: reticle(tones.mine), theirs: reticle(tones.theirs) };
  for (const m of Object.values(marks)) {
    m.visible = false;
    b.add(m);
  }
  const hand = flatten(dartHand(tones.mine), "darts.hand");
  const holder = new THREE.Group();
  holder.visible = false;
  holder.add(hand);
  camera.add(holder);
  scene.add(camera);
  const thrower: Thrower = makeThrower({ look, board: new THREE.Vector3(0, D.bull, 0) });
  thrower.rig.root.position.set(...D.thrower.at);
  thrower.rig.root.visible = false;
  thrower.rig.root.traverse((o) => (o.castShadow = false));
  scene.add(thrower.rig.root);
  thrower.set(0, 0);
  const front = dartSpan().front;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const into = new THREE.Vector3(0, 0, -1);
  const eyeV = new THREE.Vector3();
  const atV = new THREE.Vector3();
  const dirV = new THREE.Vector3();
  const tipV = new THREE.Vector3();
  const boardV = new THREE.Vector3(0, D.bull, 0);
  const pushOffset = new THREE.Vector3(...D.push.offset);
  const lens = { fov: 0 };
  const look3 = (eye: THREE.Vector3, at: THREE.Vector3, fov: number) => {
    camera.position.copy(eye);
    if (lens.fov !== fov) {
      lens.fov = fov;
      camera.fov = fov;
      camera.near = 0.02;
      camera.far = 30;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(at);
  };
  const tone = (t: Tone) => (t === "mine" ? mine : theirs);
  const place = (i: number, at: THREE.Vector3, dir: THREE.Vector3, t: Tone) => {
    q.setFromUnitVectors(into, dirV.copy(dir).normalize());
    m4.compose(at, q, one);
    pool.set(i, m4, tone(t));
  };
  const released: [number, number, number] = [0, 0, 0];
  return {
    release() {
      if (thrower.rig.root.visible) {
        const g = thrower.grip();
        released[0] = g.at.x;
        released[1] = g.at.y;
        released[2] = g.at.z;
        return released;
      }
      holder.updateMatrixWorld(true);
      holder.getWorldPosition(v);
      released[0] = v.x;
      released[1] = v.y;
      released[2] = v.z;
      return released;
    },
    draw(f) {
      const engramView = f.view === "engram" || f.view === "push";
      thrower.rig.root.visible = engramView;
      holder.visible = f.view === "owner" && f.hand !== null;
      if (f.view === "owner") look3(eyeV.set(...D.eye), atV.set(0, D.bull - 0.02, 0), D.fov);
      else if (f.view === "engram") look3(eyeV.set(...D.over.eye), atV.set(...D.over.look), D.over.fov);
      else if (f.view === "push") {
        const g = thrower.grip();
        eyeV.copy(g.at).add(pushOffset);
        look3(eyeV, atV.copy(g.at).lerp(boardV, D.push.ahead), D.push.fov);
      } else {
        const [fx, fy] = f.focus ?? [0, 0];
        look3(eyeV.set(fx / 1000 + 0.05, D.bull + fy / 1000 + 0.03, D.land.back), atV.set(fx / 1000, D.bull + fy / 1000, 0), D.land.fov);
      }
      if (f.hand && holder.visible) {
        const a = POSES[f.hand.from];
        const c = POSES[f.hand.to];
        const k = f.hand.k;
        const squash = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(D.handFov / 2));
        holder.position.set((a.pos[0] + (c.pos[0] - a.pos[0]) * k) * squash, (a.pos[1] + (c.pos[1] - a.pos[1]) * k) * squash, a.pos[2] + (c.pos[2] - a.pos[2]) * k);
        holder.scale.set(squash, squash, 1);
        hand.rotation.set(a.rot[0] + (c.rot[0] - a.rot[0]) * k, a.rot[1] + (c.rot[1] - a.rot[1]) * k, a.rot[2] + (c.rot[2] - a.rot[2]) * k);
      }
      marks.mine.visible = !!f.reticle && f.reticle.tone === "mine";
      marks.theirs.visible = !!f.reticle && f.reticle.tone === "theirs";
      if (f.reticle) {
        const m = marks[f.reticle.tone];
        m.position.set(f.reticle.x / 1000, f.reticle.y / 1000, 0.004);
        m.scale.setScalar((f.view === "owner" ? 1 : D.reticle.engram) * (f.reticle.scale ?? 1));
      }
      if (f.thrower && engramView) thrower.set(f.thrower.back, f.thrower.forward);
      let slot = 0;
      if (holder.visible && f.holding) {
        holder.updateMatrixWorld(true);
        hand.updateMatrixWorld(true);
        pool.set(slot, hand.matrixWorld, mine);
      } else if (engramView && f.thrower?.holding) {
        const g = thrower.grip();
        place(slot, g.at, g.dir, "theirs");
      } else pool.set(slot, null);
      slot++;
      for (let i = 0; i < 4; i++) {
        const s = f.stuck[i];
        if (!s) {
          pool.set(slot + i, null);
          continue;
        }
        const d = s.dir;
        dirV.set(d ? d[0] : 0, d ? d[1] : -0.12, d ? d[2] : -1).normalize();
        tipV.set(s.x / 1000, D.bull + s.y / 1000, 0).addScaledVector(dirV, -(front - 0.012));
        place(slot + i, tipV, dirV, s.tone);
      }
      slot += 4;
      if (f.flying) {
        const { x0, v: vel, t } = f.flying;
        tipV.set(x0[0] + vel[0] * t, x0[1] + vel[1] * t - 4.905 * t * t, x0[2] + vel[2] * t);
        place(slot, tipV, v.set(vel[0], vel[1] - 9.81 * t, vel[2]), f.flying.tone);
      } else pool.set(slot, null);
    },
    dispose() {
      scene.remove(thrower.rig.root);
    },
  };
}
