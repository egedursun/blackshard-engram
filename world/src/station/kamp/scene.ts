import * as THREE from "three";
import type { Box } from "../../house";
import { cube, merged, type Parts } from "../kafe/scene";
import { hash } from "../../items/kit";
import { KAMP_DIMS as D } from "./dims";
import { KAMP_TONES as T } from "./theme";
import { fireAt, type FireShown } from "./fire";
import { buildFlaps, type Flaps } from "./flaps";
import type { Placement } from "../../items/spec";

// The camp's own scene over the station floor: the packed-earth floors and trails (merged into the house's matte
// class, coloured per vertex: one draw), the fishing deck's boards, and the fire: layered tongues of ember, orange,
// amber and yellow (one instanced draw), sparks rising off it (one instanced draw) and the warm square of light it
// throws on the chairs and logs round it (one additive draw), all following the camp's fire state (fire.ts).

export type KampFeature = { kind: string; name: string; box: Box };
export type KampData = { features: KampFeature[]; fire: Box | null; zone: Box; tents?: Placement[] };

export const FLAME = {
  // Tongues: [x, z, height, width] in the pit's frame, each three stacked blocks narrowing upwards.
  tongues: [
    [0, 0, 0.92, 0.26],
    [0.16, 0.07, 0.62, 0.2],
    [-0.15, 0.1, 0.56, 0.19],
    [0.07, -0.16, 0.6, 0.18],
    [-0.13, -0.13, 0.5, 0.17],
    [0.19, -0.09, 0.42, 0.15],
    [-0.2, 0.0, 0.44, 0.15],
  ] as [number, number, number, number][],
  share: [0.4, 0.34, 0.26],
  taper: 0.68,
  sparks: 12,
  rise: 1.5,
  pool: 4.8,
  dayPool: 0.32,
  nightPool: 0.85,
};

const TONES = [T.ember, T.flame, T.flameMid, T.flameCore];

function floorTiles(parts: Parts, f: KampFeature, k: number): void {
  // Packed earth in irregular slabs of two tones; the trails in a slightly lighter strip with darker edges.
  const [x0, z0, x1, z1] = f.box;
  const base = T.floors[f.name] ?? T.floors["kamp patikasi"];
  const deep = new THREE.Color(base).multiplyScalar(0.9).getStyle();
  const y = f.kind === "trail" ? 0.0125 : 0.0115;
  if (f.name === "kamp iskele") {
    const B = D.deck;
    const n = Math.max(2, Math.round((x1 - x0) / B.board));
    for (let i = 0; i < n; i++) {
      const a = x0 + ((x1 - x0) * i) / n + 0.004;
      const b = x0 + ((x1 - x0) * (i + 1)) / n - 0.004;
      cube(parts, { surface: "matte", color: i % 2 ? T.wood : T.woodPale }, a, 0.006, z0 + 0.01, b, B.top - (i % 3) * 0.001, z1 - 0.01);
    }
    for (const z of [z0 + 0.12, z1 - 0.12]) cube(parts, { surface: "matte", color: T.woodDeep }, x0 - 0.02, 0.004, z - 0.04, x1 + 0.02, B.top - 0.004, z + 0.04);
    return;
  }
  const step = f.kind === "trail" ? 0.8 : 1.1;
  const along = x1 - x0 >= z1 - z0;
  const len = along ? x1 - x0 : z1 - z0;
  const n = Math.max(1, Math.round(len / step));
  for (let i = 0; i < n; i++) {
    const a = (len * i) / n;
    const b = (len * (i + 1)) / n;
    const c = hash(k * 31 + i * 7) < 0.5 ? base : deep;
    const lift = (i % 2) * 0.0006;
    if (along) cube(parts, { surface: "matte", color: c }, x0 + a, 0.006, z0, x0 + b, y + lift, z1);
    else cube(parts, { surface: "matte", color: c }, x0, 0.006, z0 + a, x1, y + lift, z0 + b);
  }
}

function poolTexture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const d = Math.min(1, Math.max(Math.abs((i + 0.5) / size - 0.5), Math.abs((j + 0.5) / size - 0.5)) * 2);
      const o = (j * size + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(Math.pow(1 - d, 1.6) * 255);
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export type KampScene = {
  group: THREE.Group;
  flaps: Flaps;
  update(time: number, now: number): void;
  setNight(amount: number): void;
  moving(): boolean;
  fire(): FireShown;
};

export function buildKamp(data: KampData, options: { reducedMotion?: boolean } = {}): KampScene {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "venue.kamp";
  const parts: Parts = new Map();
  data.features.forEach((f, k) => floorTiles(parts, f, k));
  // The tents' door flaps go into the same matte mesh (station/kamp/flaps.ts).
  const flaps = buildFlaps(data.tents ?? []);
  flaps.addTo(parts);
  group.add(flaps.ghosts);
  for (const m of merged(parts, "kamp.floor")) {
    // Flat floors and two-centimetre door flaps cast no shadow worth a second pass of the whole mesh.
    m.castShadow = false;
    group.add(m);
    if (m.name.endsWith(".matte")) flaps.bind(m);
  }

  // The fire, at the pit's centre.
  const pit = data.fire;
  const cx = pit ? (pit[0] + pit[2]) / 2 : 0;
  const cz = pit ? (pit[1] + pit[3]) / 2 : 0;
  const tongues = FLAME.tongues.length * FLAME.share.length + 1;
  const flames = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }), tongues);
  flames.name = "glow.kamp.fire";
  flames.castShadow = false;
  flames.frustumCulled = false;
  const colour = new THREE.Color();
  for (let i = 0; i < tongues; i++) flames.setColorAt(i, colour.set(i === tongues - 1 ? T.ember : TONES[1 + (i % 3)]));
  const sparks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.03, 0.03), new THREE.MeshBasicMaterial({ color: T.spark, toneMapped: false }), FLAME.sparks);
  sparks.name = "glow.kamp.sparks";
  sparks.castShadow = false;
  sparks.frustumCulled = false;
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffb766", map: poolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.name = "glow.kamp.firelight";
  pool.position.set(cx, 0.03, cz);
  pool.scale.set(FLAME.pool, 1, FLAME.pool);
  pool.renderOrder = 2;
  group.add(flames, sparks, pool);
  let night = 0;
  let shown: FireShown = { flame: 0, ember: 0 };
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const draw = (time: number) => {
    const { flame, ember } = shown;
    const lit = flame > 0.001 || ember > 0.001;
    flames.visible = lit && !!pit;
    sparks.visible = flame > 0.2 && !!pit;
    pool.visible = lit && !!pit;
    if (!lit || !pit) return;
    const base = D.fire.flameBase;
    let i = 0;
    FLAME.tongues.forEach(([tx, tz, th, tw], t) => {
      let y = base;
      let size = tw;
      const flick = still ? 1 : 0.82 + 0.18 * Math.sin(time * (5.3 + t * 1.7) + t * 2.1) + 0.06 * Math.sin(time * 13.1 + t);
      for (let k = 0; k < FLAME.share.length; k++) {
        const h = th * FLAME.share[k] * flame * flick;
        const sway = still ? 0 : 0.03 * Math.sin(time * 3.1 + t + k) * (k + 1);
        e.set(0, 0.4 * t + (k % 2) * 0.785 + (still ? 0 : time * 0.6 * ((t % 2) * 2 - 1)), 0);
        q.setFromEuler(e);
        m4.compose(new THREE.Vector3(cx + tx * (1 - k * 0.22) + sway, y, cz + tz * (1 - k * 0.22)), q, new THREE.Vector3(Math.max(0.001, size * (0.6 + 0.4 * flame)), Math.max(0.001, h), Math.max(0.001, size * (0.6 + 0.4 * flame))));
        flames.setMatrixAt(i++, m4);
        y += h * 0.88;
        size *= FLAME.taper;
      }
    });
    // The ember bed: a low glowing block over the ash, there while the fire burns and after it has died down.
    m4.compose(new THREE.Vector3(cx, D.fire.ash + 0.004, cz), q.identity(), new THREE.Vector3(D.fire.embers * Math.max(0.3, ember), 0.045 * Math.max(0.4, ember), D.fire.embers * Math.max(0.3, ember)));
    flames.setMatrixAt(i, m4);
    flames.instanceMatrix.needsUpdate = true;
    for (let s = 0; s < FLAME.sparks; s++) {
      const life = still ? 0.5 : (time * 0.55 + hash(s * 13)) % 1;
      const a = hash(s * 7) * Math.PI * 2 + life * 2;
      const r = 0.08 + 0.18 * hash(s * 3);
      m4.compose(new THREE.Vector3(cx + Math.cos(a) * r, base + 0.3 + life * FLAME.rise, cz + Math.sin(a) * r), q.identity(), new THREE.Vector3(1 - life, 1 - life, 1 - life).multiplyScalar(Math.max(0.001, flame)));
      sparks.setMatrixAt(s, m4);
    }
    sparks.instanceMatrix.needsUpdate = true;
    const glow = Math.max(flame, ember * 0.35) * (FLAME.dayPool + (FLAME.nightPool - FLAME.dayPool) * night);
    (pool.material as THREE.MeshBasicMaterial).opacity = glow * (still ? 1 : 0.92 + 0.08 * Math.sin(time * 7.3));
  };
  draw(0);
  return {
    group,
    flaps,
    update(time, now) {
      shown = fireAt(now);
      draw(time);
    },
    setNight(amount) {
      night = Math.max(0, Math.min(1, amount));
    },
    moving: () => shown.flame > 0.001 || shown.ember > 0.001,
    fire: () => shown,
  };
}
