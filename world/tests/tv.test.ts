import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { faceAt } from "../src/anim/face";
import { seated } from "../src/anim/kits/kit";
import { SCREEN, ScreenLayer, screenGeometry, screenMaterial, upload } from "../src/fx/screen";
import { house } from "../src/house";
import { itemPlacements } from "../src/items/catalog";
import { SOFA_SEAT } from "../src/items/salon";
import { TV, TV_KIND, panelSize, screenLocal } from "../src/items/tv";
import { buildBuilding, wallPieces } from "../src/scene/building";
import { ISO } from "../src/scene/camera";
import { Raster } from "../src/tv/raster";
import type { Painter, Show } from "../src/tv/show";
import { builtAll, boxObb, obbsOf } from "./models";
import type { OBB } from "./obb";

const INCH = 0.0254;
const tvItem = () => house.items.find((i) => i.item === TV_KIND)!;
const tvPlacement = () => itemPlacements().find((p) => p.kind === TV_KIND)!;
const sofa = () => house.items.find((i) => i.item === "sofa")!;

function screenCorners(): THREE.Vector3[] {
  const p = tvPlacement();
  const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw), new THREE.Vector3(1, 1, 1));
  const [cx, cy, cz] = screenLocal();
  const out: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) out.push(new THREE.Vector3(cx + (sx * TV.active.w) / 2, cy + (sy * TV.active.h) / 2, cz).applyMatrix4(m));
  return out;
}

function viewerEyes(): THREE.Vector3 {
  const s = tvItem();
  const heading = Math.atan2(s.pose_look[0] - s.pose[0], s.pose_look[1] - s.pose[1]);
  const f = seated({ x: s.pose[0], y: s.pose[1], heading, height: SOFA_SEAT }, 0);
  const l = faceAt(f, "ear.L");
  const r = faceAt(f, "ear.R");
  return new THREE.Vector3((l[0] + r[0]) / 2, (l[1] + r[1]) / 2, (l[2] + r[2]) / 2);
}

function segmentHits(a: THREE.Vector3, b: THREE.Vector3, o: OBB): boolean {
  const d = b.clone().sub(a);
  const rel = a.clone().sub(o.center);
  let t0 = 0;
  let t1 = 1;
  for (let k = 0; k < 3; k++) {
    const axis = o.axes[k];
    const e = rel.dot(axis);
    const f = d.dot(axis);
    if (Math.abs(f) < 1e-12) {
      if (Math.abs(e) > o.half[k]) return false;
      continue;
    }
    let u0 = (-o.half[k] - e) / f;
    let u1 = (o.half[k] - e) / f;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}

describe("television model (85 inch LED)", () => {
  it("has a real 85 inch 16:9 picture with thin bezels and a flat panel", () => {
    const diag = Math.hypot(TV.active.w, TV.active.h);
    expect(Math.abs(diag - TV.inch * INCH) / (TV.inch * INCH)).toBeLessThan(0.01);
    expect(TV.active.w / TV.active.h).toBeCloseTo(16 / 9, 2);
    expect(TV.bezel).toBeLessThanOrEqual(0.008);
    expect(TV.chin).toBeLessThanOrEqual(0.02);
    expect(TV.panel.t).toBeLessThanOrEqual(0.03);
    const { w, h } = panelSize();
    expect(w).toBeLessThan(TV.active.w + 0.02);
    expect(h).toBeLessThan(TV.active.h + 0.03);
  });

  it("puts the picture centre a few degrees below seated eye level and inside the console footprint", () => {
    const eyes = viewerEyes();
    const c = screenCorners();
    const mid = c.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(0.25);
    const down = Math.atan2(eyes.y - mid.y, Math.hypot(mid.x - eyes.x, mid.z - eyes.z));
    expect(down).toBeGreaterThanOrEqual(0);
    expect(down).toBeLessThan((10 * Math.PI) / 180);
    const p = tvPlacement();
    expect(p.w).toBeGreaterThanOrEqual(panelSize().w);
  });

  it("names its dark glass screen so the facing check covers it", () => {
    const b = builtAll().find((x) => x.p.kind === TV_KIND)!;
    expect(b.root.getObjectByName("screen.tv")).toBeTruthy();
  });
});

describe("television placement in the salon", () => {
  it("stands in the salon against the west glass wall and faces the sofa", () => {
    const t = tvItem();
    expect(t.room).toBe("salon");
    const glass = house.items.find((i) => i.item === "glass_wall" && i.room === "salon")!;
    expect(t.box[0] - glass.box[2]).toBeGreaterThan(0);
    expect(t.box[0] - glass.box[2]).toBeLessThan(0.05);
    expect(t.box[1]).toBeGreaterThan(glass.box[1]);
    expect(t.box[3]).toBeLessThan(glass.box[3]);
    const p = tvPlacement();
    const front = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    const toSofa = new THREE.Vector3(sofa().pose[0] - p.x, 0, sofa().pose[1] - p.z).normalize();
    expect(front.dot(toSofa)).toBeGreaterThan(0.98);
  });

  it("is centred on the rug and coffee table axis", () => {
    const t = tvItem();
    const table = house.items.find((i) => i.item === "coffee_table")!;
    expect(Math.abs((t.box[1] + t.box[3]) / 2 - (table.box[1] + table.box[3]) / 2)).toBeLessThan(0.05);
  });

  it("is watched from the sofa seat at a real living-room distance and angle", () => {
    const eyes = viewerEyes();
    const c = screenCorners();
    const mid = c.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(0.25);
    const dist = Math.hypot(mid.x - eyes.x, mid.z - eyes.z);
    const diag = Math.hypot(TV.active.w, TV.active.h);
    expect(dist / diag).toBeGreaterThan(1.2);
    expect(dist / diag).toBeLessThan(2.1);
    const fov = 2 * Math.atan(TV.active.w / 2 / dist);
    expect(fov).toBeGreaterThan((25 * Math.PI) / 180);
    expect(Math.abs(Math.atan2(mid.z - eyes.z, -(mid.x - eyes.x)))).toBeLessThan((10 * Math.PI) / 180);
  });

  it("sees all four screen corners from the sofa seat past the swivel chair and every other model", () => {
    const eyes = viewerEyes();
    const corners = screenCorners();
    const blockers: { name: string; obb: OBB }[] = [];
    for (const b of builtAll()) {
      if (b.p.id === tvItem().id || b.p.kind === "sofa") continue;
      for (const o of obbsOf(b.root)) blockers.push({ name: `${b.p.id}/${o.name}`, obb: o.obb });
      for (const g of b.extras) for (const o of obbsOf(g)) blockers.push({ name: `${g.name}/${o.name}`, obb: o.obb });
    }
    for (const w of wallPieces()) blockers.push({ name: w.kind, obb: boxObb(w.box, w.y0, w.y1) });
    const chair = blockers.filter((x) => x.name.startsWith("swivel_chair"));
    expect(chair.length).toBeGreaterThan(0);
    const hits: string[] = [];
    corners.forEach((c, k) => {
      for (const x of blockers) if (segmentHits(eyes, c, x.obb)) hits.push(`corner ${k}: ${x.name}`);
    });
    expect(hits).toEqual([]);
  });

  it("is seen by the fixed south-east camera from the front", () => {
    const p = tvPlacement();
    const front = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    expect(front.dot(ISO)).toBeGreaterThan(0.5);
  });
});

function camera(target: THREE.Vector3, width: number): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-width / 2, width / 2, width / 3, -width / 3, 0.1, 400);
  cam.position.copy(target).addScaledVector(ISO, 80);
  cam.lookAt(target);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  return cam;
}

const SHOW: Show = { channel: "test", program: "card", since: 0, lines: [], lang: "tr" };

async function layer(): Promise<{ l: ScreenLayer; calls: () => number }> {
  let n = 0;
  const painter: Painter = (r) => {
    n++;
    r.clear([200, 40, 40]);
  };
  const l = new ScreenLayer(() => Promise.resolve(painter));
  return { l, calls: () => n };
}

describe("television screen layer", () => {
  const at = () => {
    const p = tvPlacement();
    return new THREE.Vector3(p.x, 1, p.z);
  };
  const near = (cam: THREE.OrthographicCamera) => ({ camera: cam, perPx: (cam.right - cam.left) / 1440, hidden: () => false });

  it("draws one low resolution pixel grid with plain vertex colours, the same program as the hull mark", () => {
    const g = screenGeometry(SCREEN.cols, SCREEN.rows, TV.active.w, TV.active.h);
    expect(g.getAttribute("position").count).toBe(SCREEN.cols * SCREEN.rows * 4);
    const c = g.getAttribute("color") as THREE.BufferAttribute;
    expect(c.itemSize).toBe(3);
    expect(c.normalized).toBe(true);
    expect(SCREEN.cols * SCREEN.rows).toBeLessThanOrEqual(128 * 72);
    let mark: THREE.MeshBasicMaterial | null = null;
    buildBuilding({ reducedMotion: true }).group.traverse((o) => {
      if (o.name === "glow.brand") mark = (o as THREE.Mesh).material as THREE.MeshBasicMaterial;
    });
    expect(mark).not.toBeNull();
    const m = screenMaterial();
    const keys = ["type", "vertexColors", "map", "alphaMap", "envMap", "aoMap", "lightMap", "specularMap", "transparent", "alphaTest", "side", "fog", "toneMapped", "blending", "flatShading", "wireframe", "premultipliedAlpha", "dithering"] as const;
    for (const k of keys) expect((m as unknown as Record<string, unknown>)[k], k).toEqual((mark as unknown as Record<string, unknown>)[k]);
    expect(m.defines ?? {}).toEqual(mark!.defines ?? {});
    expect(m.onBeforeCompile.toString()).toEqual(mark!.onBeforeCompile.toString());
  });

  it("uploads the raster as linear colour, four corners per pixel", () => {
    const r = new Raster(2, 1);
    r.set(0, 0, [255, 255, 255]);
    r.set(1, 0, [128, 0, 0]);
    const g = screenGeometry(2, 1, 1, 1);
    const c = g.getAttribute("color") as THREE.BufferAttribute;
    upload(r, c);
    const a = c.array as Uint16Array;
    expect(a[0]).toBe(SCREEN.max);
    expect(a[9]).toBe(SCREEN.max);
    expect(a[12] / SCREEN.max).toBeCloseTo(new THREE.Color().setScalar(128 / 255).convertSRGBToLinear().r, 3);
    expect(a[13]).toBe(0);
  });

  it("stays dark and paints nothing while the set is off", async () => {
    const { l, calls } = await layer();
    const cam = camera(at(), 8);
    for (let k = 0; k < 60; k++) l.step(k / 30, near(cam));
    expect(calls()).toBe(0);
    expect(l.stats.paints).toBe(0);
    expect(l.group.getObjectByName("fx.tv.screen")!.visible).toBe(false);
    expect(l.dueMs(2)).toBe(Infinity);
  });

  it("paints at its own frame rate when on and in view, and stops when switched off", async () => {
    const { l, calls } = await layer();
    const cam = camera(at(), 8);
    l.set(SHOW);
    await l.ready();
    for (let k = 0; k < 60; k++) l.step(k / 60, near(cam));
    expect(calls()).toBeGreaterThanOrEqual(SCREEN.fps - 1);
    expect(calls()).toBeLessThanOrEqual(SCREEN.fps + 1);
    expect(l.group.getObjectByName("fx.tv.screen")!.visible).toBe(true);
    expect(l.dueMs(1)).toBeLessThanOrEqual(1000 / SCREEN.fps);
    l.set(null);
    const before = calls();
    for (let k = 60; k < 120; k++) l.step(k / 60, near(cam));
    expect(calls()).toBe(before);
    expect(l.group.getObjectByName("fx.tv.screen")!.visible).toBe(false);
  });

  it("paints one frame and then holds still when the camera is far away", async () => {
    const { l, calls } = await layer();
    const cam = camera(at(), 60);
    l.set(SHOW);
    await l.ready();
    for (let k = 0; k < 120; k++) l.step(k / 30, { camera: cam, perPx: (cam.right - cam.left) / 1440, hidden: () => false });
    expect(calls()).toBe(1);
    expect(l.stats.near).toBe(false);
    expect(l.dueMs(5)).toBe(Infinity);
  });

  it("paints nothing when the set is outside the view or hidden behind a ghost", async () => {
    const { l, calls } = await layer();
    l.set(SHOW);
    await l.ready();
    const away = camera(new THREE.Vector3(40, 1, 5), 8);
    for (let k = 0; k < 60; k++) l.step(k / 30, near(away));
    expect(calls()).toBe(0);
    const cam = camera(at(), 8);
    for (let k = 0; k < 60; k++) l.step(2 + k / 30, { ...near(cam), hidden: (id) => id === tvItem().id });
    expect(calls()).toBe(0);
    expect(l.group.getObjectByName("fx.tv.screen")!.visible).toBe(false);
  });

  it("asks the frame loop to redraw only after it painted", async () => {
    const { l } = await layer();
    const cam = camera(at(), 8);
    const seen = () => true;
    l.step(0, near(cam));
    l.moving(seen);
    l.step(0.1, near(cam));
    expect(l.moving(seen)).toBe(false);
    l.set(SHOW);
    await l.ready();
    l.step(0.2, near(cam));
    expect(l.moving(seen)).toBe(true);
    expect(l.moving(seen)).toBe(false);
  });
});
