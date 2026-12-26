import * as THREE from "three";
import { G, mat } from "../../../items/kit";
import { TONES } from "../../../scene/theme";
import { BALL_TEX, COLORS, CUE, REST, TABLE } from "./rules";
import { Parts, facet, hull, prism } from "./shape";

const T = TONES.gear;
const R = TABLE.ball;
const { w: W, h: H } = TABLE;

export const tableToScene = (x: number, y: number): THREE.Vector3 => new THREE.Vector3(x - W / 2, 0, y - H / 2);

export type Pocket = { id: number; x: number; y: number; corner: boolean };

export function pockets(): Pocket[] {
  const [cdx, cdy] = TABLE.cornerDrop;
  const [, sdy] = TABLE.sideDrop;
  return [
    { id: 1, x: -cdx, y: -cdx, corner: true },
    { id: 2, x: W / 2, y: -sdy, corner: false },
    { id: 3, x: W + cdx, y: -cdx, corner: true },
    { id: 4, x: -cdx, y: H + cdx, corner: true },
    { id: 5, x: W / 2, y: H + sdy, corner: false },
    { id: 6, x: W + cdx, y: H + cdx, corner: true },
  ].map((p) => ({ ...p, cdy }));
}

type Seg = { a: [number, number]; b: [number, number]; ja: [number, number]; jb: [number, number]; out: [number, number] };

export function cushions(): Seg[] {
  const c = TABLE.cornerMouth / Math.SQRT2;
  const s = TABLE.sideMouth / 2;
  const [cjx, cjy] = TABLE.cornerJaw;
  const [sjx, sjy] = TABLE.sideJaw;
  const k = TABLE.cushion;
  const cj = (dx: number) => (dx * k) / cjy;
  const sj = (dx: number) => (dx * k) / sjy;
  const out: Seg[] = [];
  for (const [y, oy] of [
    [0, -1],
    [H, 1],
  ] as const) {
    out.push({ a: [c, y], b: [W / 2 - s, y], ja: [-cj(cjx), oy * k], jb: [sj(sjx), oy * k], out: [0, oy] });
    out.push({ a: [W / 2 + s, y], b: [W - c, y], ja: [-sj(sjx), oy * k], jb: [cj(cjx), oy * k], out: [0, oy] });
  }
  for (const [x, ox] of [
    [0, -1],
    [W, 1],
  ] as const)
    out.push({ a: [x, c], b: [x, H - c], ja: [ox * k, -cj(cjx)], jb: [ox * k, cj(cjx)], out: [ox, 0] });
  return out;
}

function cushionGeo(s: Seg): THREE.BufferGeometry {
  const v = (x: number, y: number, h: number) => tableToScene(x, y).setY(h);
  const a = s.a;
  const b = s.b;
  const ba: [number, number] = [a[0] + s.ja[0], a[1] + s.ja[1]];
  const bb: [number, number] = [b[0] + s.jb[0], b[1] + s.jb[1]];
  const bottom = [v(a[0], a[1], 0), v(b[0], b[1], 0), v(bb[0], bb[1], 0), v(ba[0], ba[1], 0)];
  const top = [v(a[0], a[1], TABLE.nose), v(b[0], b[1], TABLE.nose), v(bb[0], bb[1], TABLE.cushionTop), v(ba[0], ba[1], TABLE.cushionTop)];
  return hull(bottom, top);
}

function railContour(): THREE.Vector2[] {
  const k = TABLE.cushion;
  const pts: THREE.Vector2[] = [];
  const P = pockets();
  const at = (id: number) => P.find((p) => p.id === id)!;
  const around = (id: number, from: number, to: number) => {
    const p = at(id);
    const r = (p.corner ? TABLE.cornerDrop : TABLE.sideDrop)[1];
    const steps = 6;
    let span = to - from;
    while (span <= 0) span += Math.PI * 2;
    for (let i = 0; i <= steps; i++) {
      const a = from + (span * i) / steps;
      pts.push(new THREE.Vector2(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r));
    }
  };
  const cross = (id: number, line: "x" | "y", v: number, sign: number): number => {
    const p = at(id);
    const r = (p.corner ? TABLE.cornerDrop : TABLE.sideDrop)[1];
    const d = line === "y" ? v - p.y : v - p.x;
    const h = Math.sqrt(Math.max(0, r * r - d * d));
    return line === "y" ? Math.atan2(d, sign * h) : Math.atan2(sign * h, d);
  };
  around(1, cross(1, "x", -k, 1), cross(1, "y", -k, 1));
  around(2, cross(2, "y", -k, -1), cross(2, "y", -k, 1));
  around(3, cross(3, "y", -k, -1), cross(3, "x", W + k, 1));
  around(6, cross(6, "x", W + k, -1), cross(6, "y", H + k, -1));
  around(5, cross(5, "y", H + k, 1), cross(5, "y", H + k, -1));
  around(4, cross(4, "y", H + k, 1), cross(4, "x", -k, -1));
  return pts;
}

function railGeo(depth: number): THREE.BufferGeometry {
  const k = TABLE.cushion;
  const rail = TABLE.rail;
  const outer = new THREE.Shape();
  const o = (x: number, y: number) => new THREE.Vector2(x - W / 2, -(y - H / 2));
  const corners = [o(-k - rail, -k - rail), o(W + k + rail, -k - rail), o(W + k + rail, H + k + rail), o(-k - rail, H + k + rail)];
  outer.setFromPoints(corners);
  const hole = new THREE.Path(railContour().map((p) => o(p.x, p.y)));
  outer.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(outer, { depth, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -0.004, 0);
  return g;
}

function splitGroups(g: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.getAttribute("position") as THREE.BufferAttribute;
  const nrm = src.getAttribute("normal") as THREE.BufferAttribute;
  const groups = src.groups.length ? src.groups : [{ start: 0, count: pos.count, materialIndex: 0 }];
  const out: THREE.BufferGeometry[] = [];
  for (const mi of [0, 1]) {
    const p: number[] = [];
    const n: number[] = [];
    for (const gr of groups.filter((x) => (x.materialIndex ?? 0) === mi))
      for (let i = gr.start; i < gr.start + gr.count; i++) {
        p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        n.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      }
    const b = new THREE.BufferGeometry();
    b.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    b.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
    out.push(b);
  }
  return out;
}

export function buildTable(): THREE.Group {
  const felt = mat(T.felt, { rough: 0.85 });
  const feltDeep = mat(T.feltDeep, { rough: 0.85 });
  const wood = mat(T.mahogany, { rough: 0.38 });
  const woodDeep = mat(T.mahoganyDeep, { rough: 0.42 });
  const pearl = mat(T.pearl, { rough: 0.3 });
  const black = mat(COLORS.pocket, { rough: 0.9 });
  const leather = mat(COLORS.leather, { rough: 0.6 });
  const parts = new Parts();
  const k = TABLE.cushion;
  const rail = TABLE.rail;
  parts.add(G.bev(W + 2 * k, 0.03, H + 2 * k, 0.003), felt, [0, -0.015, 0]);
  for (const s of cushions()) parts.add(cushionGeo(s), feltDeep);
  const outerW = W + 2 * (k + rail);
  const outerH = H + 2 * (k + rail);
  const railH = TABLE.railTop + 0.06;
  const [caps, sides] = splitGroups(railGeo(railH));
  parts.add(caps, wood, [0, TABLE.railTop - railH, 0]);
  parts.add(sides, leather, [0, TABLE.railTop - railH, 0]);
  parts.add(G.bev(outerW - 0.03, TABLE.apron, outerH - 0.03, 0.012), woodDeep, [0, -0.06 - TABLE.apron / 2, 0]);
  const legH = TABLE.height - TABLE.apron - 0.06;
  for (const xs of [-1, 1])
    for (const zs of [-1, 1]) {
      const at: [number, number, number] = [xs * (W / 2 - 0.12), -0.06 - TABLE.apron - legH / 2, zs * (H / 2 - 0.02)];
      parts.add(G.bev(TABLE.leg, legH, TABLE.leg, 0.01), woodDeep, at);
      parts.add(G.bev(TABLE.leg * 1.3, 0.05, TABLE.leg * 1.3, 0.008), woodDeep, [at[0], -TABLE.height + 0.025, at[2]]);
    }
  const diamond = facet(new THREE.CylinderGeometry(TABLE.diamond, TABLE.diamond, 0.002, 4));
  const railMid = k + rail / 2;
  for (const i of [1, 2, 3, 5, 6, 7]) for (const zs of [-1, 1]) parts.add(diamond, pearl, [-W / 2 + (i * W) / 8, TABLE.railTop + 0.001, zs * (H / 2 + railMid)]);
  for (const i of [1, 2, 3]) for (const xs of [-1, 1]) parts.add(diamond, pearl, [xs * (W / 2 + railMid), TABLE.railTop + 0.001, -H / 2 + (i * H) / 4]);
  for (const p of pockets()) {
    const at = tableToScene(p.x, p.y);
    const r = (p.corner ? TABLE.cornerDrop : TABLE.sideDrop)[1];
    parts.add(prism(8, r, r, 0.001), black, [at.x, 0.0008, at.z]);
    parts.add(prism(8, r, r * 0.8, 0.12), black, [at.x, -0.06, at.z]);
  }
  const spot = facet(new THREE.CylinderGeometry(TABLE.spot, TABLE.spot, 0.0006, 8));
  for (const x of [W / 4, (3 * W) / 4]) parts.add(spot, pearl, [x - W / 2, 0.0004, 0]);
  return parts.build("pool.table");
}

export function buildLamp(): THREE.Group {
  const parts = new Parts();
  parts.add(G.bev(1.5, 0.1, 0.34, 0.012), mat(COLORS.shade, { rough: 0.5 }), [0, 1.05, 0]);
  parts.add(G.box(1.44, 0.005, 0.28), mat(COLORS.lamp, { rough: 0.4, glow: 1.6 }), [0, 0.998, 0]);
  for (const xs of [-1, 1]) parts.add(G.box(0.01, 1.2, 0.01), mat(T.chrome, { rough: 0.3, metal: 0.8 }), [xs * 0.6, 1.7, 0]);
  return parts.build("pool.lamp", { cast: false, receive: false });
}

export function ballColor(id: number): string {
  return id === 0 ? T.pearl : T.balls[(id - 1) % T.balls.length];
}

export function ballAtlas(): THREE.CanvasTexture {
  const { w, h } = BALL_TEX;
  const canvas = document.createElement("canvas");
  canvas.width = w * 4;
  canvas.height = h * 4;
  const g = canvas.getContext("2d");
  if (g)
    for (let id = 0; id < 16; id++) {
      const ox = (id % 4) * w;
      const oy = Math.floor(id / 4) * h;
      const stripe = id >= 9;
      g.fillStyle = stripe || id === 0 ? T.pearl : ballColor(id);
      g.fillRect(ox, oy, w, h);
      if (stripe) {
        g.fillStyle = ballColor(id);
        g.fillRect(ox, oy + h * BALL_TEX.band[0], w, h * (BALL_TEX.band[1] - BALL_TEX.band[0]));
      }
      if (id === 0) continue;
      for (const u of [0.25, 0.75]) {
        g.save();
        g.translate(ox + u * w, oy + h / 2);
        g.beginPath();
        g.arc(0, 0, h * BALL_TEX.circle, 0, Math.PI * 2);
        g.fillStyle = T.pearl;
        g.fill();
        g.fillStyle = "#15151c";
        g.font = `bold ${Math.round(h * BALL_TEX.font)}px Inter, system-ui, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(String(id), 0, h * 0.012);
        g.restore();
      }
    }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function ballMaterial(atlas: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.16, metalness: 0 });
  m.name = "[pool.balls]";
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 atlas;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vMapUv * 0.25 + atlas;\n#endif");
  };
  m.customProgramCacheKey = () => "pool.balls.atlas";
  return m;
}

export function buildBalls(atlas: THREE.Texture, material = ballMaterial(atlas)): THREE.InstancedMesh {
  const geo = new THREE.SphereGeometry(R, 32, 20);
  const offsets = new Float32Array(32);
  for (let id = 0; id < 16; id++) {
    offsets[id * 2] = (id % 4) * 0.25;
    offsets[id * 2 + 1] = 0.75 - Math.floor(id / 4) * 0.25;
  }
  geo.setAttribute("atlas", new THREE.InstancedBufferAttribute(offsets, 2));
  geo.name = "pool.ball";
  const mesh = new THREE.InstancedMesh(geo, material, 16);
  mesh.name = "ball.pool";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function cueMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 });
  m.name = "[pool.cue]";
  return m;
}

export function buildCue(tint: string, material: THREE.Material): THREE.Group {
  const C = CUE;
  const parts = new Parts();
  const sides = C.sides;
  let z = 0;
  const seg = (len: number, d0: number, d1: number, color: string) => {
    const g = prism(sides, d0 / 2, d1 / 2, len);
    g.rotateX(-Math.PI / 2);
    parts.add(g, material, [0, 0, -(z + len / 2)], [0, 0, 0], color);
    z += len;
  };
  seg(0.0025, C.tip * 0.98, C.tip, COLORS.chalk);
  seg(C.tipLen - 0.0025, C.tip, C.tip, COLORS.leather);
  seg(C.ferrule, C.tip, C.tip * 1.01, T.white);
  seg(C.straight, C.tip * 1.01, C.tip * 1.05, T.maple);
  seg(C.shaft - C.straight - C.ferrule - C.tipLen, C.tip * 1.05, C.joint, T.maple);
  seg(0.018, C.collar, C.collar, T.chrome);
  const forearmStart = z;
  seg(C.forearm, C.joint * 1.02, C.forearmEnd, T.ebony);
  seg(0.012, C.forearmEnd + 0.001, C.forearmEnd + 0.001, T.chrome);
  seg(C.wrap, C.wrapD, C.wrapD + 0.001, tint);
  seg(0.012, C.wrapD + 0.0012, C.wrapD + 0.0012, T.chrome);
  seg(C.length - z - C.bumper, C.wrapD + 0.001, C.butt, T.ebony);
  seg(C.bumper, C.butt * 0.96, C.butt * 0.9, T.black);
  const len = 0.17;
  const r0 = C.joint / 2;
  const r1 = C.forearmEnd / 2;
  const radiusAt = (d: number) => r0 + ((r1 - r0) * d) / C.forearm;
  for (let i = 0; i < C.points; i++) {
    const a = (i / C.points) * Math.PI * 2;
    const face = Math.cos(Math.PI / sides);
    const along = (d: number, side: number, lift: number) => {
      const r = radiusAt(d) * face + lift;
      const t = a + side;
      return new THREE.Vector3(Math.cos(t) * r, Math.sin(t) * r, -(forearmStart + d));
    };
    const half = 0.39;
    const bottom = [along(len, -half, 0.0003), along(len, half, 0.0003), along(0.02, 0, 0.0003)];
    const top = [along(len, -half, 0.0011), along(len, half, 0.0011), along(0.02, 0, 0.0011)];
    parts.add(hull(bottom, top), material, [0, 0, 0], [0, 0, 0], T.maple);
  }
  const g = parts.build("pool.cue", { cast: true, receive: true });
  return g;
}

export function buildRest(material: THREE.Material): THREE.Group {
  const parts = new Parts();
  const len = REST.length;
  const shaft = prism(8, 0.0115, 0.0135, len);
  shaft.rotateX(-Math.PI / 2);
  parts.add(shaft, material, [0, 0, -len / 2], [0, 0, 0], T.ebony);
  const [w, h, d] = REST.head3;
  parts.add(G.bev(w, h, d, 0.003), material, [0, h / 2 - 0.012, 0.01], [0, 0, 0], T.chrome);
  for (const k of [-1, 0, 1]) parts.add(G.box(0.012, 0.016, d * 1.1), material, [k * 0.035, h - 0.006, 0.01], [0, 0, 0], COLORS.pocket);
  return parts.build("pool.rest", { cast: true, receive: true });
}
