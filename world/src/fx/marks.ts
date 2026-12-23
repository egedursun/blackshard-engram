import * as THREE from "three";
import { worldJoint, type Mark, type Solved } from "../anim/frame";
import { ISO } from "../scene/camera";
import { BRAND, CUES } from "../scene/theme";
import { C } from "../items/kit";
import { fade, fxMat } from "./glow";
import { text } from "./glyph";

export const MARK_LIFT = 0.42;
export const MARK_COLORS = {
  think: CUES.think,
  talk: CUES.talk,
  ink: BRAND.card,
  queue: CUES.queue,
  lock: CUES.lock,
  zzz: CUES.zzz,
  question: CUES.question,
  idea: CUES.idea,
  orb: CUES.alert,
  metal: C.steel,
};

function billboard(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `fx.mark.${name}`;
  return g;
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, name = "fx.mark"): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.name = name;
  o.castShadow = false;
  return o;
}

type Built = { group: THREE.Group; update(m: Mark, time: number): void };

function think(): Built {
  const group = billboard("think");
  const dots = [0, 1, 2].map((i) => {
    const mat = fxMat(MARK_COLORS.think, 1.4);
    const d = mesh(new THREE.SphereGeometry(0.035, 14, 10), mat, (i - 1) * 0.1, 0, 0);
    group.add(d);
    return d;
  });
  return {
    group,
    update(_m, time) {
      dots.forEach((d, i) => {
        const on = 0.5 + 0.5 * Math.sin(time * 5 - i * 1.1);
        d.scale.setScalar(0.75 + 0.35 * on);
        (d.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5 + 1.6 * on;
      });
    },
  };
}

function balloonShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(-0.02, -h / 2);
  s.lineTo(-0.07, -h / 2 - 0.07);
  s.lineTo(0.05, -h / 2);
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

function talk(): Built {
  const group = billboard("talk");
  const body = mesh(new THREE.ExtrudeGeometry(balloonShape(0.36, 0.22, 0.07), { depth: 0.02, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: MARK_COLORS.talk, roughness: 0.4, emissive: MARK_COLORS.talk, emissiveIntensity: 0.35 }));
  group.add(body);
  const lines = [0.2, 0.15, 0.1].map((w, i) => {
    const l = mesh(new THREE.BoxGeometry(w, 0.022, 0.01), new THREE.MeshStandardMaterial({ color: MARK_COLORS.ink, roughness: 0.5 }), -0.01, 0.05 - i * 0.05, 0.024);
    group.add(l);
    return l;
  });
  return {
    group,
    update(_m, time) {
      lines.forEach((l, i) => (l.scale.x = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(time * 3.2 + i * 1.7))));
    },
  };
}

function queue(): Built {
  const group = billboard("queue");
  group.add(mesh(new THREE.CircleGeometry(0.13, 32), new THREE.MeshStandardMaterial({ color: MARK_COLORS.queue, roughness: 0.4, emissive: MARK_COLORS.queue, emissiveIntensity: 0.6, side: THREE.DoubleSide })));
  const ink = new THREE.MeshStandardMaterial({ color: MARK_COLORS.ink, roughness: 0.4 });
  const holder = new THREE.Group();
  holder.position.z = 0.01;
  group.add(holder);
  let shown = -1;
  return {
    group,
    update(m) {
      const n = Math.max(1, Math.min(99, Math.round(m.n ?? 1)));
      if (n === shown) return;
      shown = n;
      holder.clear();
      holder.add(text(String(n), 0.12, ink, 0.2));
    },
  };
}

function lock(): Built {
  const group = billboard("lock");
  const gold = fxMat(MARK_COLORS.lock, 1.1);
  group.add(mesh(new THREE.BoxGeometry(0.2, 0.16, 0.05), gold, 0, -0.04, 0));
  group.add(mesh(new THREE.TorusGeometry(0.065, 0.018, 10, 24, Math.PI), gold, 0, 0.04, 0));
  for (const sx of [-1, 1]) group.add(mesh(new THREE.BoxGeometry(0.036, 0.05, 0.036), gold, sx * 0.065, 0.025, 0));
  group.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12), new THREE.MeshStandardMaterial({ color: MARK_COLORS.ink }), 0, -0.03, 0.03, "fx.mark"));
  (group.children[group.children.length - 1] as THREE.Mesh).rotation.x = Math.PI / 2;
  return {
    group,
    update(_m, time) {
      gold.emissiveIntensity = 0.8 + 0.6 * (0.5 + 0.5 * Math.sin(time * 4));
    },
  };
}

function zzz(): Built {
  const group = billboard("zzz");
  const mat = fxMat(MARK_COLORS.zzz, 1.2, 0.95);
  const zs = [0, 1, 2].map((i) => {
    const z = text("Z", 0.07 + i * 0.03, mat, 0.22);
    group.add(z);
    return z;
  });
  return {
    group,
    update(_m, time) {
      zs.forEach((z, i) => {
        const k = (time / 2.4 + i / 3) % 1;
        z.position.set(0.05 + k * 0.12, k * 0.34, 0);
        z.scale.setScalar(0.6 + k * 0.8);
      });
    },
  };
}

function question(): Built {
  const group = billboard("question");
  group.add(text("?", 0.2, fxMat(MARK_COLORS.question, 1.4), 0.22));
  return { group, update() {} };
}

function idea(): Built {
  const group = billboard("idea");
  const bulb = fxMat(MARK_COLORS.idea, 1.6);
  group.add(mesh(new THREE.SphereGeometry(0.07, 18, 14), bulb, 0, 0.03, 0));
  group.add(mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.05, 14), new THREE.MeshStandardMaterial({ color: MARK_COLORS.metal, metalness: 0.5, roughness: 0.3 }), 0, -0.05, 0));
  const rays = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const r = mesh(new THREE.BoxGeometry(0.05, 0.012, 0.01), bulb, Math.cos(a) * 0.13, 0.03 + Math.sin(a) * 0.13, 0);
    r.rotation.z = a;
    rays.add(r);
  }
  group.add(rays);
  return {
    group,
    update(_m, time) {
      rays.scale.setScalar(0.9 + 0.15 * Math.sin(time * 8));
    },
  };
}

function orbRed(): Built {
  const group = billboard("orb_red");
  const glow = fxMat(MARK_COLORS.orb, 2.2, 0.9);
  const o = mesh(new THREE.SphereGeometry(0.09, 20, 16), glow);
  group.add(o);
  return {
    group,
    update(m, time) {
      o.scale.setScalar(0.8 + 0.25 * Math.sin(time * 10) * m.k);
    },
  };
}

const BUILD: Record<Mark["kind"], () => Built> = {
  think,
  talk,
  queue,
  lock,
  zzz,
  question,
  idea,
  orb_red: orbRed,
  wave: () => ({ group: billboard("wave"), update() {} }),
};

export type MarkLayer = { group: THREE.Group; update(s: Solved | null, time: number): void };

export function markLayer(): MarkLayer {
  const group = new THREE.Group();
  group.name = "marks";
  const built = new Map<string, Built>();
  const look = new THREE.Vector3();
  return {
    group,
    update(s, time) {
      for (const b of built.values()) b.group.visible = false;
      if (!s) return;
      const head = worldJoint(s, "head", [0, 0.25, 0]);
      for (const m of s.marks) {
        let b = built.get(m.kind);
        if (!b) {
          b = BUILD[m.kind]();
          built.set(m.kind, b);
          group.add(b.group);
        }
        const k = Math.min(1, Math.max(0, m.k)) * s.opacity;
        b.group.position.set(head.x, head.y + MARK_LIFT * (0.7 + 0.3 * k), head.z);
        b.group.lookAt(look.copy(b.group.position).add(ISO));
        b.group.scale.setScalar(0.4 + 0.6 * k);
        b.update(m, time);
        fade(b.group, k);
      }
    },
  };
}
