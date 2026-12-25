import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { KITS } from "../src/anim/kits";
import { copiesOf } from "../src/anim/spots";
import { applyPose, walkPose } from "../src/character/pose";
import { BODIES, BUILDS, lookFor } from "../src/character/outfit";
import { buildRig } from "../src/character/rig";
import { compactLive } from "../src/fx/compact";
import { buildLive, emptyFx } from "../src/fx/live";
import { veil } from "../src/world";
import { itemsFor, runFor } from "./anim/harness";

type Sum = { n: number; s: number[]; lo: number[]; hi: number[] };

function materialKey(m: THREE.Material): string {
  const u = m as THREE.MeshStandardMaterial & THREE.ShaderMaterial;
  const color = (c?: THREE.Color) => (c ? c.getHexString() : "-");
  const uniforms = u.isShaderMaterial ? JSON.stringify(Object.fromEntries(Object.entries(u.uniforms).map(([k, v]) => [k, v.value instanceof THREE.Color ? v.value.getHexString() : typeof v.value === "number" ? +v.value.toFixed(5) : null]))) : "";
  return [m.type, color(u.color), color(u.emissive), (u.emissiveIntensity ?? 0).toFixed(4), u.roughness, u.metalness, m.opacity.toFixed(4), m.transparent, m.side, m.depthWrite, m.alphaHash, m.visible, uniforms].join("|");
}

function looks(root: THREE.Object3D): Map<string, Sum> {
  root.updateMatrixWorld(true);
  const out = new Map<string, Sum>();
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh & THREE.InstancedMesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (!q.visible) return;
    if (mesh.isSkinnedMesh) mesh.skeleton.update();
    const key = `${materialKey(mesh.material)}|${mesh.castShadow}|${mesh.renderOrder}`;
    const sum = out.get(key) ?? { n: 0, s: [0, 0, 0], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
    out.set(key, sum);
    const pos = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    const copies = mesh.isInstancedMesh ? mesh.count : 1;
    const inst = new THREE.Matrix4();
    const v = new THREE.Vector3();
    for (let c = 0; c < copies; c++) {
      if (mesh.isInstancedMesh) mesh.getMatrixAt(c, inst);
      for (let i = 0; i < count; i++) {
        const k = index ? index.getX(i) : i;
        v.fromBufferAttribute(pos, k);
        if (mesh.isSkinnedMesh) mesh.applyBoneTransform(k, v);
        if (mesh.isInstancedMesh) v.applyMatrix4(inst);
        v.applyMatrix4(mesh.matrixWorld);
        const p = [v.x, v.y, v.z];
        sum.n++;
        for (let a = 0; a < 3; a++) {
          sum.s[a] += p[a];
          sum.lo[a] = Math.min(sum.lo[a], p[a]);
          sum.hi[a] = Math.max(sum.hi[a], p[a]);
        }
      }
    }
  });
  return out;
}

function differ(a: Map<string, Sum>, b: Map<string, Sum>): string[] {
  const out: string[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k);
    const y = b.get(k);
    if (!x || !y) {
      out.push(`${k.slice(0, 60)} only in ${x ? "one" : "the other"}`);
      continue;
    }
    if (x.n !== y.n) out.push(`${k.slice(0, 60)}: ${x.n} vs ${y.n} corners`);
    for (let i = 0; i < 3; i++) {
      if (Math.abs(x.s[i] - y.s[i]) > 1e-6 * x.n + 1e-6) out.push(`${k.slice(0, 60)}: centre ${i} off by ${Math.abs(x.s[i] - y.s[i]) / x.n}`);
      if (Math.abs(x.lo[i] - y.lo[i]) > 1e-5 || Math.abs(x.hi[i] - y.hi[i]) > 1e-5) out.push(`${k.slice(0, 60)}: bounds ${i} differ`);
    }
  }
  return out;
}

function draws(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    let shown: boolean = (o as THREE.Mesh).isMesh === true;
    for (let q: THREE.Object3D | null = o; q && shown; q = q.parent) if (!q.visible) shown = false;
    if (shown) n++;
  });
  return n;
}

describe("the agent drawn as a few skinned meshes looks exactly like the separate blocks", () => {
  for (const body of BODIES)
    for (const build of BUILDS)
      it(`puts every corner of the ${build} ${body} body where the blocks put it, gazing, blinking and fading`, () => {
        const merged = buildRig(lookFor(body, undefined, build), { merged: true });
        const plain = buildRig(lookFor(body, undefined, build));
        expect(draws(merged.root)).toBeLessThan(draws(plain.root) / 2);
        for (const [pose, gaze, lids, hang, opacity, k] of [
          [walkPose(0.3, 1), [0, 0], 0, 0, 1, 0],
          [walkPose(0.8, 1), [0.6, -0.4], 0.6, 0.5, 0.5, 0.4],
        ] as const) {
          for (const r of [merged, plain]) {
            r.root.position.set(12.5, 0.1, 7.25);
            r.root.rotation.y = 1.1;
            applyPose(r, pose);
            r.setGaze!([gaze[0], gaze[1]]);
            r.setLids!(lids);
            r.setHang!(hang);
            r.setOpacity(opacity);
            veil(r, k);
          }
          expect(differ(looks(merged.root), looks(plain.root))).toEqual([]);
          merged.root.updateMatrixWorld(true);
          merged.root.traverse((o) => {
            const skin = o as THREE.SkinnedMesh;
            if (!skin.isSkinnedMesh) return;
            const ball = skin.boundingSphere!.clone().applyMatrix4(skin.matrixWorld);
            const pos = skin.geometry.getAttribute("position");
            const v = new THREE.Vector3();
            let out = 0;
            for (let i = 0; i < pos.count; i++) {
              skin.applyBoneTransform(i, v.fromBufferAttribute(pos, i));
              if (ball.distanceToPoint(v.applyMatrix4(skin.matrixWorld)) > 1e-6) out++;
            }
            expect(out, `${skin.name} outside its bounds`).toBe(0);
            expect(ball.radius, skin.name).toBeLessThan(1.2);
          });
        }
        const names = (r: typeof merged) => {
          const out: string[] = [];
          r.root.traverse((o) => {
            if (o.name === "body.eye" || o.name === "body.brow") out.push(`${o.name}<${o.parent?.name}`);
          });
          return out.sort();
        };
        expect(names(merged)).toEqual(names(plain));
      });
});

describe("rays meet the merged agent where they meet the blocks", () => {
  it("hits the same surfaces at the same distances, as the face check needs", () => {
    const merged = buildRig(lookFor("female"), { merged: true });
    const plain = buildRig(lookFor("female"));
    for (const r of [merged, plain]) {
      r.root.position.set(3, 0, 2);
      r.root.rotation.y = 0.6;
      applyPose(r, walkPose(0.4, 1));
      r.root.updateMatrixWorld(true);
    }
    const ray = new THREE.Raycaster();
    const dir = new THREE.Vector3(-1, -1, -1).normalize();
    let hits = 0;
    for (let y = 0.1; y < 1.9; y += 0.07)
      for (let x = -0.4; x <= 0.4; x += 0.05) {
        const from = new THREE.Vector3(3 + x, y, 2).addScaledVector(dir, -5);
        ray.set(from, dir);
        const a = ray.intersectObject(merged.root, true)[0];
        const b = ray.intersectObject(plain.root, true)[0];
        expect(!!a, `${x} ${y}`).toBe(!!b);
        if (a && b) {
          hits++;
          expect(Math.abs(a.distance - b.distance), `${x} ${y}`).toBeLessThan(1e-6);
          expect(((a.object as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()).toBe(((b.object as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString());
        }
      }
    expect(hits).toBeGreaterThan(50);
  });
});

describe("a lit item drawn with its still parts merged looks exactly like the item", () => {
  const kits = KITS.filter((k) => copiesOf(k.kind).length > 0);
  it("covers the lit items the agent uses", () => {
    expect(kits.length).toBeGreaterThan(30);
    expect(kits.some((k) => k.kind === "cryo_pod")).toBe(true);
  });
  for (const kit of kits)
    it(`${kit.kind}: draws fewer meshes and the same picture through every move`, () => {
      const place = copiesOf(kit.kind)[0].place;
      const raw = buildLive(place);
      const lean = buildLive(place);
      compactLive(lean);
      const problems: string[] = [];
      const check = (s: ReturnType<typeof emptyFx>, at: string) => {
        raw.update(s);
        lean.update(s);
        for (const d of differ(looks(lean.root), looks(raw.root))) problems.push(`${at}: ${d}`);
      };
      check(emptyFx(0), "idle");
      check({ ...emptyFx(3), lit: 1, flash: 0.5, lock: 1 }, "lit");
      for (const m of kit.moves) {
        const item = itemsFor(m).find((i) => i && i.startsWith(kit.kind)) ?? null;
        if (!item || item !== copiesOf(kit.kind)[0].id) continue;
        const run = runFor(m, item, { loops: 1 });
        for (let i = 0; i <= 20; i++) {
          const t = (run.end * i) / 20;
          const s = run.actor.at(t).items.find((x) => x.id === item);
          if (s) check(s, `${m.id}@${t.toFixed(2)}`);
        }
      }
      expect(problems.slice(0, 5)).toEqual([]);
      expect(draws(lean.root)).toBeLessThanOrEqual(draws(raw.root));
    });
  it("merges most of the cryo pod", () => {
    const place = copiesOf("cryo_pod")[0].place;
    const raw = buildLive(place);
    const lean = buildLive(place);
    compactLive(lean);
    expect(draws(lean.root)).toBeLessThan(draws(raw.root) * 0.6);
  });
});
