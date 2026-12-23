import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Mark, MarkKind } from "../src/anim/frame";
import { animScript } from "../src/anim/scripts";
import { CAPSULE, capsuleLayer, capsuleSize } from "../src/fx/capsule";
import { MARK_COLORS, MARK_SIZE, markLayer, markScale } from "../src/fx/marks";
import { FOLLOW_WIDTH } from "../src/scene/camera";
import { BRAND } from "../src/scene/theme";

const KINDS: MarkKind[] = ["think", "talk", "queue", "lock", "zzz", "question", "idea", "orb_red"];
const DEFAULT_PX = FOLLOW_WIDTH / 1440;
const HOUSE_PX = 64 / 1440;
const hex = (m: THREE.Material) => `#${(m as THREE.MeshBasicMaterial).color.getHexString()}`;

function solved(marks: Mark[]) {
  const f = animScript({ id: "think", body: "male" }).cast[0].actor.at(2);
  return { ...f, marks, opacity: 1 };
}

function shown(kind: MarkKind, perPx = DEFAULT_PX, n?: number) {
  const layer = markLayer();
  layer.update(solved([{ kind, k: 1, n }]), 1.3);
  layer.frame({ quaternion: new THREE.Quaternion(), perPx });
  const g = layer.group.children.find((c) => c.visible)!;
  return { layer, g };
}

describe("overhead marker system", () => {
  it("builds every mark kind as a screen-facing badge that never casts a shadow and draws on top", () => {
    for (const kind of KINDS) {
      const { g } = shown(kind, DEFAULT_PX, 3);
      expect(g, kind).toBeTruthy();
      let meshes = 0;
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        meshes++;
        expect(m.castShadow, `${kind} ${m.name}`).toBe(false);
        expect((m.material as THREE.Material).depthTest, `${kind} ${m.name}`).toBe(false);
      });
      expect(meshes, kind).toBeGreaterThan(2);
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
      const box = new THREE.Box3().setFromObject(g);
      const diameter = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
      expect(diameter / HOUSE_PX, kind).toBeGreaterThanOrEqual(24);
    }
  });

  it("sits on a dark plate with a full brand colour ring", () => {
    const ring = (kind: MarkKind) => {
      const { g } = shown(kind);
      const r = g.getObjectByName("fx.mark.ring") as THREE.Mesh;
      const p = g.getObjectByName("fx.mark.plate") as THREE.Mesh;
      return { ring: hex(r.material as THREE.Material), plate: hex(p.material as THREE.Material) };
    };
    expect(ring("think")).toEqual({ ring: BRAND.violet, plate: BRAND.background });
    expect(ring("question")).toEqual({ ring: BRAND.cyan, plate: BRAND.background });
    expect(ring("lock").ring).toBe(BRAND.warning);
    expect(ring("idea").ring).toBe(BRAND.warning);
    expect(ring("queue").ring).toBe(BRAND.warning);
    expect(ring("orb_red").ring).toBe(BRAND.destructive);
    expect(ring("talk").ring).toBe(BRAND.cyan);
    expect(MARK_COLORS.plate).toBe(BRAND.background);
  });

  it("gives the stop orb a bloom halo", () => {
    const { g } = shown("orb_red");
    const bloom = g.getObjectByName("fx.mark.bloom") as THREE.Mesh;
    expect(bloom).toBeTruthy();
    expect((bloom.material as THREE.ShaderMaterial).blending).toBe(THREE.AdditiveBlending);
    expect(bloom.scale.x * new THREE.Box3().setFromObject(bloom).getSize(new THREE.Vector3()).x).toBeGreaterThan(0);
  });

  it("draws the talk balloon as left-aligned text lines, not a centred filter icon", () => {
    const { g } = shown("talk");
    const lines = g.children.filter((c) => c.name === "fx.mark") as THREE.Mesh[];
    expect(lines.length).toBe(2);
    const left = lines.map((l) => new THREE.Box3().setFromObject(l).min.x);
    expect(Math.abs(left[0] - left[1])).toBeLessThan(1e-6);
    const widths = lines.map((l) => new THREE.Box3().setFromObject(l).getSize(new THREE.Vector3()).x);
    expect(widths[1]).toBeGreaterThan(widths[0] * 0.3);
  });

  it("rises two to three separate Z's for sleep", () => {
    const layer = markLayer();
    layer.update(solved([{ kind: "zzz", k: 1 }]), 0.7);
    layer.frame({ quaternion: new THREE.Quaternion(), perPx: DEFAULT_PX });
    const g = layer.group.getObjectByName("fx.mark.zzz")!;
    const zs = g.children.filter((c) => c.visible && c.children.some((m) => ((m as THREE.Mesh).material as THREE.Material).opacity > 0.05));
    expect(zs.length).toBeGreaterThanOrEqual(2);
    const ys = zs.map((z) => z.position.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.4);
    expect(hex(((g.children[0].children[1] as THREE.Mesh).material) as THREE.Material)).toBe(BRAND.lavender);
  });

  it("emits the sleep Z's through the marker system", () => {
    const run = animScript({ id: "sleep", body: "male" });
    const f = run.cast[0].actor.at(run.length * 0.5);
    expect(f.marks.map((m) => m.kind)).toContain("zzz");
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
