import * as THREE from "three";
import { worldJoint, type Mark, type Solved } from "../anim/frame";
import { ISO, SCREEN_UP } from "../scene/camera";
import { BRAND, CUES } from "../scene/theme";
import { haloMaterial } from "./glow";
import { text } from "./glyph";

export const MARK_SIZE = {
  world: 0.3,
  minPx: 26,
  head: 0.13,
  clear: 0.22,
  ring: 0.07,
  plate: 0.94,
  order: 30,
};

export const MARK_COLORS = {
  think: CUES.think,
  talk: CUES.talk,
  queue: CUES.queue,
  lock: CUES.lock,
  zzz: CUES.zzz,
  doze: CUES.zzz,
  question: CUES.question,
  idea: CUES.idea,
  orb: CUES.alert,
  plate: BRAND.background,
  shine: BRAND.foreground,
};

export type MarkView = { quaternion: THREE.Quaternion; perPx: number };

export const DEFAULT_VIEW: MarkView = { quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(ISO, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))), perPx: 14 / 1440 };

export function markScale(perPx: number): number {
  return Math.max(MARK_SIZE.world, MARK_SIZE.minPx * perPx);
}

type Paint = THREE.MeshBasicMaterial;

function paint(color: string, opacity = 1): Paint {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  m.userData.baseOpacity = opacity;
  return m;
}

function flat(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, name = "fx.mark"): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, 0);
  o.name = name;
  o.castShadow = false;
  o.receiveShadow = false;
  o.frustumCulled = false;
  return o;
}

export function strokeGeometry(pts: [number, number][], width: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const h = width / 2;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    const nx = -uy * h;
    const ny = ux * h;
    const sx = ax - ux * h;
    const sy = ay - uy * h;
    const ex = bx + ux * h;
    const ey = by + uy * h;
    pos.push(sx + nx, sy + ny, 0, sx - nx, sy - ny, 0, ex - nx, ey - ny, 0, sx + nx, sy + ny, 0, ex - nx, ey - ny, 0, ex + nx, ey + ny, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function roundRect(w: number, h: number, r: number, tail = 0): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  if (tail > 0) {
    s.lineTo(-w / 2 + r + tail * 0.2, -h / 2);
    s.lineTo(-w / 2 + r - tail * 0.25, -h / 2 - tail);
    s.lineTo(-w / 2 + r + tail * 1.05, -h / 2);
  }
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

type Built = { group: THREE.Group; width: number; update(m: Mark, time: number): void };

function badge(name: string, accent: string): { group: THREE.Group; body: THREE.Group } {
  const group = new THREE.Group();
  group.name = `fx.mark.${name}`;
  group.add(flat(new THREE.CircleGeometry(0.5, 48), paint(MARK_COLORS.plate, MARK_SIZE.plate), 0, 0, "fx.mark.plate"));
  group.add(flat(new THREE.RingGeometry(0.5 - MARK_SIZE.ring, 0.5, 48), paint(accent), 0, 0, "fx.mark.ring"));
  const body = new THREE.Group();
  body.name = "fx.mark.glyph";
  group.add(body);
  return { group, body };
}

function think(): Built {
  const { group, body } = badge("think", MARK_COLORS.think);
  const dots = [-1, 0, 1].map((i) => {
    const d = flat(new THREE.CircleGeometry(0.085, 20), paint(MARK_COLORS.think), i * 0.21, -0.02);
    body.add(d);
    return d;
  });
  return {
    group,
    width: 1,
    update(_m, time) {
      dots.forEach((d, i) => {
        const on = 0.5 + 0.5 * Math.sin(time * 5 - i * 1.1);
        d.scale.setScalar(0.8 + 0.3 * on);
        d.position.y = -0.02 + 0.05 * on;
        (d.material as Paint).opacity = 0.55 + 0.45 * on;
      });
    },
  };
}

function talk(): Built {
  const group = new THREE.Group();
  group.name = "fx.mark.talk";
  const w = 1.24;
  const h = 0.86;
  const o = MARK_SIZE.ring;
  group.add(flat(new THREE.ShapeGeometry(roundRect(w + o * 2, h + o * 2, 0.3 + o, 0.26), 8), paint(MARK_COLORS.talk), 0, 0, "fx.mark.ring"));
  group.add(flat(new THREE.ShapeGeometry(roundRect(w, h, 0.3, 0.17), 8), paint(MARK_COLORS.plate, 1), 0.004, 0.012, "fx.mark.plate"));
  const lines = [0.66, 0.4].map((lw, i) => {
    const l = flat(new THREE.ShapeGeometry(roundRect(lw, 0.13, 0.065), 6), paint(MARK_COLORS.talk), 0, 0.12 - i * 0.24);
    l.geometry.translate(lw / 2, 0, 0);
    l.position.x = -0.38;
    group.add(l);
    return { l, lw };
  });
  return {
    group,
    width: w + 0.2,
    update(_m, time) {
      const k = (time * 0.6) % 1;
      lines[1].l.scale.x = 0.5 + 0.5 * Math.min(1, k * 1.6);
    },
  };
}

function queue(): Built {
  const { group, body } = badge("queue", MARK_COLORS.queue);
  const ink = paint(MARK_COLORS.queue);
  let shown = -1;
  return {
    group,
    width: 1,
    update(m) {
      const n = Math.max(1, Math.min(99, Math.round(m.n ?? 1)));
      if (n === shown) return;
      shown = n;
      body.clear();
      const t = text(String(n), n > 9 ? 0.4 : 0.46, ink, 0.26);
      t.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.name = "fx.mark.glyph";
        mesh.renderOrder = MARK_SIZE.order + 100;
        mesh.frustumCulled = false;
      });
      body.add(t);
    },
  };
}

function lock(): Built {
  const { group, body } = badge("lock", MARK_COLORS.lock);
  const gold = paint(MARK_COLORS.lock);
  body.add(flat(new THREE.ShapeGeometry(roundRect(0.46, 0.34, 0.06), 6), gold, 0, -0.1));
  body.add(flat(new THREE.RingGeometry(0.1, 0.165, 28, 1, 0, Math.PI), gold, 0, 0.07));
  for (const sx of [-1, 1]) body.add(flat(new THREE.PlaneGeometry(0.065, 0.08), gold, sx * 0.1325, 0.07));
  body.add(flat(new THREE.CircleGeometry(0.045, 16), paint(MARK_COLORS.plate), 0, -0.08));
  body.add(flat(new THREE.PlaneGeometry(0.03, 0.08), paint(MARK_COLORS.plate), 0, -0.14));
  return {
    group,
    width: 1,
    update(_m, time) {
      gold.opacity = 0.82 + 0.18 * (0.5 + 0.5 * Math.sin(time * 4));
    },
  };
}

const Z_SHAPE: [number, number][] = [
  [-0.5, 0.5],
  [0.5, 0.5],
  [0.5, 0.27],
  [-0.1, -0.27],
  [0.5, -0.27],
  [0.5, -0.5],
  [-0.5, -0.5],
  [-0.5, -0.27],
  [0.1, 0.27],
  [-0.5, 0.27],
];

export function zGeometry(outline = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape(Z_SHAPE.map(([x, y]) => new THREE.Vector2(x, y)));
  if (!outline) return new THREE.ShapeGeometry(shape);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const g = new THREE.ShapeGeometry(shape);
    g.translate(Math.cos(a) * outline, Math.sin(a) * outline, 0);
    parts.push(g.toNonIndexed());
  }
  const pos = parts.flatMap((g) => [...(g.attributes.position.array as Float32Array)]);
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return out;
}

function zzz(): Built {
  const group = new THREE.Group();
  group.name = "fx.mark.zzz";
  const edgeGeo = zGeometry(0.11);
  const inkGeo = zGeometry();
  const zs = [0, 1, 2].map(() => {
    const g = new THREE.Group();
    g.add(flat(edgeGeo, paint(MARK_COLORS.plate), 0, 0, "fx.mark.plate"));
    g.add(flat(inkGeo, paint(MARK_COLORS.zzz), 0, 0, "fx.mark.glyph"));
    group.add(g);
    return g;
  });
  return {
    group,
    width: 1,
    update(_m, time) {
      zs.forEach((g, i) => {
        const k = (time / 2.4 + i / 3) % 1;
        g.position.set(-0.35 + k * 1.5 + 0.1 * Math.sin(k * Math.PI * 2), -0.55 + k * 2.5, 0);
        g.scale.setScalar(0.42 + k * 0.42);
        const a = Math.min(1, k / 0.15) * (1 - Math.max(0, (k - 0.75) / 0.25));
        const v = a * group.userData.alpha;
        ((g.children[0] as THREE.Mesh).material as Paint).opacity = 1 - Math.pow(1 - Math.min(0.999, v), 1 / 12);
        ((g.children[1] as THREE.Mesh).material as Paint).opacity = v;
      });
    },
  };
}

export const DOZE = { count: 3, period: 3.4, rise: 1.9, drift: 0.9, sway: 0.08, size: [0.3, 0.58] as [number, number], alpha: 0.72, grow: 0.15, fade: 0.7 };

function doze(): Built {
  const group = new THREE.Group();
  group.name = "fx.mark.doze";
  const ink = new THREE.InstancedMesh(zGeometry(), paint(MARK_COLORS.doze, DOZE.alpha), DOZE.count);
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
    update(_m, time) {
      for (let i = 0; i < DOZE.count; i++) {
        const k = (time / DOZE.period + i / DOZE.count) % 1;
        const life = Math.min(1, k / DOZE.grow) * (1 - Math.max(0, (k - DOZE.fade) / (1 - DOZE.fade)));
        const size = (DOZE.size[0] + (DOZE.size[1] - DOZE.size[0]) * k) * life;
        p.set(-0.3 + k * DOZE.drift + DOZE.sway * Math.sin(k * Math.PI * 2), -0.5 + k * DOZE.rise, 0);
        ink.setMatrixAt(i, m.compose(p, q, v.setScalar(Math.max(1e-4, size))));
      }
      ink.instanceMatrix.needsUpdate = true;
    },
  };
}

function question(): Built {
  const { group, body } = badge("question", MARK_COLORS.question);
  const ink = paint(MARK_COLORS.question);
  body.add(
    flat(
      strokeGeometry(
        [
          [-0.13, 0.12],
          [-0.13, 0.22],
          [0.13, 0.22],
          [0.13, 0.04],
          [0, 0.04],
          [0, -0.07],
        ],
        0.1,
      ),
      ink,
    ),
  );
  body.add(flat(new THREE.CircleGeometry(0.06, 16), ink, 0, -0.21));
  return { group, width: 1, update() {} };
}

function idea(): Built {
  const { group, body } = badge("idea", MARK_COLORS.idea);
  const bulb = paint(MARK_COLORS.idea);
  body.add(flat(new THREE.CircleGeometry(0.15, 28), bulb, 0, 0.07));
  body.add(flat(new THREE.PlaneGeometry(0.13, 0.1), bulb, 0, -0.1));
  body.add(flat(new THREE.PlaneGeometry(0.11, 0.035), paint(MARK_COLORS.plate), 0, -0.1));
  body.add(flat(new THREE.PlaneGeometry(0.09, 0.04), bulb, 0, -0.18));
  const rays = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (0.1 + (i / 4) * 0.8);
    const r = flat(strokeGeometry([
      [Math.cos(a) * 0.24, Math.sin(a) * 0.24],
      [Math.cos(a) * 0.33, Math.sin(a) * 0.33],
    ], 0.045), bulb);
    r.position.y = 0.07;
    rays.add(r);
  }
  body.add(rays);
  return {
    group,
    width: 1,
    update(_m, time) {
      rays.scale.setScalar(0.92 + 0.1 * Math.sin(time * 8));
    },
  };
}

function orbRed(): Built {
  const { group, body } = badge("orb_red", MARK_COLORS.orb);
  const bloom = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), haloMaterial(MARK_COLORS.orb));
  const bm = bloom.material as THREE.ShaderMaterial;
  bm.depthTest = false;
  bm.uniforms.uStrength.value = 1.2;
  bloom.name = "fx.mark.bloom";
  bloom.renderOrder = MARK_SIZE.order - 1;
  bloom.frustumCulled = false;
  group.add(bloom);
  const orb = flat(new THREE.CircleGeometry(0.25, 32), paint(MARK_COLORS.orb), 0, 0);
  const core = flat(new THREE.CircleGeometry(0.11, 24), paint(BRAND.pink), 0, 0);
  const shine = flat(new THREE.CircleGeometry(0.05, 16), paint(MARK_COLORS.shine, 0.9), -0.08, 0.09);
  body.add(orb, core, shine);
  return {
    group,
    width: 1,
    update(m, time) {
      const p = 0.5 + 0.5 * Math.sin(time * 10);
      orb.scale.setScalar(0.9 + 0.14 * p * Math.min(1, m.k));
      bm.uniforms.uStrength.value = (0.8 + 0.6 * p) * (group.userData.alpha ?? 1);
    },
  };
}

const BUILD: Record<Mark["kind"], (() => Built) | null> = {
  think,
  talk,
  queue,
  lock,
  zzz,
  doze,
  question,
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
    const m = mesh.material as Paint;
    if (!(m as THREE.MeshBasicMaterial).isMeshBasicMaterial) return;
    m.opacity = (m.userData.baseOpacity ?? 1) * a;
  });
}

export function warmMarks(): THREE.Group {
  const group = new THREE.Group();
  group.name = "marks.warm";
  for (const make of Object.values(BUILD)) {
    if (!make) continue;
    const b = make();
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

function popIn(k: number): number {
  const c = 1.70158;
  const x = k - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

export type MarkLayer = { group: THREE.Group; update(s: Solved | null, time: number): void; frame(view: MarkView): void; shown(): { kind: string; at: THREE.Vector3; size: number }[] };

export function markLayer(): MarkLayer {
  const group = new THREE.Group();
  group.name = "marks";
  const built = new Map<string, Built>();
  const anchor = new THREE.Vector3();
  let active: { b: Built; k: number }[] = [];
  let view: MarkView = DEFAULT_VIEW;
  const up = SCREEN_UP.y;
  const place = () => {
    const s = markScale(view.perPx);
    const total = active.reduce((a, { b }) => a + b.width, 0) + Math.max(0, active.length - 1) * 0.15;
    let x = -total / 2;
    for (const { b, k } of active) {
      const grow = 0.55 + 0.45 * popIn(Math.min(1, k));
      const size = s * grow;
      const lift = (MARK_SIZE.clear + s * 0.5) / up;
      b.group.quaternion.copy(view.quaternion);
      b.group.position.set(anchor.x, anchor.y + lift, anchor.z);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(view.quaternion);
      b.group.position.addScaledVector(right, (x + b.width / 2) * s);
      b.group.scale.setScalar(size);
      x += b.width + 0.15;
    }
  };
  return {
    group,
    update(s, time) {
      for (const b of built.values()) b.group.visible = false;
      active = [];
      if (!s) return;
      anchor.copy(worldJoint(s, "head", [0, MARK_SIZE.head, 0]));
      for (const m of s.marks) {
        const make = BUILD[m.kind];
        if (!make) continue;
        let b = built.get(m.kind);
        if (!b) {
          b = make();
          layered(b.group);
          built.set(m.kind, b);
          group.add(b.group);
        }
        const k = Math.min(1, Math.max(0, m.k)) * s.opacity;
        alpha(b.group, Math.min(1, k * 1.6));
        b.update(m, time);
        if (b.group.visible) active.push({ b, k });
      }
      place();
    },
    frame(v) {
      view = v;
      place();
    },
    shown: () => active.map(({ b }) => ({ kind: b.group.name.replace("fx.mark.", ""), at: b.group.position.clone(), size: b.group.scale.x })),
  };
}
