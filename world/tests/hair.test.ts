import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BODIES, HAIR_STYLES, OUTFITS, PROPORTIONS, type BodyType, type HairStyle } from "../src/character/outfit";
import { EAR, HANG, buildRig, type Rig } from "../src/character/rig";

export const COVER = {
  nape: 0.36,
  inset: 0.032,
  face: 0.03,
  above: 0.008,
  steps: 6,
  tilt: (35 * Math.PI) / 180,
  from: 0.6,
  hangs: [0, HANG.max / 2, HANG.max],
  cone: (60 * Math.PI) / 180,
  ahead: 0.012,
  far: 2,
};

const HAIR = /^body\.hair/;

function rigFor(body: BodyType, style: HairStyle, hang: number): Rig {
  const rig = buildRig({ body, outfit: { ...OUTFITS[body], hair: { ...OUTFITS[body].hair, style } } });
  rig.setHang?.(hang);
  rig.root.updateMatrixWorld(true);
  return rig;
}

function spread(a: number, b: number): number[] {
  return Array.from({ length: COVER.steps }, (_, i) => a + ((b - a) * i) / (COVER.steps - 1));
}

function tilted(n: THREE.Vector3, toward: THREE.Vector3[]): THREE.Vector3[] {
  return [n.clone(), ...toward.map((t) => n.clone().multiplyScalar(Math.cos(COVER.tilt)).addScaledVector(t, Math.sin(COVER.tilt)).normalize())];
}

type Probe = { region: string; at: THREE.Vector3; dirs: THREE.Vector3[] };

export function scalp(body: BodyType): Probe[] {
  const H = PROPORTIONS[body].head;
  const top = H.y + H.h / 2;
  const back = H.z - H.d / 2;
  const front = H.z + H.d / 2;
  const hw = H.w / 2;
  const i = COVER.inset;
  const nape = H.y - H.h * COVER.nape;
  const ear = H.y + EAR.y + EAR.h / 2 + COVER.above;
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const out: Probe[] = [];
  for (const x of spread(-hw + i, hw - i))
    for (const z of spread(back + i, front - i)) out.push({ region: "top", at: new THREE.Vector3(x, top, z), dirs: tilted(Y, [X, X.clone().negate(), Z, Z.clone().negate()]) });
  for (const x of spread(-hw + i, hw - i))
    for (const y of spread(nape, top - i)) out.push({ region: "back", at: new THREE.Vector3(x, y, back), dirs: tilted(Z.clone().negate(), [X, X.clone().negate(), Y]) });
  for (const sx of [-1, 1])
    for (const y of spread(ear, top - i))
      for (const z of spread(back + i, front - COVER.face)) out.push({ region: sx < 0 ? "right side" : "left side", at: new THREE.Vector3(sx * hw, y, z), dirs: tilted(X.clone().multiplyScalar(sx), [Y, Z, Z.clone().negate()]) });
  return out;
}

export function bare(rig: Rig, body: BodyType): string[] {
  const head = rig.joints.head;
  const ray = new THREE.Raycaster();
  const problems: string[] = [];
  for (const p of scalp(body)) {
    const at = p.at.clone().applyMatrix4(head.matrixWorld);
    for (const d of p.dirs) {
      const dir = d.clone().transformDirection(head.matrixWorld);
      ray.set(at.clone().addScaledVector(dir, COVER.from), dir.clone().negate());
      ray.far = COVER.from + 0.01;
      const hit = ray.intersectObject(head, true)[0];
      if (!hit || !HAIR.test(hit.object.name)) {
        problems.push(`${p.region} at (${p.at.x.toFixed(3)}, ${p.at.y.toFixed(3)}, ${p.at.z.toFixed(3)}) from (${d.x.toFixed(2)}, ${d.y.toFixed(2)}, ${d.z.toFixed(2)}) shows ${hit ? hit.object.name : "nothing"}`);
        break;
      }
    }
  }
  return problems;
}

function cone(n: THREE.Vector3): THREE.Vector3[] {
  const a = new THREE.Vector3(1, 0, 0);
  const b = new THREE.Vector3(0, 1, 0);
  const out = [n.clone()];
  for (const k of [0.5, 1])
    for (let s = 0; s < 8; s++) {
      const phi = (s * Math.PI) / 4;
      const t = COVER.cone * k;
      out.push(n.clone().multiplyScalar(Math.cos(t)).addScaledVector(a, Math.sin(t) * Math.cos(phi)).addScaledVector(b, Math.sin(t) * Math.sin(phi)).normalize());
    }
  return out;
}

export function veiled(rig: Rig): string[] {
  const head = rig.joints.head;
  const ray = new THREE.Raycaster();
  ray.far = COVER.far;
  const hair: THREE.Object3D[] = [];
  const face: THREE.Object3D[] = [];
  head.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    if (HAIR.test(o.name)) hair.push(o);
    if (o.name === "body.eye" || o.name === "body.brow") face.push(o);
  });
  const problems: string[] = [];
  const ahead = new THREE.Vector3(0, 0, 1).transformDirection(head.matrixWorld);
  for (const f of face) {
    const p = new THREE.Vector3().setFromMatrixPosition(f.matrixWorld).addScaledVector(ahead, COVER.ahead);
    for (const d of cone(new THREE.Vector3(0, 0, 1))) {
      ray.set(p, d.clone().transformDirection(head.matrixWorld));
      const hit = ray.intersectObjects(hair, false)[0];
      if (hit) {
        problems.push(`${f.name} at (${p.x.toFixed(3)}, ${p.y.toFixed(3)}) covered by ${hit.object.name} toward (${d.x.toFixed(2)}, ${d.y.toFixed(2)}, ${d.z.toFixed(2)})`);
        break;
      }
    }
  }
  return problems;
}

const GROWN = HAIR_STYLES.filter((s) => s !== "bald");

describe("every hair style covers the scalp on every head", () => {
  for (const body of BODIES)
    for (const style of GROWN)
      it(`${style} hair on the ${body} head covers the top, the back down to the nape and the sides above the ears`, () => {
        const problems: string[] = [];
        for (const hang of COVER.hangs) for (const p of bare(rigFor(body, style, hang), body)) problems.push(`hang ${hang.toFixed(2)}: ${p}`);
        expect(problems).toEqual([]);
      });
});

describe("no hair style covers the eyes or brows", () => {
  for (const body of BODIES)
    for (const style of HAIR_STYLES)
      it(`${style} hair on the ${body} head leaves the eyes and brows open to the camera`, () => {
        expect(veiled(rigFor(body, style, 0))).toEqual([]);
      });
});

describe("hair is one solid shape and the collar belongs to the jacket", () => {
  for (const body of BODIES)
    it(`a bald ${body} head draws no hair and shows the scalp`, () => {
      const rig = rigFor(body, "bald", 0);
      const names: string[] = [];
      rig.joints.head.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && HAIR.test(o.name)) names.push(o.name);
      });
      expect(names).toEqual([]);
      expect(bare(rig, body).length).toBe(scalp(body).length);
    });
  for (const body of BODIES)
    for (const style of GROWN)
      it(`${style} hair on the ${body} head draws as one shell mesh and at most one hanging mesh`, () => {
        const names: string[] = [];
        rigFor(body, style, 0).joints.head.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && HAIR.test(o.name)) names.push(o.name);
        });
        expect(names.filter((n) => n === "body.hair")).toHaveLength(1);
        expect(names.filter((n) => n !== "body.hair").every((n) => n === "body.hair.drape")).toBe(true);
        expect(names.length).toBeLessThanOrEqual(2);
      });

  it("colours the collar like the jacket, so no accent strip shows at the neck", () => {
    for (const body of BODIES) {
      const collar = buildRig({ body, outfit: OUTFITS[body] }).root.getObjectByName("body.collar") as THREE.Mesh;
      const c = (collar.material as THREE.MeshStandardMaterial).color.getHexString();
      expect(c, body).toBe(OUTFITS[body].top.joint.slice(1));
      expect(c, body).not.toBe(OUTFITS[body].accents.color.slice(1));
    }
  });
});
