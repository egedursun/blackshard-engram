import * as THREE from "three";
import { mat } from "../../../../items/kit";
import { softBox } from "../../../../character/rig";
import { PROP_TONES as T } from "./tones";
import { HAND as H } from "./sizes";

type P = [number, number, number];

const v = (p: P) => new THREE.Vector3(...p);

function seg(parent: THREE.Object3D, a: P, b: P, w: number, d: number, m: THREE.Material, name: string, roll = 0, bevel = 0.006, overlap = 0.7): THREE.Mesh {
  const A = v(a);
  const Bv = v(b);
  const dir = Bv.clone().sub(A);
  const len = dir.length();
  const mesh = new THREE.Mesh(softBox(w, len + Math.min(w, d) * overlap, d, bevel), m);
  mesh.name = name;
  mesh.position.copy(A).add(Bv).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  if (roll) mesh.rotateY(roll);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function chain(parent: THREE.Object3D, pts: P[], r: number, m: THREE.Material, name: string, taper = 0.9): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const k = Math.pow(taper, i);
    seg(parent, pts[i], pts[i + 1], r * 2 * k, r * 1.8 * k, m, name, 0, r * 0.7 * k);
  }
}

function forearm(parent: THREE.Object3D, wrist: P, elbow: P, tone: string): void {
  const sleeve = mat(T.sleeve, { rough: 0.85 });
  const cuff = mat(tone, { rough: 0.6 });
  const f = H.forearm;
  seg(parent, wrist, elbow, f.w, f.d, sleeve, "hand.sleeve", 0, 0.014);
  const W = v(wrist);
  const E = v(elbow);
  const dir = E.clone().sub(W).normalize();
  const c0 = W.clone().addScaledVector(dir, 0.012);
  const c1 = W.clone().addScaledVector(dir, 0.012 + H.cuff.h);
  seg(parent, [c0.x, c0.y, c0.z], [c1.x, c1.y, c1.z], f.w + H.cuff.pad, f.d + H.cuff.pad, cuff, "hand.cuff", 0, 0.004, 0);
}

export function dartHand(tone: string = T.cuff): THREE.Group {
  const g = new THREE.Group();
  g.name = "hand.dart";
  const skin = mat(T.skin, { rough: 0.62 });
  const shade = mat(T.skinShade, { rough: 0.66 });
  const r = H.finger.r;
  chain(g, [[0.022, -0.008, 0.04], [0.016, 0.012, 0.016], [0.006, 0.0125, -0.004], [0.0, 0.0072, -0.012]], r, skin, "hand.index");
  chain(g, [[0.032, -0.02, 0.036], [0.03, -0.006, 0.008], [0.017, -0.01, -0.016], [0.0055, -0.0078, -0.026]], r * 0.98, skin, "hand.middle");
  chain(g, [[0.037, -0.034, 0.036], [0.038, -0.036, 0.012], [0.028, -0.042, 0.0], [0.021, -0.04, 0.014]], r * 0.92, shade, "hand.ring", 0.92);
  chain(g, [[0.035, -0.047, 0.04], [0.035, -0.052, 0.024], [0.027, -0.055, 0.024]], r * 0.8, shade, "hand.little", 0.92);
  chain(g, [[0.01, -0.056, 0.074], [-0.004, -0.032, 0.036], [-0.0072, -0.0085, 0.008]], H.thumb.r, skin, "hand.thumb", 0.86);
  seg(g, [0.03, -0.026, 0.04], [0.036, -0.062, 0.108], H.palm.w * 0.86, H.palm.d * 1.1, skin, "hand.palm", 0.5, 0.012);
  seg(g, [0.016, -0.05, 0.07], [0.028, -0.066, 0.104], 0.04, 0.034, shade, "hand.palm", 0.2, 0.012);
  forearm(g, [0.04, -0.07, 0.116], [0.08, -0.16, 0.34], tone);
  return g;
}

export function bowHand(tone: string = T.cuff): THREE.Group {
  const g = new THREE.Group();
  g.name = "hand.bow";
  const skin = mat(T.skin, { rough: 0.62 });
  const shade = mat(T.skinShade, { rough: 0.66 });
  const r = H.finger.r;
  seg(g, [0.0, -0.01, 0.012], [0.006, -0.05, 0.07], H.palm.w * 0.85, H.palm.d * 1.1, skin, "hand.palm", 0.6, 0.012);
  const fingers: P[][] = [
    [[0.026, 0.004, 0.02], [0.03, 0.006, -0.012], [0.016, 0.006, -0.05], [-0.004, 0.006, -0.06]],
    [[0.028, -0.014, 0.018], [0.032, -0.016, -0.014], [0.018, -0.018, -0.052], [-0.002, -0.02, -0.062]],
    [[0.026, -0.032, 0.02], [0.03, -0.036, -0.012], [0.016, -0.04, -0.048], [0.0, -0.042, -0.056]],
    [[0.022, -0.048, 0.026], [0.026, -0.054, 0.0], [0.016, -0.058, -0.03]],
  ];
  fingers.forEach((pts, i) => chain(g, pts, r * (i === 3 ? 0.82 : 0.96), i > 1 ? shade : skin, "hand.finger", 0.9));
  chain(g, [[-0.02, -0.03, 0.05], [-0.028, -0.004, 0.006], [-0.026, 0.01, -0.026]], H.thumb.r, skin, "hand.thumb", 0.88);
  forearm(g, [0.004, -0.06, 0.08], [0.012, -0.14, 0.31], tone);
  return g;
}
