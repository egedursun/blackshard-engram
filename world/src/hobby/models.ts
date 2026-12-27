import * as THREE from "three";
import { G } from "../items/kit";
import { PAINT_HEX } from "../items/hobby/rules";
import { WORK } from "./rules";

export type Work = { hobby: string; work: string; colour: string; made_at: number };

type V3 = [number, number, number];

export class Shape {
  readonly group = new THREE.Group();
  private readonly mats = new Map<string, THREE.MeshStandardMaterial>();

  mat(hex: string, rough = 0.7): THREE.MeshStandardMaterial {
    const key = `${hex}|${rough}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough });
      this.mats.set(key, m);
    }
    return m;
  }

  add(geo: THREE.BufferGeometry, hex: string, at: V3, rot: V3 = [0, 0, 0], rough = 0.7, scale: V3 = [1, 1, 1]): THREE.Mesh {
    const m = new THREE.Mesh(geo, this.mat(hex, rough));
    m.position.set(...at);
    m.rotation.set(...rot);
    m.scale.set(...scale);
    this.group.add(m);
    return m;
  }

  box(w: number, h: number, d: number, hex: string, at: V3, rot: V3 = [0, 0, 0], rough = 0.7): THREE.Mesh {
    return this.add(G.box(w, h, d), hex, at, rot, rough);
  }

  bev(w: number, h: number, d: number, hex: string, at: V3, rot: V3 = [0, 0, 0], rough = 0.7): THREE.Mesh {
    return this.add(G.bev(w, h, d), hex, at, rot, rough);
  }

  oct(rt: number, rb: number, h: number, hex: string, at: V3, rot: V3 = [0, 0, 0], rough = 0.4): THREE.Mesh {
    return this.add(G.facet(rt, rb, h, 8), hex, at, rot, rough);
  }

  ball(r: number, hex: string, at: V3, rough = 0.5): THREE.Mesh {
    return this.add(G.sphere(r), hex, at, [0, 0, 0], rough);
  }

  prism(key: string, pts: [number, number][], depth: number, hex: string, at: V3, rot: V3 = [0, 0, 0], rough = 0.8): THREE.Mesh {
    return this.add(G.facetPrism(key, pts, depth), hex, at, rot, rough);
  }
}

export function seeded(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function hex(id: string): string {
  return PAINT_HEX[id] ?? "#888888";
}

export function shade(c: string, k: number): string {
  const col = new THREE.Color(c);
  const target = k < 0 ? new THREE.Color("#1d1e22") : new THREE.Color("#fbf8f1");
  return `#${col.lerp(target, Math.abs(k)).getHexString()}`;
}

type Rect = [number, number, number, number];

function layers() {
  const placed: { r: Rect; at: number }[] = [];
  const hit = (a: Rect, b: Rect) => a[0] < b[2] - 1e-6 && a[2] > b[0] + 1e-6 && a[1] < b[3] - 1e-6 && a[3] > b[1] + 1e-6;
  return {
    over(r: Rect, least = 0): number {
      const at = placed.filter((p) => hit(p.r, r)).reduce((m, p) => Math.max(m, p.at + 1), least);
      placed.push({ r, at });
      return at;
    },
    top: () => placed.reduce((m, p) => Math.max(m, p.at), 0),
  };
}

function spanOf(x: number, y: number, w: number, h: number, rot: number): Rect {
  const c = Math.abs(Math.cos(rot));
  const s = Math.abs(Math.sin(rot));
  const hw = (w * c + h * s) / 2;
  const hh = (w * s + h * c) / 2;
  return [x - hw, y - hh, x + hw, y + hh];
}

function picture(s: Shape, kind: string, colour: string, w: number, h: number, z: number, rnd: () => number, tiles = 0): void {
  const c = hex(colour);
  const laid = layers();
  const cell = (x0: number, y0: number, x1: number, y1: number, col: string, lift = 0) => {
    const ww = (x1 - x0) * w;
    const hh = (y1 - y0) * h;
    if (ww <= 0.002 || hh <= 0.002) return;
    const at = laid.over([x0, y0, x1, y1], lift);
    s.box(ww, hh, WORK.layer, col, [(x0 + x1) / 2 * w - w / 2, (y0 + y1) / 2 * h - h / 2, z + WORK.layer / 2 + at * WORK.layer], [0, 0, 0], 0.85);
  };
  const sky = shade(kind === "space" ? "#1b2340" : "#9cc4e4", kind === "space" ? 0 : 0.2);
  if (kind === "landscape" || kind === "mountains") {
    cell(0, 0.45, 1, 1, sky);
    cell(0.68, 0.72, 0.8, 0.86, shade("#f2c14e", 0.1), 1);
    cell(0, 0.3, 0.55, 0.62, shade(c, -0.25), 1);
    cell(0.4, 0.3, 1, 0.55, shade(c, 0.1), 1);
    if (kind === "mountains") {
      cell(0.2, 0.55, 0.42, 0.75, "#f4f2ee", 2);
      cell(0.55, 0.5, 0.75, 0.68, "#e8eef4", 2);
    }
    cell(0, 0, 1, 0.32, shade("#5b9a5f", -0.15));
    cell(0.1, 0.08, 0.3, 0.18, shade(c, 0.35), 1);
  } else if (kind === "seascape" || kind === "harbour") {
    cell(0, 0.5, 1, 1, sky);
    cell(0, 0, 1, 0.5, shade("#3f6fa8", -0.1));
    for (let k = 0; k < 4; k++) cell(0.05 + rnd() * 0.7, 0.08 + k * 0.1, 0.25 + rnd() * 0.7, 0.1 + k * 0.1, shade("#3f6fa8", 0.35), 1);
    cell(0.55, 0.48, 0.8, 0.54, shade(c, -0.1), 2);
    cell(0.66, 0.54, 0.68, 0.74, "#3a3a3e", 2);
    cell(0.6, 0.56, 0.66, 0.7, "#f4f2ee", 2);
    if (kind === "harbour") for (let k = 0; k < 5; k++) cell(k * 0.12, 0.5, k * 0.12 + 0.1, 0.62 + rnd() * 0.12, shade(c, rnd() * 0.6 - 0.3), 1);
  } else if (kind === "still_life" || kind === "flowers") {
    cell(0, 0, 1, 1, shade(c, 0.55));
    cell(0, 0, 1, 0.3, shade("#8a6a4e", 0));
    cell(0.38, 0.28, 0.62, 0.62, shade(c, -0.2), 1);
    cell(0.44, 0.62, 0.56, 0.7, shade(c, -0.35), 1);
    for (let k = 0; k < 5; k++) cell(0.3 + k * 0.09, 0.7 + (k % 2) * 0.08, 0.37 + k * 0.09, 0.78 + (k % 2) * 0.08, shade(["#d9534a", "#f0d35a", "#d9809b", "#e8a23b"][k % 4], 0), 2);
    cell(0.12, 0.28, 0.26, 0.4, "#e0823a", 1);
    cell(0.72, 0.28, 0.86, 0.38, "#c8453c", 1);
  } else if (kind === "portrait") {
    cell(0, 0, 1, 1, shade(c, 0.45));
    cell(0.18, 0, 0.82, 0.32, shade(c, -0.3), 1);
    cell(0.34, 0.34, 0.66, 0.74, "#e2b894", 1);
    cell(0.3, 0.68, 0.7, 0.84, "#4a3426", 2);
    cell(0.4, 0.5, 0.45, 0.54, "#2d2e33", 2);
    cell(0.55, 0.5, 0.6, 0.54, "#2d2e33", 2);
  } else if (kind === "cityscape" || kind === "city") {
    cell(0, 0.35, 1, 1, shade(sky, -0.05));
    for (let k = 0; k < 7; k++) {
      const top = 0.4 + rnd() * 0.45;
      const x0 = k / 7;
      cell(x0 + 0.01, 0, x0 + 0.13, top, shade(c, -0.4 + rnd() * 0.5), 1);
      for (let j = 0; j < 3; j++) cell(x0 + 0.04, 0.1 + j * 0.12, x0 + 0.07, 0.15 + j * 0.12, "#f2d77a", 2);
    }
  } else if (kind === "space") {
    cell(0, 0, 1, 1, sky);
    for (let k = 0; k < 14; k++) {
      const x = rnd();
      const y = rnd();
      cell(x, y, x + 0.025, y + 0.025, "#f4f2ee", 1);
    }
    cell(0.55, 0.45, 0.85, 0.75, shade(c, 0), 1);
    cell(0.5, 0.58, 0.9, 0.62, shade(c, 0.4), 2);
  } else {
    cell(0, 0, 1, 1, shade(c, 0.6));
    for (let k = 0; k < 9; k++) {
      const x = rnd() * 0.8;
      const y = rnd() * 0.8;
      cell(x, y, x + 0.12 + rnd() * 0.3, y + 0.08 + rnd() * 0.25, shade(k % 3 ? c : ["#2d2e33", "#e9c548", "#f1ede4"][k % 3], k % 3 ? rnd() * 0.8 - 0.4 : 0), 1 + (k % 2));
    }
  }
  if (tiles) {
    const cols = Math.round(tiles * (w / h));
    const lz = z + (laid.top() + 1) * WORK.layer + 0.0008;
    for (let i = 1; i < cols; i++) s.box(0.002, h, 0.0016, "#24262b", [-w / 2 + (i / cols) * w, 0, lz], [0, 0, 0], 0.8);
    for (let j = 1; j < tiles; j++) s.box(w, 0.002, 0.0016, "#24262b", [0, -h / 2 + (j / tiles) * h, lz + WORK.layer], [0, 0, 0], 0.8);
  }
}

function frame(s: Shape, w: number, h: number, tone: string): number {
  const t = WORK.frame;
  s.box(w + 2 * t, t, WORK.frameDepth, tone, [0, h / 2 + t / 2, 0], [0, 0, 0], 0.45);
  s.box(w + 2 * t, t, WORK.frameDepth, tone, [0, -h / 2 - t / 2, 0], [0, 0, 0], 0.45);
  s.box(t, h, WORK.frameDepth, tone, [-w / 2 - t / 2, 0, 0], [0, 0, 0], 0.45);
  s.box(t, h, WORK.frameDepth, tone, [w / 2 + t / 2, 0, 0], [0, 0, 0], 0.45);
  s.box(w, h, 0.01, "#f1ede4", [0, 0, -WORK.frameDepth / 2 + 0.005], [0, 0, 0], 0.9);
  return -WORK.frameDepth / 2 + 0.01;
}

function painting(s: Shape, w: Work, rnd: () => number): void {
  const tall = w.work === "portrait" || w.work === "still_life";
  const [pw, ph] = tall ? WORK.tall : WORK.wide;
  const z = frame(s, pw, ph, w.work === "abstract" ? "#f1ede4" : "#2c2b30");
  picture(s, w.work, w.colour, pw, ph, z, rnd);
}

function jigsaw(s: Shape, w: Work, rnd: () => number): void {
  const [pw, ph] = WORK.jigsaw;
  const z = frame(s, pw, ph, "#a9814f");
  picture(s, w.work, w.colour, pw, ph, z, rnd, 4);
}

function calligraphy(s: Shape, w: Work, rnd: () => number): void {
  const [pw, ph] = WORK.sheet;
  const z = frame(s, pw, ph, "#6e4a30");
  s.box(pw - 0.04, ph - 0.04, 0.002, "#f6f1e6", [0, 0, z + 0.001], [0, 0, 0], 0.9);
  const ink = hex(w.colour);
  const laid = layers();
  const mark = (x: number, y: number, ww: number, hh: number, rot = 0, col = ink, rough = 0.4) => s.box(ww, hh, 0.0015, col, [x, y, z + 0.0028 + laid.over(spanOf(x, y, ww, hh, rot)) * WORK.layer], [0, 0, rot], rough);
  if (w.work === "monogram") {
    mark(-0.05, 0, 0.03, 0.22, 0.15);
    mark(0.04, 0, 0.03, 0.22, -0.15);
    mark(0, 0.08, 0.14, 0.025, 0);
    mark(0, -0.11, 0.18, 0.012, 0);
    mark(0.1, -0.12, 0.028, 0.028, 0, "#c8453c", 0.5);
  } else if (w.work === "alphabet") {
    for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) mark(-0.09 + i * 0.06, 0.12 - j * 0.06, 0.018 + rnd() * 0.012, 0.03, rnd() * 0.8 - 0.4);
  } else {
    const rows = w.work === "verse" ? 4 : 3;
    for (let j = 0; j < rows; j++) {
      let x = -0.1;
      while (x < 0.09) {
        const len = 0.02 + rnd() * 0.04;
        mark(x + len / 2, 0.1 - j * 0.07, len, 0.012 + rnd() * 0.008, rnd() * 0.3 - 0.15);
        x += len + 0.012;
      }
    }
    mark(0.09, -0.14, 0.024, 0.024, 0, "#c8453c", 0.5);
  }
}

function pot(s: Shape, w: Work): void {
  const g = hex(w.colour);
  const foot = shade(g, -0.2);
  const ring = (r0: number, r1: number, h: number, y: number, col = g) => s.oct(r1, r0, h, col, [0, y + h / 2, 0], [0, Math.PI / 8, 0], 0.3);
  if (w.work === "vase") {
    ring(0.04, 0.05, 0.02, 0, foot);
    ring(0.05, 0.075, 0.07, 0.02);
    ring(0.075, 0.05, 0.07, 0.09);
    ring(0.03, 0.03, 0.05, 0.16);
    ring(0.03, 0.042, 0.02, 0.21);
  } else if (w.work === "bowl") {
    ring(0.045, 0.05, 0.015, 0, foot);
    ring(0.05, 0.1, 0.06, 0.015);
    s.oct(0.092, 0.092, 0.004, shade(g, -0.35), [0, 0.0745, 0], [0, Math.PI / 8, 0], 0.3);
  } else if (w.work === "cup") {
    ring(0.04, 0.042, 0.01, 0, foot);
    ring(0.042, 0.05, 0.085, 0.01);
    s.bev(0.012, 0.055, 0.035, g, [0.062, 0.055, 0], [0, 0, 0], 0.3);
  } else if (w.work === "jug") {
    ring(0.05, 0.055, 0.015, 0, foot);
    ring(0.055, 0.07, 0.08, 0.015);
    ring(0.07, 0.045, 0.06, 0.095);
    ring(0.045, 0.05, 0.03, 0.155);
    s.bev(0.04, 0.012, 0.03, g, [-0.055, 0.18, 0], [0, 0, 0.35], 0.3);
    s.bev(0.014, 0.1, 0.03, g, [0.07, 0.12, 0], [0, 0, -0.15], 0.3);
  } else if (w.work === "plate") {
    s.bev(0.07, 0.012, 0.05, "#6e4a30", [0, 0.006, 0.02]);
    s.oct(0.11, 0.11, 0.012, g, [0, 0.11, -0.01], [Math.PI / 2 - 0.25, 0, Math.PI / 8], 0.3);
    s.oct(0.07, 0.07, 0.003, shade(g, 0.35), [0, 0.112, 0.0], [Math.PI / 2 - 0.25, 0, Math.PI / 8], 0.3);
  } else {
    ring(0.05, 0.055, 0.012, 0, foot);
    ring(0.055, 0.08, 0.05, 0.012);
    ring(0.08, 0.05, 0.05, 0.062);
    ring(0.035, 0.035, 0.012, 0.112, shade(g, -0.2));
    s.oct(0.012, 0.012, 0.016, shade(g, -0.2), [0, 0.132, 0], [0, 0, 0], 0.3);
    s.bev(0.07, 0.016, 0.02, g, [-0.095, 0.075, 0], [0, 0, 0.6], 0.3);
    s.bev(0.014, 0.07, 0.024, g, [0.09, 0.07, 0], [0, 0, 0], 0.3);
  }
}

function carving(s: Shape, w: Work): void {
  const c = hex(w.colour);
  const d = shade(c, -0.25);
  s.bev(0.12, 0.016, 0.08, shade(c, -0.15), [0, 0.008, 0]);
  const b = 0.016;
  if (w.work === "bird") {
    s.bev(0.09, 0.05, 0.05, c, [0, b + 0.035, 0]);
    s.bev(0.04, 0.04, 0.04, c, [0.05, b + 0.07, 0]);
    s.prism("beak", [[0, 0], [0.025, 0.008], [0, 0.016]], 0.012, d, [0.07, b + 0.065, 0]);
    s.prism("tail", [[0, 0], [-0.05, 0.03], [-0.05, 0.005]], 0.03, d, [-0.045, b + 0.03, 0]);
    s.box(0.012, 0.012, 0.004, "#2d2e33", [0.06, b + 0.078, 0.021]);
  } else if (w.work === "fish") {
    s.bev(0.1, 0.05, 0.03, c, [0, b + 0.05, 0], [0, 0, 0.1]);
    s.prism("tailf", [[0, 0], [-0.04, 0.03], [-0.04, -0.03]], 0.02, d, [-0.05, b + 0.045, 0]);
    s.prism("fin", [[0, 0], [0.03, 0], [0.01, 0.025]], 0.012, d, [-0.01, b + 0.072, 0]);
    s.box(0.01, 0.01, 0.004, "#2d2e33", [0.035, b + 0.058, 0.016]);
    s.bev(0.012, 0.025, 0.012, d, [0, b + 0.012, 0]);
  } else if (w.work === "bear") {
    s.bev(0.08, 0.06, 0.05, c, [0, b + 0.05, 0]);
    s.bev(0.05, 0.045, 0.045, c, [0.0, b + 0.1, 0]);
    s.bev(0.022, 0.02, 0.02, d, [0, b + 0.095, 0.03]);
    for (const x of [-0.016, 0.016]) s.bev(0.016, 0.014, 0.012, d, [x, b + 0.128, 0]);
    for (const x of [-0.025, 0.025]) for (const z of [-0.015, 0.015]) s.bev(0.022, 0.024, 0.022, d, [x, b + 0.012, z]);
  } else if (w.work === "owl") {
    s.bev(0.06, 0.08, 0.05, c, [0, b + 0.04, 0]);
    s.bev(0.065, 0.045, 0.052, c, [0, b + 0.1, 0]);
    for (const x of [-0.016, 0.016]) s.oct(0.012, 0.012, 0.004, "#e9d9b4", [x, b + 0.102, 0.027], [Math.PI / 2, 0, 0], 0.5);
    for (const x of [-0.024, 0.024]) s.prism("ear", [[0, 0], [0.014, 0], [0.007, 0.02]], 0.012, d, [x - 0.007, b + 0.122, 0]);
    s.prism("owlbeak", [[0, 0], [0.012, 0], [0.006, -0.014]], 0.01, d, [-0.006, b + 0.09, 0.027]);
  } else {
    s.bev(0.1, 0.045, 0.04, c, [0, b + 0.035, 0]);
    s.bev(0.045, 0.045, 0.042, c, [0.055, b + 0.075, 0]);
    for (const z of [-0.012, 0.012]) s.prism("catear", [[0, 0], [0.014, 0], [0.007, 0.02]], 0.01, d, [0.048, b + 0.097, z]);
    s.bev(0.012, 0.07, 0.012, d, [-0.055, b + 0.07, 0], [0, 0, 0.3]);
  }
}

function model(s: Shape, w: Work): void {
  const c = hex(w.colour);
  const grey = "#c9c4ba";
  s.bev(0.34, 0.02, 0.16, "#2c2b30", [0, 0.01, 0]);
  const y = 0.02;
  if (w.work === "ship") {
    s.prism("hull", [[-0.15, 0.04], [0.15, 0.04], [0.12, 0], [-0.12, 0]], 0.07, shade(c, -0.2), [0, y + 0.015, 0]);
    s.box(0.26, 0.008, 0.06, "#c09660", [0, y + 0.06, 0]);
    for (const x of [-0.06, 0.05]) {
      s.box(0.006, 0.2, 0.006, "#6e4a30", [x, y + 0.16, 0]);
      s.box(0.07, 0.11, 0.003, "#f1ede4", [x, y + 0.16, 0.005], [0, 0.15, 0]);
    }
    s.box(0.01, 0.02, 0.06, "#2d2e33", [0.12, y + 0.075, 0]);
  } else if (w.work === "airplane") {
    s.box(0.012, 0.08, 0.012, "#2d2e33", [0, y + 0.04, 0]);
    s.bev(0.24, 0.035, 0.035, c, [0, y + 0.1, 0]);
    s.box(0.06, 0.006, 0.26, shade(c, -0.15), [0.01, y + 0.1, 0]);
    s.box(0.03, 0.05, 0.006, shade(c, -0.15), [-0.11, y + 0.125, 0]);
    s.box(0.03, 0.006, 0.09, shade(c, -0.15), [-0.11, y + 0.105, 0]);
    s.oct(0.02, 0.02, 0.01, grey, [0.125, y + 0.1, 0], [0, 0, Math.PI / 2]);
  } else if (w.work === "car") {
    s.bev(0.24, 0.05, 0.1, c, [0, y + 0.045, 0]);
    s.bev(0.12, 0.04, 0.09, shade(c, 0.2), [-0.01, y + 0.09, 0]);
    s.box(0.1, 0.03, 0.092, "#9cc4e4", [-0.01, y + 0.09, 0], [0, 0, 0], 0.2);
    for (const x of [-0.07, 0.07]) for (const z of [-0.052, 0.052]) s.oct(0.022, 0.022, 0.016, "#2d2e33", [x, y + 0.022, z], [Math.PI / 2, 0, 0]);
  } else if (w.work === "castle") {
    s.box(0.24, 0.07, 0.12, grey, [0, y + 0.035, 0]);
    for (const x of [-0.12, 0.12]) {
      s.box(0.05, 0.12, 0.05, grey, [x, y + 0.06, 0]);
      for (let k = 0; k < 2; k++) s.box(0.015, 0.015, 0.05, grey, [x - 0.017 + k * 0.034, y + 0.127, 0]);
      s.prism(`roof${x}`, [[-0.03, 0], [0.03, 0], [0, 0.05]], 0.05, c, [x, y + 0.135, 0]);
    }
    for (let k = 0; k < 6; k++) s.box(0.015, 0.015, 0.012, grey, [-0.09 + k * 0.036, y + 0.077, 0.054]);
    s.box(0.04, 0.04, 0.004, "#4a3426", [0, y + 0.02, 0.061]);
    s.box(0.004, 0.05, 0.004, "#2d2e33", [0, y + 0.1, 0]);
    s.box(0.03, 0.02, 0.002, c, [0.015, y + 0.115, 0]);
  } else {
    s.box(0.12, 0.03, 0.08, "#8d9196", [0, y + 0.015, 0]);
    for (let k = 0; k < 4; k++) s.oct(0.03 - k * 0.003, 0.033 - k * 0.003, 0.045, k % 2 ? "#f1ede4" : c, [0, y + 0.053 + k * 0.045, 0], [0, Math.PI / 8, 0], 0.4);
    s.oct(0.024, 0.024, 0.03, "#f2d77a", [0, y + 0.23, 0], [0, Math.PI / 8, 0], 0.2);
    s.oct(0.0, 0.03, 0.03, "#2d2e33", [0, y + 0.26, 0], [0, Math.PI / 8, 0], 0.4);
  }
}

function blocks(s: Shape, w: Work): void {
  const c = hex(w.colour);
  const B = WORK.brick;
  const brick = (x: number, y: number, z: number, n: number, col: string, deep = 1) => {
    s.bev(B * n, B * 0.6, B * deep, col, [x, y + B * 0.3, z], [0, 0, 0], 0.4);
    for (let k = 0; k < n; k++) for (let j = 0; j < deep; j++) s.oct(B * 0.18, B * 0.18, B * 0.12, col, [x - (B * n) / 2 + B * (k + 0.5), y + B * 0.66, z - (B * deep) / 2 + B * (j + 0.5)], [0, Math.PI / 8, 0], 0.4);
  };
  const H = B * 0.6;
  const white = "#f2efe8";
  if (w.work === "house") {
    for (let r = 0; r < 3; r++) brick(r % 2 ? B / 2 : 0, r * H, 0, 4, r === 1 ? white : c, 2);
    brick(0, 3 * H, 0, 3, "#c8443c", 2);
    brick(0, 4 * H, 0, 2, "#c8443c", 2);
  } else if (w.work === "tower") {
    for (let r = 0; r < 7; r++) brick(0, r * H, 0, 2, r % 2 ? white : c, 2);
  } else if (w.work === "bridge") {
    for (const x of [-B * 2.5, B * 2.5]) for (let r = 0; r < 3; r++) brick(x, r * H, 0, 1, c, 2);
    brick(0, 3 * H, 0, 6, white, 2);
    brick(0, 4 * H, 0, 4, c, 1);
  } else if (w.work === "robot") {
    for (const x of [-B * 0.5, B * 0.5]) brick(x, 0, 0, 1, "#8d9196", 1);
    brick(0, H, 0, 3, c, 2);
    brick(0, 2 * H, 0, 3, c, 2);
    for (const x of [-B * 2, B * 2]) brick(x, 2 * H, 0, 1, "#8d9196", 1);
    brick(0, 3 * H, 0, 2, white, 2);
    s.box(B * 0.3, B * 0.3, 0.003, "#3f8f8a", [-B * 0.35, 3 * H + B * 0.3, B + 0.002], [0, 0, 0], 0.2);
    s.box(B * 0.3, B * 0.3, 0.003, "#3f8f8a", [B * 0.35, 3 * H + B * 0.3, B + 0.002], [0, 0, 0], 0.2);
  } else {
    for (let r = 0; r < 5; r++) brick(0, r * H, 0, 2, r === 4 ? "#c8443c" : r % 2 ? white : c, 2);
    for (const x of [-B * 1.5, B * 1.5]) brick(x, 0, 0, 1, "#c8443c", 1);
    s.prism("nose", [[-B, 0], [B, 0], [0, B * 1.4]], B * 2, white, [0, 5 * H, 0]);
  }
}

function jewellery(s: Shape, w: Work, rnd: () => number): void {
  const metal = hex(w.colour);
  const bead = ["#c8453c", "#3f8f8a", "#4672b8", "#7d5aa8"][Math.floor(rnd() * 4)];
  s.bev(0.14, 0.012, 0.1, "#2c2b30", [0, 0.006, 0]);
  if (w.work === "necklace") {
    s.bev(0.06, 0.14, 0.03, "#e8e2d6", [0, 0.082, -0.02]);
    s.bev(0.1, 0.04, 0.035, "#e8e2d6", [0, 0.16, -0.02]);
    for (let k = 0; k < 9; k++) {
      const a = (k / 8 - 0.5) * 2.2;
      s.ball(0.007, k === 4 ? bead : metal, [Math.sin(a) * 0.035, 0.15 - Math.cos(a) * 0.04, 0.0], 0.3);
    }
  } else if (w.work === "bracelet") {
    s.bev(0.09, 0.012, 0.07, "#e8e2d6", [0, 0.018, 0]);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      s.ball(0.008, k % 3 ? metal : bead, [Math.cos(a) * 0.03, 0.034, Math.sin(a) * 0.025], 0.3);
    }
  } else if (w.work === "ring") {
    s.bev(0.04, 0.03, 0.04, "#e8e2d6", [0, 0.027, 0]);
    s.add(G.facetRing(0.014, 0.004, 0.006, 8), metal, [0, 0.055, 0], [0, 0, 0], 0.25);
    s.ball(0.007, bead, [0, 0.072, 0], 0.2);
  } else {
    s.box(0.004, 0.08, 0.004, metal, [0, 0.052, 0], [0, 0, 0], 0.3);
    s.box(0.07, 0.004, 0.004, metal, [0, 0.09, 0], [0, 0, 0], 0.3);
    for (const x of [-0.03, 0.03]) {
      s.box(0.002, 0.016, 0.002, metal, [x, 0.08, 0], [0, 0, 0], 0.3);
      s.ball(0.008, bead, [x, 0.066, 0], 0.2);
    }
  }
}

function origami(s: Shape, w: Work): void {
  const c = hex(w.colour);
  const d = shade(c, -0.18);
  const l = shade(c, 0.15);
  const t = 0.004;
  if (w.work === "crane") {
    s.prism("crane-body", [[-0.05, 0], [0.05, 0], [0, 0.04]], 0.03, c, [0, 0.0, 0]);
    s.prism("crane-wing", [[0, 0], [0.04, 0.0], [-0.02, 0.06]], t, l, [0, 0.03, 0.012], [-0.5, 0, 0]);
    s.prism("crane-wing", [[0, 0], [0.04, 0.0], [-0.02, 0.06]], t, d, [0, 0.03, -0.012], [0.5, 0, 0]);
    s.prism("crane-neck", [[0, 0], [0.012, 0], [0.04, 0.07]], t, c, [0.035, 0.0, 0]);
    s.prism("crane-tail", [[0, 0], [-0.012, 0], [-0.045, 0.06]], t, c, [-0.035, 0.0, 0]);
  } else if (w.work === "frog") {
    s.prism("frog", [[-0.04, 0], [0.04, 0], [0.025, 0.035], [-0.025, 0.035]], 0.05, c, [0, 0, 0]);
    s.prism("frog-head", [[-0.02, 0], [0.02, 0], [0, 0.025]], 0.04, d, [0.025, 0.03, 0]);
    for (const z of [-0.022, 0.022]) s.box(0.04, t, 0.012, l, [-0.03, 0.003, z]);
  } else if (w.work === "fox") {
    s.prism("fox-body", [[-0.045, 0], [0.03, 0], [-0.01, 0.05]], 0.04, c, [0, 0, 0]);
    s.prism("fox-head", [[-0.025, 0], [0.025, 0], [0.025, 0.03], [0, 0.02], [-0.025, 0.03]], t * 2, l, [0.035, 0.035, 0], [0, Math.PI / 2, 0]);
    s.prism("fox-tail", [[0, 0], [-0.04, 0.01], [-0.03, 0.03]], t, d, [-0.04, 0.005, 0]);
  } else if (w.work === "boat") {
    s.prism("boat", [[-0.06, 0.02], [0.06, 0.02], [0.035, 0], [-0.035, 0]], 0.04, c, [0, 0, 0]);
    s.prism("boat-sail", [[-0.02, 0], [0.02, 0], [0, 0.05]], 0.03, l, [0, 0.02, 0]);
  } else if (w.work === "star") {
    const pts: [number, number][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
      const r = k % 2 ? 0.022 : 0.05;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    s.prism("star", pts, 0.012, c, [0, 0.006, 0], [-Math.PI / 2, 0, 0]);
  } else if (w.work === "flower") {
    for (let k = 0; k < 6; k++) {
      const petal = s.prism("petal", [[0, 0], [0.018, 0.02], [0, 0.045], [-0.018, 0.02]], t, k % 2 ? c : l, [0, 0.01 + (k % 2) * WORK.layer, 0]);
      petal.rotation.order = "YXZ";
      petal.rotation.set(-1.1, (k / 6) * Math.PI * 2, 0);
    }
    s.oct(0.01, 0.012, 0.014, "#e9c548", [0, 0.012, 0]);
    s.prism("leaf", [[0, 0], [0.04, 0.012], [0, 0.02]], t, "#5b9a5f", [0.005, 0.002, 0], [-Math.PI / 2, 0, 0]);
  } else {
    for (const sz of [-1, 1]) {
      s.prism("bfly-wing", [[0, 0], [0.04, 0.05], [-0.03, 0.045]], t, c, [0, 0.01, 0], [-Math.PI / 2 + sz * 0.5, 0, 0]);
      s.prism("bfly-low", [[0, 0], [0.03, -0.035], [-0.02, -0.03]], t, d, [0, 0.01, 0], [-Math.PI / 2 + sz * 0.5, 0, 0]);
    }
    s.box(0.07, 0.008, 0.006, "#2d2e33", [0.0, 0.01, 0]);
  }
}

function knitted(s: Shape, w: Work): void {
  const c = hex(w.colour);
  const r = shade(c, -0.2);
  const t = 0.018;
  if (w.work === "scarf") {
    for (const side of [-1, 1]) {
      const len = side < 0 ? 0.36 : 0.28;
      s.box(0.16, len, t, c, [0, -len / 2, side * (t / 2 + 0.012)]);
      for (let k = 0; k < 3; k++) s.box(0.162, 0.03, t + 0.002, r, [0, -0.06 - k * 0.09, side * (t / 2 + 0.012)]);
      for (let k = 0; k < 5; k++) s.box(0.008, 0.05, 0.006, c, [-0.06 + k * 0.03, -len - 0.025, side * (t / 2 + 0.012)]);
    }
    s.box(0.16, t, 0.045, c, [0, 0.012, 0]);
  } else if (w.work === "beanie") {
    s.box(0.012, 0.06, 0.006, "#6e4a30", [0, -0.02, 0.02]);
    s.bev(0.2, 0.16, 0.05, c, [0, -0.13, 0.03]);
    s.bev(0.21, 0.04, 0.054, r, [0, -0.2, 0.03]);
    s.ball(0.035, shade(c, 0.4), [0, -0.035, 0.03], 0.9);
  } else if (w.work === "mittens") {
    s.box(0.2, 0.004, 0.004, r, [0, -0.01, 0.02]);
    for (const x of [-0.06, 0.06]) {
      s.bev(0.075, 0.12, 0.03, c, [x, -0.09, 0.03]);
      s.bev(0.03, 0.05, 0.03, c, [x + (x < 0 ? 0.045 : -0.045), -0.08, 0.03], [0, 0, x < 0 ? -0.4 : 0.4]);
      s.bev(0.08, 0.03, 0.034, r, [x, -0.16, 0.03]);
    }
  } else {
    s.box(0.2, 0.004, 0.004, r, [0, -0.01, 0.02]);
    for (const x of [-0.06, 0.06]) {
      s.bev(0.06, 0.18, 0.03, c, [x, -0.1, 0.03]);
      s.bev(0.09, 0.055, 0.03, c, [x + (x < 0 ? -0.015 : 0.015), -0.205, 0.03]);
      s.bev(0.064, 0.03, 0.034, r, [x, -0.025 + WORK.layer, 0.03]);
      s.bev(0.03, 0.04, 0.034, r, [x + (x < 0 ? -0.04 : 0.04), -0.205, 0.03]);
    }
  }
}

function sewn(s: Shape, w: Work): void {
  const c = hex(w.colour);
  const r = shade(c, 0.35);
  const t = 0.016;
  if (w.work === "tote_bag") {
    for (const x of [-0.06, 0.06]) s.box(0.02, 0.12, 0.006, shade(c, -0.25), [x, -0.04, 0.02]);
    s.bev(0.22, 0.25, 0.04, c, [0, -0.22, 0.035]);
    s.box(0.12, 0.08, 0.002, r, [0, -0.2, 0.056]);
  } else if (w.work === "cushion_cover") {
    for (const side of [-1, 1]) s.box(0.3, 0.2, t, side < 0 ? c : shade(c, -0.12), [0, -0.1, side * (t / 2 + 0.012)]);
    s.box(0.3, t, 0.04, c, [0, 0.012, 0]);
    for (let k = 0; k < 3; k++) s.box(0.3 + 2 * WORK.layer, 0.012, t + 0.002, r, [0, -0.05 - k * 0.05, t / 2 + 0.012]);
  } else if (w.work === "apron") {
    s.box(0.004, 0.08, 0.004, shade(c, -0.25), [-0.04, -0.03, 0.02], [0, 0, 0.4]);
    s.box(0.004, 0.08, 0.004, shade(c, -0.25), [0.04, -0.03, 0.02], [0, 0, -0.4]);
    s.bev(0.14, 0.12, 0.012, c, [0, -0.13, 0.025]);
    s.bev(0.26, 0.24, 0.012, c, [0, -0.3, 0.025]);
    s.box(0.12, 0.08, 0.002, r, [0, -0.32, 0.032]);
    s.box(0.3, 0.02 + 2 * WORK.layer, 0.014, shade(c, -0.25), [0, -0.19, 0.025]);
  } else {
    s.box(0.004, 0.05, 0.004, shade(c, -0.25), [0, -0.02, 0.02]);
    s.bev(0.14, 0.11, 0.04, c, [0, -0.1, 0.03]);
    s.box(0.14 + 2 * WORK.layer, 0.016, 0.042, shade(c, -0.25), [0, -0.05, 0.03]);
    s.box(0.02, 0.02, 0.004, r, [0, -0.05, 0.052]);
  }
}

export function buildWork(w: Work): THREE.Group {
  const s = new Shape();
  const rnd = seeded(w.made_at + w.work.length * 97 + w.colour.length * 13);
  if (w.hobby === "painting") painting(s, w, rnd);
  else if (w.hobby === "jigsaw") jigsaw(s, w, rnd);
  else if (w.hobby === "calligraphy") calligraphy(s, w, rnd);
  else if (w.hobby === "pottery") pot(s, w);
  else if (w.hobby === "wood_carving") carving(s, w);
  else if (w.hobby === "scale_model") model(s, w);
  else if (w.hobby === "block_building") blocks(s, w);
  else if (w.hobby === "jewellery") jewellery(s, w, rnd);
  else if (w.hobby === "origami") origami(s, w);
  else if (w.hobby === "knitting") knitted(s, w);
  else if (w.hobby === "sewing") sewn(s, w);
  s.group.name = `work.${w.hobby}.${w.work}`;
  return s.group;
}
