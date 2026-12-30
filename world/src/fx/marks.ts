import * as THREE from "three";
import { worldJoint, type Mark, type Solved } from "../anim/frame";
import { ISO, SCREEN_UP } from "../scene/camera";
import { boxHaloMaterial } from "./glow";
import { pixelText } from "./glyph";
import { DOZE, MARK_COLORS, MARK_GLYPHS, MARK_MOTION, MARK_PLATE, MARK_SIZE, MARK_TALK, MARK_TONE, type Bitmap } from "./mark-rules";
import { setGeometry } from "../scene/geometry";

export { DOZE, MARK_COLORS, MARK_GLYPHS, MARK_MOTION, MARK_PLATE, MARK_SIZE } from "./mark-rules";

export type MarkView = { quaternion: THREE.Quaternion; perPx: number };

export const DEFAULT_VIEW: MarkView = { quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(ISO, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))), perPx: 14 / 1440 };

export type MarkOptions = { reducedMotion?: boolean };

export function markScale(perPx: number): number {
  return Math.max(MARK_SIZE.world, MARK_SIZE.minPx * perPx);
}

const SQRT2 = Math.SQRT2;

function tone(hex: string): THREE.Color {
  return new THREE.Color(hex);
}

function mix(a: THREE.Color, b: THREE.Color, t: number): THREE.Color {
  return a.clone().convertLinearToSRGB().lerp(b.clone().convertLinearToSRGB(), Math.max(0, Math.min(1, t))).convertSRGBToLinear();
}

type Range = { from: number; to: number };

class Sheet {
  pos: number[] = [];
  col: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  vertex(x: number, y: number, c: THREE.Color, a: number): void {
    this.pos.push(x, y, 0);
    this.col.push(c.r, c.g, c.b, a);
  }

  quad(x0: number, y0: number, x1: number, y1: number, top: THREE.Color, bottom: THREE.Color = top, a = 1): Range {
    const from = this.count;
    this.vertex(x0, y0, bottom, a);
    this.vertex(x1, y0, bottom, a);
    this.vertex(x1, y1, top, a);
    this.vertex(x0, y0, bottom, a);
    this.vertex(x1, y1, top, a);
    this.vertex(x0, y1, top, a);
    return { from, to: this.count };
  }

  fan(pts: [number, number][], color: (y: number) => THREE.Color, a = 1): void {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      this.vertex(cx, cy, color(cy), a);
      this.vertex(p[0], p[1], color(p[1]), a);
      this.vertex(q[0], q[1], color(q[1]), a);
    }
  }

  ring(outer: [number, number][], inner: [number, number][], color: (i: number) => THREE.Color, a = 1): void {
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      const c = color(i);
      this.vertex(outer[i][0], outer[i][1], c, a);
      this.vertex(outer[j][0], outer[j][1], c, a);
      this.vertex(inner[j][0], inner[j][1], c, a);
      this.vertex(outer[i][0], outer[i][1], c, a);
      this.vertex(inner[j][0], inner[j][1], c, a);
      this.vertex(inner[i][0], inner[i][1], c, a);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 4));
    return g;
  }
}

export function chamferedRect(halfW: number, halfH: number, chamfer: number): [number, number][] {
  const w = halfW;
  const h = halfH;
  const c = chamfer;
  return [
    [-w + c, -h],
    [w - c, -h],
    [w, -h + c],
    [w, h - c],
    [w - c, h],
    [-w + c, h],
    [-w, h - c],
    [-w, -h + c],
  ];
}

export function facetHex(accent: string, i: number): string {
  return `#${facet(tone(accent), i).getHexString()}`;
}

export function faceHexes(accent: string): { top: string; bottom: string; inset: string[] } {
  const p = palette(accent);
  const inset = NORMALS.map(([x, y]) => {
    const d = x * LIGHT.x + y * LIGHT.y;
    return `#${(d >= 0 ? tone(MARK_COLORS.plate) : mix(p.faceTop, p.rim, -d * MARK_TONE.inset)).getHexString()}`;
  });
  return { top: `#${p.faceTop.getHexString()}`, bottom: `#${p.faceBottom.getHexString()}`, inset };
}

function octagon(half: number, chamfer: number): [number, number][] {
  return chamferedRect(half, half, chamfer);
}

const NORMALS: [number, number][] = [
  [0, -1],
  [SQRT2 / 2, -SQRT2 / 2],
  [1, 0],
  [SQRT2 / 2, SQRT2 / 2],
  [0, 1],
  [-SQRT2 / 2, SQRT2 / 2],
  [-1, 0],
  [-SQRT2 / 2, -SQRT2 / 2],
];

const LIGHT = new THREE.Vector2(...MARK_TONE.light).normalize();

function facet(accent: THREE.Color, i: number): THREE.Color {
  const d = NORMALS[i][0] * LIGHT.x + NORMALS[i][1] * LIGHT.y;
  return d >= 0 ? mix(accent, tone(MARK_COLORS.light), d * MARK_TONE.lift) : mix(accent, tone(MARK_COLORS.plate), -d * MARK_TONE.deep);
}

type Palette = { rim: THREE.Color; ink: THREE.Color; inkTop: THREE.Color; dim: THREE.Color; shine: THREE.Color; metal: THREE.Color; faceTop: THREE.Color; faceBottom: THREE.Color };

function palette(accent: string, alert = false): Palette {
  const a = tone(accent);
  const light = tone(MARK_COLORS.light);
  const plate = tone(MARK_COLORS.plate);
  if (alert) {
    const ink = tone(MARK_COLORS.shine);
    return { rim: mix(a, light, MARK_TONE.alertFace), ink, inkTop: ink, dim: mix(ink, a, MARK_TONE.dim), shine: ink, metal: tone(MARK_COLORS.metal), faceTop: mix(a, light, MARK_TONE.alertFace), faceBottom: mix(a, plate, MARK_TONE.deep) };
  }
  return {
    rim: a,
    ink: a,
    inkTop: mix(a, light, MARK_TONE.inkTop),
    dim: mix(a, plate, MARK_TONE.dim),
    shine: mix(a, light, MARK_TONE.lift * 1.5),
    metal: tone(MARK_COLORS.metal),
    faceTop: mix(tone(MARK_COLORS.face), a, MARK_TONE.faceTop),
    faceBottom: plate,
  };
}

type Tail = "speech" | "thought";

function plate(sheet: Sheet, p: Palette, tail: Tail): number {
  const P = MARK_PLATE;
  const k = P.keyline;
  const key = tone(MARK_COLORS.plate);
  const grow = (d: number) => d * (2 - SQRT2);
  const outer = octagon(P.half + k, P.chamfer + grow(k));
  const edge = octagon(P.half, P.chamfer);
  const inner = octagon(P.half - P.rim, Math.max(0, P.chamfer - grow(P.rim)));
  sheet.ring(outer, edge, () => key, MARK_TONE.keyline);
  let depth = P.half + k;
  if (tail === "speech") {
    let y = -P.half;
    for (const s of P.tail) {
      sheet.quad(-s.w / 2 - k, y - s.h - k, s.w / 2 + k, y - k, key, key, MARK_TONE.keyline);
      y -= s.h;
    }
    depth = -y + k;
  } else {
    let y = -P.half - k;
    for (const b of P.bubbles) {
      y -= b.gap + k;
      sheet.quad(b.x - b.size / 2 - k, y - b.size - k, b.x + b.size / 2 + k, y + k, key, key, MARK_TONE.keyline);
      y -= b.size + k;
    }
    depth = -y;
  }
  sheet.ring(edge, inner, (i) => facet(p.rim, i));
  const base = facet(p.rim, 0);
  if (tail === "speech") {
    let y = -P.half;
    for (const s of P.tail) {
      sheet.quad(-s.w / 2, y - s.h, s.w / 2, y + P.rim / 2, base);
      y -= s.h;
    }
  } else {
    let y = -P.half - k;
    for (const b of P.bubbles) {
      y -= b.gap + k;
      sheet.quad(b.x - b.size / 2, y - b.size, b.x + b.size / 2, y, facet(p.rim, 4), base);
      y -= b.size + k;
    }
  }
  const hf = P.half - P.rim;
  const core = octagon(hf - P.inset, Math.max(0, P.chamfer - grow(P.rim + P.inset)));
  sheet.ring(inner, core, (i) => {
    const d = NORMALS[i][0] * LIGHT.x + NORMALS[i][1] * LIGHT.y;
    return d >= 0 ? tone(MARK_COLORS.plate) : mix(p.faceTop, p.rim, -d * MARK_TONE.inset);
  });
  sheet.fan(core, (y) => mix(p.faceBottom, p.faceTop, (y + hf) / (2 * hf)));
  return depth;
}

type Cells = Map<string, Range[]>;

function glyph(sheet: Sheet, bitmap: Bitmap, p: Palette, tags: (row: number, col: number) => string | null = () => null, cell = MARK_PLATE.cell): Cells {
  const out: Cells = new Map();
  const rows = bitmap.length;
  const cols = Math.max(0, ...bitmap.map((r) => r.length));
  const x0 = (-cols * cell) / 2;
  const y0 = (rows * cell) / 2;
  const span = rows * cell;
  const at = (y: number) => mix(p.ink, p.inkTop, (y + span / 2) / span);
  bitmap.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      const ch = row[c];
      if (ch === ".") {
        c++;
        continue;
      }
      const tag = tags(r, c);
      let e = c + 1;
      if (tag === null) while (e < row.length && row[e] === ch && tags(r, e) === null) e++;
      const xa = x0 + c * cell;
      const xb = x0 + e * cell;
      const yt = y0 - r * cell;
      const yb = yt - cell;
      const range = ch === "+" ? sheet.quad(xa, yb, xb, yt, p.shine) : ch === "o" ? sheet.quad(xa, yb, xb, yt, p.dim) : ch === "m" ? sheet.quad(xa, yb, xb, yt, p.metal) : sheet.quad(xa, yb, xb, yt, at(yt), at(yb));
      if (tag !== null) out.set(tag, [...(out.get(tag) ?? []), range]);
      c = e;
    }
  });
  return out;
}

function material(opacity = 1): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  m.userData.baseOpacity = opacity;
  return m;
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, name: string): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.name = name;
  o.castShadow = false;
  o.receiveShadow = false;
  o.frustumCulled = false;
  return o;
}

function setAlpha(geo: THREE.BufferGeometry, ranges: Range[] | undefined, a: number): void {
  if (!ranges) return;
  const col = geo.getAttribute("color") as THREE.BufferAttribute;
  for (const r of ranges) for (let i = r.from; i < r.to; i++) col.setW(i, a);
  col.needsUpdate = true;
}

function setColor(geo: THREE.BufferGeometry, ranges: Range[] | undefined, c: THREE.Color): void {
  if (!ranges) return;
  const col = geo.getAttribute("color") as THREE.BufferAttribute;
  for (const r of ranges) for (let i = r.from; i < r.to; i++) col.setXYZ(i, c.r, c.g, c.b);
  col.needsUpdate = true;
}

type Built = { group: THREE.Group; width: number; depth: number; top?: number; update(m: Mark, time: number): void };

type Ctx = { still: boolean };

function badge(name: string, accent: string, bitmap: Bitmap, tags?: (row: number, col: number) => string | null, tail: Tail = "speech", alert = false) {
  const group = new THREE.Group();
  group.name = `fx.mark.${name}`;
  const p = palette(accent, alert);
  const sheet = new Sheet();
  const depth = plate(sheet, p, tail);
  const cells = glyph(sheet, bitmap, p, tags);
  const geo = sheet.geometry();
  const body = mesh(geo, material(), "fx.mark.plate");
  group.add(body);
  return { group, body, geo, cells, depth, p };
}

const beat = (time: number, ctx: Ctx) => (ctx.still ? 0 : time / MARK_MOTION.beat);

function think(ctx: Ctx): Built {
  const bitmap = MARK_GLYPHS.think;
  const { group, geo, cells, depth, p } = badge("think", MARK_COLORS.think, bitmap, (_r, c) => `dot${Math.floor(c / 3)}`, "thought");
  let lit = -2;
  return {
    group,
    width: 1,
    depth,
    update(_m, time) {
      const count = ctx.still ? 3 : Math.min(3, 1 + (Math.floor(beat(time, ctx) * 3) % 4));
      if (count === lit) return;
      lit = count;
      for (let i = 0; i < 3; i++) setColor(geo, cells.get(`dot${i}`), i < count ? p.ink : p.dim);
    },
  };
}

function talk(ctx: Ctx): Built {
  const { group, geo, cells, depth } = badge("talk", MARK_COLORS.talk, MARK_GLYPHS.talk, (r, c) => (r === MARK_TALK.line ? `c${c}` : null));
  let shown = -1;
  return {
    group,
    width: 1,
    depth,
    update(_m, time) {
      const span = MARK_TALK.to - MARK_TALK.from + 2;
      const n = ctx.still ? MARK_TALK.to : Math.min(MARK_TALK.to, MARK_TALK.from + (Math.floor(beat(time, ctx) * span) % span));
      if (n === shown) return;
      shown = n;
      for (let c = 0; c < MARK_TALK.to; c++) setAlpha(geo, cells.get(`c${c}`), c < n ? 1 : 0);
    },
  };
}

function queue(): Built {
  const group = new THREE.Group();
  group.name = "fx.mark.queue";
  const p = palette(MARK_COLORS.queue);
  const m = material();
  const body = mesh(new THREE.BufferGeometry(), m, "fx.mark.plate");
  group.add(body);
  let shown = -1;
  let depth = 0;
  const draw = (n: number) => {
    const sheet = new Sheet();
    depth = plate(sheet, p, "speech");
    glyph(sheet, pixelText(String(n)), p);
    body.geometry.dispose();
    setGeometry(body, sheet.geometry());
  };
  draw(1);
  shown = 1;
  return {
    group,
    width: 1,
    get depth() {
      return depth;
    },
    update(mark) {
      const n = Math.max(1, Math.min(99, Math.round(mark.n ?? 1)));
      if (n === shown) return;
      shown = n;
      draw(n);
    },
  };
}

function fixed(name: string, accent: string, bitmap: Bitmap): () => Built {
  return () => {
    const { group, depth } = badge(name, accent, bitmap);
    return { group, width: 1, depth, update() {} };
  };
}

function glowing(group: THREE.Group, accent: string, size: number): THREE.ShaderMaterial {
  const bloom = new THREE.Mesh(new THREE.PlaneGeometry(size, size), boxHaloMaterial(accent));
  bloom.name = "fx.mark.bloom";
  bloom.renderOrder = MARK_SIZE.order - 1;
  bloom.frustumCulled = false;
  group.add(bloom);
  return bloom.material as THREE.ShaderMaterial;
}

function pulse(time: number, period: number, ctx: Ctx): number {
  return ctx.still ? 0.5 : 0.5 + 0.5 * Math.sin((time / period) * Math.PI * 2);
}

function idea(ctx: Ctx): Built {
  const { group, depth } = badge("idea", MARK_COLORS.idea, MARK_GLYPHS.idea);
  const B = MARK_MOTION.bulb;
  const bm = glowing(group, MARK_COLORS.idea, B.size);
  return {
    group,
    width: 1,
    depth,
    update(m, time) {
      bm.uniforms.uStrength.value = (B.base + B.swing * pulse(time, B.period, ctx)) * Math.min(1, m.k) * (group.userData.alpha ?? 1);
    },
  };
}

function orbRed(ctx: Ctx): Built {
  const { group, depth } = badge("orb_red", MARK_COLORS.orb, MARK_GLYPHS.alert, undefined, "speech", true);
  const G = MARK_MOTION.glow;
  const bm = glowing(group, MARK_COLORS.orb, G.size);
  return {
    group,
    width: 1,
    depth,
    update(m, time) {
      bm.uniforms.uStrength.value = (G.base + G.swing * pulse(time, G.period, ctx)) * Math.min(1, m.k) * (group.userData.alpha ?? 1);
    },
  };
}

export function subGrid(bitmap: Bitmap, sub: number, bridge: number): boolean[][] {
  const rows = bitmap.length;
  const cols = Math.max(...bitmap.map((r) => r.length));
  const on = (r: number, c: number) => (bitmap[r]?.[c] ?? ".") !== ".";
  const grid = Array.from({ length: rows * sub }, (_, y) => Array.from({ length: cols * sub }, (_, x) => on(Math.floor(y / sub), Math.floor(x / sub))));
  const fill = (r: number, c: number, corner: [number, number]) => {
    for (let dy = 0; dy < bridge; dy++)
      for (let dx = 0; dx < bridge; dx++) {
        const y = r * sub + (corner[0] ? sub - 1 - dy : dy);
        const x = c * sub + (corner[1] ? sub - 1 - dx : dx);
        grid[y][x] = true;
      }
  };
  for (let r = 0; r + 1 < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (!on(r, c)) continue;
      for (const d of [-1, 1]) {
        const c2 = c + d;
        if (!on(r + 1, c2) || on(r, c2) || on(r + 1, c)) continue;
        fill(r, c2, [1, d < 0 ? 1 : 0]);
        fill(r + 1, c, [0, d < 0 ? 0 : 1]);
      }
    }
  return grid;
}

function runs(grid: boolean[][], want: (y: number, x: number) => boolean): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!want(y, x)) {
        x++;
        continue;
      }
      let e = x + 1;
      while (e < row.length && want(y, e)) e++;
      out.push([x, y, e, y + 1]);
      x = e;
    }
  });
  return out;
}

export const Z_KEYLINE = { sub: 3, dilate: 1, bridge: 1 };

export function zGeometry(keyline = 0, accent: string = MARK_COLORS.zzz): THREE.BufferGeometry {
  const Z = Z_KEYLINE;
  const bitmap = MARK_GLYPHS.z;
  const rows = bitmap.length;
  const cols = bitmap[0].length;
  const cell = 1 / cols;
  const unit = cell / Z.sub;
  const ink = subGrid(bitmap, Z.sub, Z.bridge);
  const H = ink.length;
  const W = ink[0].length;
  const d = Z.dilate;
  const padded = Array.from({ length: H + 2 * d }, (_, y) =>
    Array.from({ length: W + 2 * d }, (_, x) => {
      for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) if (ink[y - d + dy]?.[x - d + dx]) return true;
      return false;
    }),
  );
  const sheet = new Sheet();
  const x0 = -0.5 - d * unit;
  const y0 = (rows * cell) / 2 + d * unit;
  const p = palette(accent);
  const span = rows * cell;
  const at = (y: number) => mix(p.ink, p.inkTop, (y + span / 2) / span);
  if (keyline > 0) {
    const key = tone(MARK_COLORS.plate);
    for (const [xa, ya, xb, yb] of runs(padded, (y, x) => padded[y][x] && !ink[y - d]?.[x - d])) sheet.quad(x0 + xa * unit, y0 - yb * unit, x0 + xb * unit, y0 - ya * unit, key, key, keyline);
  }
  for (const [xa, ya, xb, yb] of runs(ink, (y, x) => ink[y][x])) {
    const top = y0 - (ya + d) * unit;
    const bottom = y0 - (yb + d) * unit;
    sheet.quad(x0 + (xa + d) * unit, bottom, x0 + (xb + d) * unit, top, at(top), at(bottom));
  }
  return sheet.geometry();
}

function zzz(ctx: Ctx): Built {
  const group = new THREE.Group();
  group.name = "fx.mark.zzz";
  const Z = MARK_MOTION.zzz;
  const one = zGeometry(MARK_TONE.keyline);
  const src = one.getAttribute("position").array as Float32Array;
  const srcCol = one.getAttribute("color").array as Float32Array;
  const n = src.length / 3;
  const pos = new Float32Array(src.length * Z.count);
  const col = new Float32Array(srcCol.length * Z.count);
  for (let i = 0; i < Z.count; i++) col.set(srcCol, i * srcCol.length);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 4));
  group.add(mesh(geo, material(), "fx.mark.glyph"));
  const posAttr = geo.getAttribute("position") as THREE.BufferAttribute;
  const colAttr = geo.getAttribute("color") as THREE.BufferAttribute;
  return {
    group,
    width: 1,
    depth: 0.55,
    top: -0.45 + Z.rise + Z.size[1] / 2,
    update(_m, time) {
      for (let i = 0; i < Z.count; i++) {
        const k = ctx.still ? (i + 0.5) / Z.count : (time / Z.period + i / Z.count) % 1;
        const life = ctx.still ? 1 : Math.min(1, k / Z.grow) * (1 - Math.max(0, (k - Z.fade) / (1 - Z.fade)));
        const size = Z.size[0] + (Z.size[1] - Z.size[0]) * k;
        const x = -0.35 + k * Z.drift + Z.sway * Math.sin(k * Math.PI * 2);
        const y = -0.45 + k * Z.rise;
        for (let v = 0; v < n; v++) {
          const o = (i * n + v) * 3;
          pos[o] = x + src[v * 3] * size;
          pos[o + 1] = y + src[v * 3 + 1] * size;
          pos[o + 2] = 0;
          col[(i * n + v) * 4 + 3] = srcCol[v * 4 + 3] * life;
        }
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    },
  };
}

function doze(ctx: Ctx): Built {
  const group = new THREE.Group();
  group.name = "fx.mark.doze";
  const ink = new THREE.InstancedMesh(zGeometry(MARK_TONE.keyline * 0.6, MARK_COLORS.doze), material(DOZE.alpha), DOZE.count);
  ink.name = "fx.mark.glyph";
  ink.castShadow = false;
  ink.receiveShadow = false;
  ink.frustumCulled = false;
  group.add(ink);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  return {
    group,
    width: 1,
    depth: 0.5,
    top: -0.5 + DOZE.rise + DOZE.size[1] / 2,
    update(_m, time) {
      for (let i = 0; i < DOZE.count; i++) {
        const k = ctx.still ? (i + 0.5) / DOZE.count : (time / DOZE.period + i / DOZE.count) % 1;
        const life = ctx.still ? 1 : Math.min(1, k / DOZE.grow) * (1 - Math.max(0, (k - DOZE.fade) / (1 - DOZE.fade)));
        const size = (DOZE.size[0] + (DOZE.size[1] - DOZE.size[0]) * k) * life;
        p.set(-0.3 + k * DOZE.drift + DOZE.sway * Math.sin(k * Math.PI * 2), -0.5 + k * DOZE.rise, 0);
        ink.setMatrixAt(i, m.compose(p, q, v.setScalar(Math.max(1e-4, size))));
      }
      ink.instanceMatrix.needsUpdate = true;
    },
  };
}

const BUILD: Record<Mark["kind"], ((ctx: Ctx) => Built) | null> = {
  think,
  talk,
  queue,
  lock: fixed("lock", MARK_COLORS.lock, MARK_GLYPHS.lock),
  zzz,
  doze,
  question: fixed("question", MARK_COLORS.question, MARK_GLYPHS.question),
  idea,
  orb_red: orbRed,
  wave: null,
};

function alpha(g: THREE.Object3D, a: number): void {
  g.visible = a > 0.01;
  g.userData.alpha = a;
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.MeshBasicMaterial;
    if (!m.isMeshBasicMaterial) return;
    m.opacity = (m.userData.baseOpacity ?? 1) * a;
  });
}

export function warmMarks(): THREE.Group {
  const group = new THREE.Group();
  group.name = "marks.warm";
  for (const make of Object.values(BUILD)) {
    if (!make) continue;
    const b = make({ still: false });
    b.update({ kind: "think", k: 1, n: 1 }, 0);
    layered(b.group);
    b.group.traverse((o) => (o.visible = true));
    group.add(b.group);
  }
  return group;
}

function layered(g: THREE.Object3D): void {
  let i = 0;
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name !== "fx.mark.bloom") o.renderOrder = MARK_SIZE.order + i++;
  });
}

export function popIn(k: number, overshoot = MARK_MOTION.overshoot): number {
  const x = Math.min(1, Math.max(0, k)) - 1;
  return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
}

export function markGrow(k: number, leaving: boolean, still: boolean): { scale: number; alpha: number } {
  const c = Math.min(1, Math.max(0, k));
  const a = Math.min(1, c * MARK_MOTION.fadeIn);
  if (still) return { scale: 1, alpha: a };
  if (leaving) return { scale: MARK_MOTION.out + (1 - MARK_MOTION.out) * c, alpha: a };
  return { scale: MARK_MOTION.from + (1 - MARK_MOTION.from) * popIn(c), alpha: a };
}

export type MarkLayer = { group: THREE.Group; setHead(top: number | undefined): void; update(s: Solved | null, time: number): void; frame(view: MarkView): void; top(): THREE.Vector3 | null; shown(): { kind: string; at: THREE.Vector3; size: number; depth: number }[] };

type Live = { b: Built; k: number; leaving: boolean };

export function markLayer(options: MarkOptions = {}): MarkLayer {
  const ctx: Ctx = { still: options.reducedMotion ?? false };
  const group = new THREE.Group();
  group.name = "marks";
  const built = new Map<string, { b: Built; k: number; leaving: boolean }>();
  const anchor = new THREE.Vector3();
  const right = new THREE.Vector3();
  let active: Live[] = [];
  let view: MarkView = DEFAULT_VIEW;
  const up = SCREEN_UP.y;
  let raise = 0;
  const place = () => {
    const s = markScale(view.perPx);
    const total = active.reduce((a, { b }) => a + b.width, 0) + Math.max(0, active.length - 1) * MARK_SIZE.gap;
    const depth = active.reduce((a, { b }) => Math.max(a, b.depth), 0);
    right.set(1, 0, 0).applyQuaternion(view.quaternion);
    let x = -total / 2;
    for (const { b, k, leaving } of active) {
      const g = markGrow(k, leaving, ctx.still);
      const size = s * g.scale;
      const lift = (MARK_SIZE.clear + size * depth) / up;
      b.group.quaternion.copy(view.quaternion);
      b.group.position.set(anchor.x, anchor.y + lift, anchor.z);
      b.group.position.addScaledVector(right, (x + b.width / 2) * s);
      b.group.scale.setScalar(size);
      x += b.width + MARK_SIZE.gap;
    }
  };
  return {
    group,
    setHead(top) {
      raise = top === undefined ? 0 : Math.max(0, top - MARK_SIZE.crown);
    },
    update(s, time) {
      for (const { b } of built.values()) b.group.visible = false;
      active = [];
      if (!s) return;
      anchor.copy(worldJoint(s, "head", [0, MARK_SIZE.head + raise, 0]));
      for (const m of s.marks) {
        const make = BUILD[m.kind];
        if (!make) continue;
        let live = built.get(m.kind);
        if (!live) {
          const b = make(ctx);
          layered(b.group);
          live = { b, k: 0, leaving: false };
          built.set(m.kind, live);
          group.add(b.group);
        }
        const k = Math.min(1, Math.max(0, m.k)) * s.opacity;
        if (k < live.k - 1e-4) live.leaving = true;
        else if (k > live.k + 1e-4 || k >= 1) live.leaving = false;
        live.k = k;
        alpha(live.b.group, markGrow(k, live.leaving, ctx.still).alpha);
        live.b.update(m, time);
        if (live.b.group.visible) active.push(live);
      }
      place();
    },
    frame(v) {
      view = v;
      place();
    },
    top() {
      if (!active.length) return null;
      let best: THREE.Vector3 | null = null;
      for (const { b } of active) {
        const p = b.group.position.clone().addScaledVector(SCREEN_UP, (b.top ?? MARK_PLATE.half + MARK_PLATE.keyline) * b.group.scale.y);
        if (!best || p.dot(SCREEN_UP) > best.dot(SCREEN_UP)) best = p;
      }
      return best;
    },
    shown: () => active.map(({ b }) => ({ kind: b.group.name.replace("fx.mark.", ""), at: b.group.position.clone(), size: b.group.scale.x, depth: b.depth })),
  };
}
