import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { boxOf, clothOf, face, meshes, one, put, type Tailor } from "./clothes";
import type { Dress, Garment } from "./outfit";
import { softBox } from "./rig";
import { CUT } from "./wear-rules";

type Slab = [number, number, number, number, number, number];

type Crown = { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number };

function metal(t: Tailor, color: string, rough: number): THREE.MeshStandardMaterial {
  const m = t.mat(color, rough);
  t.materials.push(m);
  return m;
}

function hairOf(t: Tailor): THREE.Mesh | null {
  return meshes(t.joints.head, "body.hair")[0] ?? null;
}

function slabs(hair: THREE.Mesh | null): Slab[] {
  return ((hair?.userData.boxes as Slab[] | undefined) ?? []).map((b) => [...b] as Slab);
}

function rebuild(hair: THREE.Mesh, kept: Slab[]): void {
  const parts = kept.filter(([x0, y0, z0, x1, y1, z1]) => x1 - x0 > 0.004 && y1 - y0 > 0.004 && z1 - z0 > 0.004);
  hair.userData.boxes = parts;
  if (!parts.length) {
    hair.visible = false;
    return;
  }
  hair.geometry = mergeGeometries(
    parts.map(([x0, y0, z0, x1, y1, z1]) => softBox(x1 - x0, y1 - y0, z1 - z0, Math.min(0.012, (Math.min(x1 - x0, y1 - y0, z1 - z0) - 0.002) / 2)).clone().translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)),
    false,
  )!;
}

function isKnot(b: Slab, top: number): boolean {
  return b[1] > top + CUT.hat.knot && b[4] - b[1] > CUT.hat.bun;
}

function inside(b: Slab, c: Crown): boolean {
  return b[0] >= c.x0 && b[3] <= c.x1 && b[2] >= c.z0 && b[5] <= c.z1;
}

function press(t: Tailor, c: Crown, keep: (b: Slab) => boolean): void {
  const hair = hairOf(t);
  if (!hair) return;
  const P = CUT.hat.press;
  rebuild(
    hair,
    slabs(hair).map((b) => {
      if (keep(b)) return b;
      const cap = inside(b, c) ? c.y1 - P : c.y0;
      return [b[0], b[1], b[2], b[3], Math.min(b[4], cap), b[5]] as Slab;
    }),
  );
}

function ring(parent: THREE.Object3D, mat: THREE.Material, c: Crown, hole: Slab | null, name: string, r: number): void {
  const h = c.y1 - c.y0;
  const y = (c.y0 + c.y1) / 2;
  const box = (x0: number, x1: number, z0: number, z1: number) => {
    const edge = hole ? Math.min(r, CUT.hat.seam) : r;
    if (x1 - x0 > 0.004 && z1 - z0 > 0.004) put(parent, x1 - x0, h, z1 - z0, mat, (x0 + x1) / 2, y, (z0 + z1) / 2, name, Math.min(edge, (Math.min(x1 - x0, z1 - z0, h) - 0.002) / 2));
  };
  if (!hole) return box(c.x0, c.x1, c.z0, c.z1);
  const [hx0, , hz0, hx1, , hz1] = hole;
  box(c.x0, c.x1, hz1, c.z1);
  box(c.x0, c.x1, c.z0, hz0);
  box(c.x0, hx0, hz0, hz1);
  box(hx1, c.x1, hz0, hz1);
}

function head(t: Tailor, g: Garment): void {
  const H = one(t.joints.head, "body.head");
  if (!H) return;
  const K = CUT.hat;
  const piece = g.piece as "hat" | "beanie" | "cap";
  const cut = K[piece];
  if (!cut) return;
  const c = clothOf(t, g, cut.rough);
  const parent = t.joints.head;
  const top = H.y + H.h / 2;
  const hair = slabs(hairOf(t));
  const hairTop = Math.max(top, ...hair.map((b) => b[4]));
  const afro = hair.some((b) => b[0] < -(H.w / 2 + 0.03));
  const knot = hair.filter((b) => isKnot(b, top));
  const knotBox = knot.length ? ([Math.min(...knot.map((b) => b[0])), 0, Math.min(...knot.map((b) => b[2])), Math.max(...knot.map((b) => b[3])), 0, Math.max(...knot.map((b) => b[5]))] as Slab) : null;
  const tall = piece === "hat" ? K.hat.crown.h + K.hat.crown.top.h : piece === "beanie" ? K.beanie.h : K.cap.h + K.cap.button.h;
  const grow = piece === "hat" ? K.hat.crown.grow : piece === "beanie" ? K.beanie.grow : K.cap.grow;
  const band = top - (piece === "hat" ? K.hat.band : piece === "beanie" ? K.beanie.band : K.cap.band);
  const base = afro ? Math.min(band, hairTop - tall) : band;
  const around = afro ? [] : hair.filter((b) => b[1] < base && b[4] > base && b[1] <= top);
  const wide = Math.max(H.w, ...around.map((b) => 2 * Math.max(Math.abs(b[0]), Math.abs(b[3]))));
  const long = Math.max(H.d, ...around.map((b) => 2 * Math.max(Math.abs(b[2] - H.z), Math.abs(b[5] - H.z))));
  const cz = H.z;
  const w = wide + grow;
  const d = long + grow;
  const foot = afro ? { x: Math.max(...hair.map((b) => Math.max(Math.abs(b[0]), Math.abs(b[3])))), z0: Math.min(...hair.map((b) => b[2])), z1: Math.max(...hair.map((b) => b[5])) } : null;
  const crown = (y0: number, y1: number, narrow = 0, ahead = 0): Crown => ({ x0: -(w - narrow) / 2, x1: (w - narrow) / 2, z0: cz - (d - narrow) / 2 + ahead, z1: cz + (d - narrow) / 2 + ahead, y0, y1 });
  const hole = knotBox && !afro ? knotBox : null;
  if (piece === "hat") {
    const A = K.hat;
    const low = crown(base, base + A.crown.h);
    const high = crown(low.y1, low.y1 + A.crown.top.h, A.crown.top.narrow);
    ring(parent, c.main, low, hole, "body.hat", 0.012);
    ring(parent, c.main, high, hole, "body.hat", 0.01);
    ring(parent, c.deep, { ...crown(base + A.ribbon.lift, base + A.ribbon.lift + A.ribbon.h), x0: low.x0 - A.ribbon.grow / 2, x1: low.x1 + A.ribbon.grow / 2, z0: low.z0 - A.ribbon.grow / 2, z1: low.z1 + A.ribbon.grow / 2 }, hole, "body.hat", 0.004);
    const bz0 = Math.max(cz - (d + A.brim.grow) / 2, foot ? foot.z0 : -Infinity);
    const bz1 = Math.min(cz + (d + A.brim.grow) / 2 + A.brim.front, foot ? foot.z1 : Infinity);
    put(parent, Math.min(w + A.brim.grow, foot ? 2 * foot.x : Infinity), A.brim.h, bz1 - bz0, c.main, 0, base + A.brim.h / 2, (bz0 + bz1) / 2, "body.hat", 0.005);
    press(t, crown(base, high.y1, A.crown.top.narrow), (b) => !!hole && isKnot(b, top));
    return;
  }
  if (piece === "beanie") {
    const B = K.beanie;
    const body = crown(base, base + B.h);
    ring(parent, c.main, body, hole, "body.hat", 0.03);
    ring(parent, c.deep, { ...crown(base, base + B.cuff.h), x0: body.x0 - B.cuff.grow / 2, x1: body.x1 + B.cuff.grow / 2, z0: body.z0 - B.cuff.grow / 2, z1: body.z1 + B.cuff.grow / 2 }, hole, "body.hat", 0.012);
    const front = body.z1;
    for (let i = 0; i < B.rib.n; i++) {
      const x = body.x0 + ((body.x1 - body.x0) * (i + 0.5)) / B.rib.n;
      put(parent, B.rib.w, B.h - B.cuff.h - 0.03, B.rib.d, c.deep, x, base + B.cuff.h + (B.h - B.cuff.h - 0.03) / 2, face(front, B.rib.d, 0.001), "body.hat", 0.001, false);
    }
    press(t, body, (b) => !!hole && isKnot(b, top));
    return;
  }
  const C = K.cap;
  const body = crown(base, base + C.h, 0, C.ahead / 2);
  const split = body.z0 + (body.z1 - body.z0) * C.back;
  ring(parent, c.main, { ...body, z1: split + C.seam }, hole, "body.hat", 0.016);
  const run = body.z1 - split;
  const slope = put(parent, body.x1 - body.x0, C.h, run, c.main, 0, body.y1 - (C.h / 2) * Math.cos(C.tilt) - (run / 2) * Math.sin(C.tilt), (split + body.z1) / 2, "body.hat", 0.016);
  slope.rotation.x = C.tilt;
  const brim = put(parent, (body.x1 - body.x0) * C.brim.w, C.brim.h, C.brim.d, c.main, 0, base + C.brim.h / 2 - C.dip, body.z1 + C.brim.d / 2 - C.brim.under, "body.hat", 0.005);
  brim.rotation.x = C.brim.tilt;
  if (!hole) put(parent, C.button.s, C.button.h, C.button.s, c.deep, 0, body.y1 + C.button.h / 2 - 0.002, (body.z0 + split) / 2, "body.hat", 0.004, false);
  press(t, { ...body, y1: top + K.press }, (b) => !!hole && isKnot(b, top));
}

function eyes(t: Tailor, g: Garment): void {
  const H = one(t.joints.head, "body.head");
  const eyesM = meshes(t.joints.head, "body.eye.white").map(boxOf);
  if (!H || eyesM.length < 2) return;
  const G = CUT.glasses;
  const c = clothOf(t, g, 0.35);
  const parent = t.joints.head;
  const front = H.z + H.d / 2;
  const z = front + G.out;
  const lensM = g.piece === "sunglasses" ? metal(t, G.lens.color, G.lens.rough) : (() => {
    const m = t.mat(G.clear.color, 0.1);
    m.transparent = true;
    m.opacity = G.clear.opacity;
    t.materials.push(m);
    return m;
  })();
  const R = G.rim;
  for (const e of eyesM) {
    const w = e.w + R.pad * 2;
    const h = e.h + R.pad;
    put(parent, w - R.t, h - R.t, R.d / 2, lensM, e.x, e.y, z, "body.glasses", 0.002, false);
    put(parent, w, R.t, R.d, c.main, e.x, e.y + h / 2 - R.t / 2, z, "body.glasses", 0.002, false);
    put(parent, w, R.t, R.d, c.main, e.x, e.y - h / 2 + R.t / 2, z, "body.glasses", 0.002, false);
    for (const sx of [-1, 1]) put(parent, R.t, h, R.d, c.main, e.x + sx * (w / 2 - R.t / 2), e.y, z, "body.glasses", 0.002, false);
  }
  const ey = eyesM[0].y;
  put(parent, G.bridge.w, G.bridge.h, R.d, c.main, 0, ey + (eyesM[0].h + R.pad) / 2 - G.bridge.h, z, "body.glasses", 0.002, false);
  const T = G.temple;
  const len = z - (H.z - H.d / 2 + H.d / 2 - T.back) + 0.004;
  for (const sx of [-1, 1]) {
    const outer = Math.max(...eyesM.map((e) => Math.abs(e.x) + (e.w + R.pad * 2) / 2));
    put(parent, R.t, R.t, R.d, c.main, sx * (outer + R.t / 2), ey + (eyesM[0].h + R.pad) / 2 - R.t, z - R.d / 2, "body.glasses", 0.002, false);
    put(parent, T.w, T.h, len, c.main, sx * (H.w / 2 + T.w / 2 + 0.001), ey + (eyesM[0].h + R.pad) / 2 - R.t, z - len / 2, "body.glasses", 0.002, false);
  }
}

function scarf(t: Tailor, g: Garment): void {
  const chest = t.joints.chest;
  const C = one(chest, "body.chest");
  if (!C) return;
  const S = CUT.scarf;
  const c = clothOf(t, g, S.rough);
  const checked = g.pattern === "checked";
  const plain = checked ? clothOf(t, { ...g, pattern: "plain" }, S.rough).main : c.main;
  const top = C.y + C.h / 2;
  put(chest, S.ring.w, S.ring.h, S.ring.d, c.main, 0, top + S.ring.h / 2 - S.ring.drop, C.z, "body.scarf", 0.016);
  const front = C.z + C.d / 2;
  for (const [i, sx] of [1, -1].entries()) {
    const h = S.tail.h - i * S.tail.step;
    const y = top - S.ring.drop - h / 2;
    put(chest, S.tail.w, h, S.tail.d, checked ? plain : c.main, S.tail.x * sx, y, face(front, S.tail.d, 0.003 - i * 0.001), "body.scarf", 0.004, false);
    if (checked) put(chest, S.tail.w, S.tail.band, S.tail.d + 0.001, c.main, S.tail.x * sx, y - h / 2 + S.tail.fringe + S.tail.band / 2, face(front, S.tail.d + 0.001, 0.003 - i * 0.001), "body.scarf", 0.002, false);
    put(chest, S.tail.w, S.tail.fringe, S.tail.d + 0.001, c.deep, S.tail.x * sx, y - h / 2 + S.tail.fringe / 2, face(front, S.tail.d + 0.001, 0.003 - i * 0.001), "body.scarf", 0.002, false);
  }
}

function necklace(t: Tailor): void {
  const chest = t.joints.chest;
  const C = one(chest, "body.chest");
  if (!C) return;
  const N = CUT.necklace;
  const gold = metal(t, N.metal, 0.3);
  const top = C.y + C.h / 2;
  const front = C.z + C.d / 2;
  for (const sx of [-1, 1]) {
    const m = put(chest, N.chain.w, N.chain.h, N.chain.d, gold, sx * N.chain.x, top - N.chain.h / 2 + 0.004, face(front, N.chain.d, 0.002), "body.necklace", 0.001, false);
    m.rotation.z = sx * N.chain.tilt;
  }
  const p = put(chest, N.pendant.s, N.pendant.s, N.pendant.d, gold, 0, top - N.pendant.drop, face(front, N.pendant.d, 0.0028), "body.necklace", 0.002, false);
  p.rotation.z = Math.PI / 4;
}

function earrings(t: Tailor): void {
  const parent = t.joints.head;
  const ears = meshes(parent, "body.ear").map(boxOf);
  const E = CUT.earring;
  const gold = metal(t, E.metal, 0.3);
  for (const e of ears) {
    const y = e.y - e.h / 2 - E.drop / 2;
    put(parent, E.d, E.s, E.s, gold, e.x, y, e.z, "body.earring", 0.003, false);
    put(parent, E.hang.w, E.hang.h, E.hang.w, gold, e.x, y - E.s / 2 - E.hang.h / 2, e.z, "body.earring", 0.002, false);
  }
}

function watch(t: Tailor): void {
  const fa = t.joints["forearm.L"];
  const fore = one(fa, "body.forearm");
  const cuff = one(fa, "body.cuff");
  const ref = cuff ?? fore;
  if (!fore || !ref) return;
  const W = CUT.watch;
  const strap = metal(t, W.strap, 0.7);
  const steel = metal(t, W.steel, 0.25);
  const dial = metal(t, W.dial, 0.2);
  const y = Math.max(fore.y - fore.h / 2 + W.wrist, cuff ? cuff.y + cuff.h / 2 + W.band.h / 2 + W.clear : -Infinity);
  const bw = Math.max(fore.w, ref.w) + W.band.grow;
  const bd = Math.max(fore.d, ref.d) + W.band.grow;
  put(fa, bw, W.band.h, bd, strap, fore.x, y, fore.z, "body.watch", 0.004);
  const out = fore.x + bw / 2;
  put(fa, W.face.d, W.face.s, W.face.s, steel, out + W.face.d / 2 - 0.001, y, fore.z, "body.watch", 0.003, false);
  put(fa, 0.002, W.glass.s, W.glass.s, dial, out + W.face.d - 0.0005, y, fore.z, "body.watch", 0.001, false);
}

function backpack(t: Tailor, g: Garment): void {
  const chest = t.joints.chest;
  const C = one(chest, "body.chest");
  if (!C) return;
  const P = CUT.backpack;
  const c = clothOf(t, g, P.rough);
  const back = C.z - C.d / 2;
  const top = C.y + C.h / 2;
  const y = top - P.drop - P.h / 2;
  put(chest, P.w, P.h, P.d, c.main, 0, y, back - P.gap - P.d / 2, "body.backpack", 0.018);
  put(chest, P.pocket.w, P.pocket.h, P.pocket.d, c.deep, 0, y - P.h / 2 + P.pocket.h / 2 + 0.02, back - P.gap - P.d - P.pocket.d / 2 + 0.003, "body.backpack", 0.008);
  const front = C.z + C.d / 2;
  for (const sx of [-1, 1]) {
    put(chest, P.strap.w, C.h - 0.02, P.strap.d, c.deep, sx * P.strap.x, C.y - 0.01, face(front, P.strap.d, 0.0025), "body.backpack", 0.002, false);
    put(chest, P.strap.w, P.strap.d, C.d + P.strap.d * 2, c.deep, sx * P.strap.x, top + P.strap.d / 2 - 0.001, C.z, "body.backpack", 0.002, false);
  }
}

type Span = { y0: number; y1: number; x: number };

function headphones(t: Tailor, g: Garment): void {
  const parent = t.joints.head;
  const H = one(parent, "body.head");
  const ears = meshes(parent, "body.ear").map(boxOf);
  if (!H || !ears.length) return;
  const K = CUT.headphones;
  const B = K.band;
  const c = clothOf(t, g, K.rough);
  const top = H.y + H.h / 2;
  const hair = slabs(hairOf(t));
  const hats = meshes(parent, "body.hat").map((m) => {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    m.updateMatrix();
    return m.geometry.boundingBox!.clone().applyMatrix4(m.matrix);
  });
  const solid: Slab[] = [[H.x - H.w / 2, H.y - H.h / 2, H.z - H.d / 2, H.x + H.w / 2, top, H.z + H.d / 2], ...hair, ...hats.map((b) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z] as Slab)];
  const ey = ears[0].y;
  const ez = ears[0].z;
  const knot = hair.filter((b) => isKnot(b, top));
  const front = knot.length ? Math.max(...knot.map((b) => b[5])) : -Infinity;
  const zb = knot.some((b) => b[2] < ez + B.w / 2 && b[5] > ez - B.w / 2) ? front + B.w / 2 + B.clear : ez;
  const across = solid.filter((b) => b[2] < zb + B.w / 2 && b[5] > zb - B.w / 2);
  const crown = Math.max(...across.map((b) => b[4]));
  const at = (b: Slab) => b[1] <= ey + K.cup.h / 2 && b[4] >= ey - K.cup.h / 2 && b[2] <= ez + K.cup.d / 2 && b[5] >= ez - K.cup.d / 2;
  const side = Math.max(...ears.map((e) => Math.abs(e.x) + e.w / 2), ...solid.filter(at).map((b) => Math.max(Math.abs(b[0]), Math.abs(b[3]))));
  const x = side + K.cup.gap + K.cup.w / 2;
  const low = ey + K.cup.h / 2;
  const cuts = [...new Set([low, crown, ...across.flatMap((b) => [b[1], b[4]]).filter((y) => y > low && y < crown)])].sort((p, q) => q - p);
  const spans: Span[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [y1, y0] = [cuts[i], cuts[i + 1]];
    const wide = Math.max(H.w / 2, ...across.filter((b) => b[1] < y1 && b[4] > y0).map((b) => Math.max(Math.abs(b[0]), Math.abs(b[3]))));
    const last = spans[spans.length - 1];
    if (last && Math.abs(last.x - wide) < B.merge) [last.y0, last.x] = [y0, Math.max(last.x, wide)];
    else spans.push({ y0, y1, x: wide });
  }
  for (const sx of [-1, 1]) {
    put(parent, K.cup.w, K.cup.h, K.cup.d, c.main, sx * x, ey, ez, "body.headphones", 0.014);
    put(parent, K.pad, K.cup.h - 0.016, K.cup.d - 0.016, c.deep, sx * (x - K.cup.w / 2 - K.pad / 2 + 0.002), ey, ez, "body.headphones", 0.004, false);
    spans.forEach((sp, i) => {
      put(parent, B.h, sp.y1 - sp.y0 + (i === 0 ? B.h : 0), B.w, c.deep, sx * (sp.x + B.h / 2), (sp.y0 + sp.y1 + (i === 0 ? B.h : 0)) / 2, zb, "body.headphones.band", 0.004);
      const next = spans[i + 1];
      if (!next) return;
      const [x0, x1] = [Math.min(sp.x, next.x), Math.max(sp.x, next.x) + B.h];
      const y = next.x > sp.x ? sp.y0 + B.h / 2 : sp.y0 - B.h / 2;
      put(parent, x1 - x0, B.h, B.w, c.deep, sx * (x0 + x1) / 2, y, zb, "body.headphones.band", 0.004);
    });
  }
  const span = spans[0]?.x ?? H.w / 2;
  put(parent, 2 * (span + B.h), B.h, B.w, c.deep, 0, crown + B.h / 2, zb, "body.headphones.band", 0.004);
}

export function wearExtras(t: Tailor, D: Dress): void {
  if (D.head) head(t, D.head);
  if (D.eyes) eyes(t, D.eyes);
  for (const x of D.extras) {
    if (x.piece === "scarf") scarf(t, x);
    if (x.piece === "necklace") necklace(t);
    if (x.piece === "earrings") earrings(t);
    if (x.piece === "watch") watch(t);
    if (x.piece === "backpack") backpack(t, x);
  }
  const phones = D.extras.find((x) => x.piece === "headphones");
  if (phones) headphones(t, phones);
}

