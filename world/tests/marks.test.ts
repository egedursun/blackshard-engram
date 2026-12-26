import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { worldJoint, type Mark, type MarkKind } from "../src/anim/frame";
import { animScript } from "../src/anim/scripts";
import { applyPose } from "../src/character/pose";
import { BODIES, HAIR_STYLES, OUTFITS, type HairStyle } from "../src/character/outfit";
import { buildRig, type Rig } from "../src/character/rig";
import { buildRobotRig } from "../src/character/robot";
import { CAPSULE, capsuleLayer, capsuleSize } from "../src/fx/capsule";
import { pixelText } from "../src/fx/glyph";
import { titleLayer, TITLE } from "../src/fx/title";
import { MARK_TONE } from "../src/fx/mark-rules";
import { DEFAULT_VIEW, MARK_COLORS, MARK_GLYPHS, MARK_MOTION, MARK_PLATE, MARK_SIZE, markGrow, markLayer, markScale } from "../src/fx/marks";
import { FOLLOW_WIDTH, SCREEN_UP } from "../src/scene/camera";
import { BRAND, CUES, contrast } from "../src/scene/theme";

const KINDS: MarkKind[] = ["think", "talk", "queue", "lock", "zzz", "question", "idea", "orb_red"];
const BADGES: MarkKind[] = ["think", "talk", "queue", "lock", "question", "idea", "orb_red"];
const ACCENT: Partial<Record<MarkKind, string>> = { think: BRAND.violet, talk: BRAND.cyan, queue: BRAND.warning, lock: BRAND.warning, question: BRAND.cyan, idea: BRAND.warning, orb_red: BRAND.destructive };
const GLOWING: MarkKind[] = ["idea", "orb_red"];
const DEFAULT_PX = FOLLOW_WIDTH / 1440;
const HOUSE_PX = 64 / 1440;
const WCAG_GRAPHIC = 3;

function solved(marks: Mark[]) {
  const f = animScript({ id: "think", body: "male" }).cast[0].actor.at(2);
  return { ...f, marks, opacity: 1 };
}

function shown(kind: MarkKind, perPx = DEFAULT_PX, n?: number, time = 1.3, reducedMotion = false) {
  const layer = markLayer({ reducedMotion });
  layer.update(solved([{ kind, k: 1, n }]), time);
  layer.frame({ quaternion: new THREE.Quaternion(), perPx });
  const g = layer.group.children.find((c) => c.visible)!;
  return { layer, g };
}

function meshesOf(g: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

function inkOf(g: THREE.Object3D): THREE.Mesh {
  return meshesOf(g).find((m) => m.name !== "fx.mark.bloom")!;
}

const BYTE = 1.5 / 255;

function colours(m: THREE.Mesh): { has(hex: string): boolean; tinted(hex: string, lift: number): boolean } {
  const c = m.geometry.getAttribute("color");
  const seen: THREE.Color[] = [];
  for (let i = 0; i < c.count; i++) if (c.getW(i) > 0.01) seen.push(new THREE.Color().setRGB(c.getX(i), c.getY(i), c.getZ(i)).convertLinearToSRGB());
  return {
    has(hex: string) {
      const t = new THREE.Color(hex).convertLinearToSRGB();
      return seen.some((s) => Math.abs(s.r - t.r) < BYTE && Math.abs(s.g - t.g) < BYTE && Math.abs(s.b - t.b) < BYTE);
    },
    tinted(hex: string, lift: number) {
      const a = new THREE.Color(hex).convertLinearToSRGB();
      return seen.some((s) => {
        const k = a.r < 1 ? (s.r - a.r) / (1 - a.r) : a.g < 1 ? (s.g - a.g) / (1 - a.g) : (s.b - a.b) / (1 - a.b);
        if (k < -BYTE || k > lift + BYTE) return false;
        return [s.r - a.r - k * (1 - a.r), s.g - a.g - k * (1 - a.g), s.b - a.b - k * (1 - a.b)].every((d) => Math.abs(d) < 2 * BYTE);
      });
    },
  };
}

function snapshot(g: THREE.Object3D): string {
  return meshesOf(g)
    .map((m) => {
      const bloom = (m.material as THREE.ShaderMaterial).uniforms?.uStrength?.value ?? 0;
      const inst = (m as THREE.InstancedMesh).isInstancedMesh ? [...(m as THREE.InstancedMesh).instanceMatrix.array] : [];
      return JSON.stringify([[...m.geometry.getAttribute("position").array], [...(m.geometry.getAttribute("color")?.array ?? [])], inst, bloom]);
    })
    .join("|");
}

describe("overhead marker system", () => {
  it("builds every mark kind as a screen-facing badge that never casts a shadow and draws on top", () => {
    for (const kind of KINDS) {
      const { g } = shown(kind, DEFAULT_PX, 3);
      expect(g, kind).toBeTruthy();
      const meshes = meshesOf(g);
      for (const m of meshes) {
        expect(m.castShadow, `${kind} ${m.name}`).toBe(false);
        expect((m.material as THREE.Material).depthTest, `${kind} ${m.name}`).toBe(false);
      }
      expect(meshes.length, kind).toBeGreaterThan(0);
    }
  });

  it("draws every mark in one merged call, plus one glow for the idea bulb and the alert", () => {
    for (const kind of [...KINDS, "doze" as MarkKind]) {
      const layer = markLayer();
      layer.update(solved([{ kind, k: 1, n: 12 }]), 1.3);
      const g = layer.group.getObjectByName(`fx.mark.${kind}`)!;
      const meshes = meshesOf(g);
      expect(meshes.length, kind).toBe(GLOWING.includes(kind) ? 2 : 1);
      expect(meshes.filter((m) => m.name === "fx.mark.bloom").length, kind).toBe(GLOWING.includes(kind) ? 1 : 0);
    }
  });

  it("keeps at least the minimum on-screen size at the default zoom and when zoomed out to the house", () => {
    for (const perPx of [DEFAULT_PX, HOUSE_PX, MARK_SIZE.world / 40]) {
      const px = markScale(perPx) / perPx;
      expect(px).toBeGreaterThanOrEqual(24);
      expect(markScale(perPx) / perPx).toBeGreaterThanOrEqual(MARK_SIZE.minPx - 1e-6);
    }
    const atDefault = markScale(DEFAULT_PX) / DEFAULT_PX;
    expect(atDefault).toBeGreaterThanOrEqual(26);
    expect(atDefault).toBeLessThanOrEqual(34);
    for (const kind of KINDS.filter((k) => k !== "zzz" && k !== "talk")) {
      const { g } = shown(kind, HOUSE_PX);
      const box = new THREE.Box3().setFromObject(inkOf(g));
      const diameter = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
      expect(diameter / HOUSE_PX, kind).toBeGreaterThanOrEqual(24);
    }
  });

  it("sits on a dark plate with a dark keyline, its glyph in the brand colour of its cue", () => {
    expect(MARK_COLORS.plate).toBe(BRAND.background);
    for (const kind of BADGES) {
      const { g } = shown(kind, DEFAULT_PX, 3);
      const c = colours(inkOf(g));
      expect(c.has(BRAND.background), kind).toBe(true);
      if (kind === "orb_red") expect(c.has(BRAND.foreground), kind).toBe(true);
      else expect(c.tinted(ACCENT[kind]!, MARK_TONE.inkTop), kind).toBe(true);
    }
    expect(colours(inkOf(shown("idea").g)).has(BRAND.muted)).toBe(true);
  });

  it("gives every glyph at least the WCAG contrast for graphics against its face", () => {
    for (const kind of BADGES.filter((k) => k !== "orb_red")) expect(contrast(ACCENT[kind]!, MARK_COLORS.face), kind).toBeGreaterThanOrEqual(WCAG_GRAPHIC);
    expect(contrast(CUES.zzz, MARK_COLORS.plate)).toBeGreaterThanOrEqual(WCAG_GRAPHIC);
    expect(contrast(MARK_COLORS.shine, BRAND.destructive)).toBeGreaterThanOrEqual(2);
  });

  it("gives the stop alert and the idea bulb a square, additive glow", () => {
    for (const kind of GLOWING) {
      const { g } = shown(kind);
      const bloom = g.getObjectByName("fx.mark.bloom") as THREE.Mesh;
      expect(bloom, kind).toBeTruthy();
      const m = bloom.material as THREE.ShaderMaterial;
      expect(m.blending).toBe(THREE.AdditiveBlending);
      expect(m.fragmentShader).toContain("max(q.x, q.y)");
      expect(m.fragmentShader).not.toContain("length(");
      expect(m.uniforms.uStrength.value, kind).toBeGreaterThan(0);
    }
  });

  it("draws the talk balloon as left-aligned text lines whose second line types out", () => {
    const lines = MARK_GLYPHS.talk.filter((r) => r.includes("#"));
    expect(lines.length).toBe(2);
    expect(lines.map((r) => r.indexOf("#"))).toEqual([0, 0]);
    expect(lines[1].lastIndexOf("#")).toBeLessThan(lines[0].lastIndexOf("#"));
    const lit = (t: number) => {
      const c = inkOf(shown("talk", DEFAULT_PX, undefined, t).g).geometry.getAttribute("color");
      let n = 0;
      for (let i = 0; i < c.count; i++) if (c.getW(i) > 0.5) n++;
      return n;
    };
    const counts = new Set([0.1, 0.4, 0.7, 1.0, 1.2].map((k) => lit(k * MARK_MOTION.beat)));
    expect(counts.size).toBeGreaterThan(2);
  });

  it("rises two to three separate Z's for sleep", () => {
    const layer = markLayer();
    layer.update(solved([{ kind: "zzz", k: 1 }]), 0.7);
    layer.frame({ quaternion: new THREE.Quaternion(), perPx: DEFAULT_PX });
    const g = layer.group.getObjectByName("fx.mark.zzz")!;
    const m = inkOf(g);
    const pos = m.geometry.getAttribute("position");
    const col = m.geometry.getAttribute("color");
    const per = pos.count / MARK_MOTION.zzz.count;
    const zs: number[] = [];
    for (let z = 0; z < MARK_MOTION.zzz.count; z++) {
      let a = 0;
      let y = 0;
      for (let v = z * per; v < (z + 1) * per; v++) {
        a = Math.max(a, col.getW(v));
        y += pos.getY(v) / per;
      }
      if (a > 0.05) zs.push(y);
    }
    expect(zs.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.4);
    expect(colours(m).has(BRAND.lavender)).toBe(true);
  });

  it("emits the sleep Z's through the marker system", () => {
    const run = animScript({ id: "sleep", body: "male" });
    const f = run.cast[0].actor.at(run.length * 0.5);
    expect(f.marks.map((m) => m.kind)).toContain("zzz");
  });

  it("redraws the queue number when it changes and caps it at 99", () => {
    const layer = markLayer();
    const at = (n: number) => {
      layer.update(solved([{ kind: "queue", k: 1, n }]), 1);
      return inkOf(layer.group.getObjectByName("fx.mark.queue")!).geometry.getAttribute("position").count;
    };
    const one = at(1);
    const twelve = at(12);
    expect(twelve).toBeGreaterThan(one);
    expect(at(250)).toBe(at(99));
  });
});

describe("one family of overhead marks", () => {
  const face = 2 * (MARK_PLATE.half - MARK_PLATE.rim - MARK_PLATE.inset);

  it("shares one plate silhouette and one tail across every badge", () => {
    const boxes = BADGES.map((kind) => {
      const { layer, g } = shown(kind, DEFAULT_PX, 3);
      const m = inkOf(g);
      m.geometry.computeBoundingBox();
      return { kind, box: m.geometry.boundingBox!, depth: layer.shown()[0].depth };
    });
    const ref = boxes[1];
    for (const b of boxes) {
      expect(b.box.max.x - b.box.min.x, b.kind).toBeCloseTo(1, 6);
      expect(b.box.max.y, b.kind).toBeCloseTo(ref.box.max.y, 6);
      if (b.kind !== "think") expect(b.depth, b.kind).toBeCloseTo(ref.depth, 6);
    }
    expect(boxes[0].depth).toBeGreaterThan(ref.depth);
  });

  it("draws every glyph on one pixel grid that fits inside the face", () => {
    const glyphs = { ...MARK_GLYPHS, queue: pixelText("99") } as Record<string, string[]>;
    for (const [name, bitmap] of Object.entries(glyphs)) {
      if (name === "z") continue;
      const cols = Math.max(...bitmap.map((r) => r.length));
      expect(cols * MARK_PLATE.cell, name).toBeLessThanOrEqual(face);
      expect(bitmap.length * MARK_PLATE.cell, name).toBeLessThanOrEqual(face);
    }
  });

  it("appears with a small overshoot, rests calmly and fades out without bouncing", () => {
    const appear = Array.from({ length: 41 }, (_, i) => markGrow(i / 40, false, false));
    const peak = Math.max(...appear.map((g) => g.scale));
    expect(appear[0].scale).toBeCloseTo(MARK_MOTION.from, 6);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(1.08);
    expect(appear[40]).toEqual({ scale: 1, alpha: 1 });
    const leave = Array.from({ length: 41 }, (_, i) => markGrow(1 - i / 40, true, false));
    for (let i = 1; i < leave.length; i++) {
      expect(leave[i].scale).toBeLessThanOrEqual(leave[i - 1].scale + 1e-9);
      expect(leave[i].scale).toBeLessThanOrEqual(1);
      expect(leave[i].alpha).toBeLessThanOrEqual(leave[i - 1].alpha + 1e-9);
    }
    expect(leave[40].alpha).toBe(0);
  });

  it("only fades and holds still when reduced motion is on", () => {
    for (let i = 0; i <= 20; i++) {
      const g = markGrow(i / 20, i % 2 === 0, true);
      expect(g.scale).toBe(1);
    }
    for (const kind of ["think", "talk", "zzz", "doze", "idea", "orb_red"] as MarkKind[]) {
      const at = (t: number, reduced: boolean) => {
        const layer = markLayer({ reducedMotion: reduced });
        layer.update(solved([{ kind, k: 1 }]), t);
        return snapshot(layer.group.getObjectByName(`fx.mark.${kind}`)!);
      };
      expect(at(0.35, true), kind).toBe(at(0.9, true));
      expect(at(0.35, false), kind).not.toBe(at(0.9, false));
    }
  });
});

const MOVES: [string, MarkKind][] = [
  ["think", "think"],
  ["talk", "talk"],
  ["queue", "queue"],
  ["approval", "lock"],
  ["ask_user", "question"],
  ["agent_stop", "orb_red"],
];

function headTop(rig: Rig): number {
  let top = -Infinity;
  const v = new THREE.Vector3();
  rig.root.updateMatrixWorld(true);
  rig.joints.head.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const p = m.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) top = Math.max(top, v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).dot(SCREEN_UP));
  });
  return top;
}

function markBottom(group: THREE.Object3D): number {
  let low = Infinity;
  const v = new THREE.Vector3();
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible || m.name === "fx.mark.bloom") return;
    const p = m.geometry.getAttribute("position");
    const c = m.geometry.getAttribute("color");
    for (let i = 0; i < p.count; i++) if (!c || c.getW(i) > 0.01) low = Math.min(low, v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).dot(SCREEN_UP));
  });
  return low;
}

describe("robot task titles keep clear of the marks", () => {
  it("records the real head top, hair and antenna included, on merged and unmerged rigs alike", () => {
    for (const body of BODIES)
      for (const style of HAIR_STYLES) {
        const look = { body, outfit: { ...OUTFITS[body], hair: { ...OUTFITS[body].hair, style } } };
        expect(buildRig(look, { merged: true }).headTop, `${body} ${style}`).toBeCloseTo(buildRig(look).headTop!, 6);
      }
    expect(buildRobotRig({ merged: true }).headTop).toBeCloseTo(buildRobotRig().headTop!, 6);
  });

  it("lifts the title above whatever mark the robot shows, at every zoom", () => {
    const run = animScript({ id: "think", body: "male", robot: true });
    const f = run.cast[0].actor.at(run.length * 0.5);
    for (const kind of [null, ...BADGES, "zzz"] as (MarkKind | null)[])
      for (const perPx of [DEFAULT_PX, HOUSE_PX]) {
        const s = { ...f, marks: kind ? [{ kind, k: 1, n: 3 }] : [], opacity: 1 };
        const marks = markLayer();
        marks.update(s, 1.3);
        marks.frame({ quaternion: DEFAULT_VIEW.quaternion, perPx });
        const title = titleLayer();
        title.set("Fener araştırması");
        title.update(s);
        title.clear(marks.top());
        const sprite = title.group.children[0];
        const bottom = sprite.position.dot(SCREEN_UP) - TITLE.height / 2;
        const top = marks.top();
        if (top) expect(bottom, `${kind} ${perPx}`).toBeGreaterThan(top.dot(SCREEN_UP));
        else expect(sprite.position.y).toBeCloseTo(worldJoint(s, "head", [0, 0.25, 0]).y + TITLE.lift, 6);
      }
  });
});

describe("overhead marks keep clear of every head", () => {
  const rigs: { name: string; robot: boolean; body: "male" | "female"; rig: () => Rig }[] = [
    ...BODIES.flatMap((body) => HAIR_STYLES.map((style: HairStyle) => ({ name: `${body} ${style}`, robot: false, body, rig: () => buildRig({ body, outfit: { ...OUTFITS[body], hair: { ...OUTFITS[body].hair, style } } }) }))),
    { name: "robot", robot: true, body: "male", rig: () => buildRobotRig() },
  ];

  for (const r of rigs)
    it(`floats every mark above the ${r.name} head while it appears and rests`, () => {
      const rig = r.rig();
      const low: string[] = [];
      for (const [id, kind] of MOVES) {
        const run = animScript({ id, body: r.body, robot: r.robot });
        const f = run.cast[0].actor.at(run.length * 0.5);
        rig.root.position.set(f.x, f.rootY ?? 0, f.y);
        rig.root.rotation.y = f.heading;
        applyPose(rig, f.pose);
        const top = headTop(rig);
        for (const perPx of [DEFAULT_PX, HOUSE_PX])
          for (const k of [0.25, 0.6, 0.85, 1]) {
            const layer = markLayer();
            layer.setHead(rig.headTop);
            layer.update({ ...f, marks: [{ kind, k, n: 3 }], opacity: 1 }, 1.3);
            layer.frame({ quaternion: DEFAULT_VIEW.quaternion, perPx });
            const g = layer.group.getObjectByName(`fx.mark.${kind}`)!;
            const gap = markBottom(g) - top;
            if (!(gap > 0)) low.push(`${id} k=${k} perPx=${perPx.toFixed(4)} gap=${gap.toFixed(3)}`);
          }
      }
      expect(low).toEqual([]);
    });
});

describe("message capsules", () => {
  it("fly in brand cyan or success green at full opacity with a trail and no shadow", () => {
    expect(CAPSULE.blue).toBe(BRAND.cyan);
    expect(CAPSULE.green).toBe(BRAND.success);
    const layer = capsuleLayer();
    const f = animScript({ id: "think", body: "male" }).cast[0].actor.at(1);
    const frames = new Map([["a", f], ["b", { ...f, x: f.x + 4 }]]);
    layer.update([{ color: "blue", from: "a", to: "b", start: 0, duration: 1 }], frames as never, 0.5);
    const trail: THREE.Mesh[] = [];
    layer.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      expect(m.castShadow, m.name).toBe(false);
      if (m.name === "fx.capsule.trail" && m.visible) trail.push(m);
      if (m.name === "fx.capsule.shell") {
        expect((m.material as THREE.MeshStandardMaterial).opacity).toBe(1);
        expect(`#${(m.material as THREE.MeshStandardMaterial).color.getHexString()}`).toBe(BRAND.cyan);
      }
    });
    expect(trail.length).toBeGreaterThanOrEqual(4);
  });

  it("never shrinks below its minimum on-screen size", () => {
    for (const perPx of [DEFAULT_PX, HOUSE_PX]) expect((capsuleSize(perPx) * CAPSULE.radius * 4.4) / perPx).toBeGreaterThanOrEqual(CAPSULE.minPx - 1e-6);
  });
});
