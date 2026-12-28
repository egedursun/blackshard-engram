import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { house, houseBounds, type Box, type HouseSkylight, type HouseView } from "../house";
import { COLORS, CUT_STRIP_W, CUT_WALL_HEIGHT, FULL_WALL_HEIGHT, SIDE_WALL_FILL, WALL_T } from "./building";
import { materialClass } from "./instancer";
import type { OwnerParts } from "./occlusion";
import { MASK_OFFSET, MASK_ORDER, type Space } from "./space";
import { BRAND, GLOW, PANELS, WINDOW_GLOW } from "./theme";

export const VIEWS = {
  layer: 7,
  crown: 0.2,
  band: 1.5,
  frame: 0.05,
  mullion: 0.018,
  pane: 1.6,
  sill: { drop: 0.03, reach: 0.16, wing: 0.05 },
  screen: 0.03,
  sheen: 0.16,
  cap: 0.0015,
  line: 0.003,
  feed: { x: 14.42, y: 0.9, w: 12, h: 2, perMetre: 128, every: 0.1, still: 2, far: 320, pad: 0.1 },
  light: { tint: 0.4, opacity: 0.38, y: 0.026, low: [0.12, 1.35] as [number, number], high: [0.45, 1.9] as [number, number], inset: 0.05, texture: 64 },
  skylight: { pane: 1.3, mullion: 0.08, opacity: 0.11 },
  shaft: { top: 3.2, inset: 0.06, opacity: 0.14 },
};

export type ViewPlan = {
  id: string;
  room: string;
  along: boolean;
  face: number;
  back: number;
  a: number;
  b: number;
  wa: number;
  wb: number;
  sill: number;
  head: number;
  top: number;
  band: boolean;
  panes: [number, number][];
  feed: [number, number];
};

export type SkylightPlan = { id: string; room: string; box: Box; panes: Box[] };

export function viewPlans(views: readonly HouseView[] = house.views): ViewPlan[] {
  return views.map((v, k) => {
    const r = house.rooms[v.room];
    const along = v.side === "üst";
    const face = along ? r.y : r.x;
    const len = v.wb - v.wa;
    const n = Math.max(2, Math.round(len / VIEWS.pane));
    const panes = Array.from({ length: n }, (_, i): [number, number] => [v.wa + (len * i) / n, v.wa + (len * (i + 1)) / n]);
    const mid = along ? r.x + r.w / 2 : r.y + r.h / 2;
    const F = VIEWS.feed;
    const centre = Math.min(F.x + F.w - len / 2, Math.max(F.x + len / 2, F.x + F.w / 2 + (v.wa + v.wb) / 2 - mid));
    return {
      id: `view:${v.room}:${k}`,
      room: v.room,
      along,
      face,
      back: face - WALL_T,
      a: v.a,
      b: v.b,
      wa: v.wa,
      wb: v.wb,
      sill: v.sill,
      head: v.head,
      top: Math.min(FULL_WALL_HEIGHT, v.head + VIEWS.crown),
      band: v.sill >= VIEWS.band,
      panes,
      feed: [centre - len / 2, centre + len / 2],
    };
  });
}

export function skylightPlans(list: readonly HouseSkylight[] = house.skylights): SkylightPlan[] {
  return list.map((s, k) => {
    const [x0, z0, x1, z1] = s.box;
    const nx = Math.max(1, Math.round((x1 - x0) / VIEWS.skylight.pane));
    const nz = Math.max(1, Math.round((z1 - z0) / VIEWS.skylight.pane));
    const m = VIEWS.skylight.mullion / 2;
    const panes: Box[] = [];
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const a = x0 + ((x1 - x0) * i) / nx;
        const b = x0 + ((x1 - x0) * (i + 1)) / nx;
        const c = z0 + ((z1 - z0) * j) / nz;
        const d = z0 + ((z1 - z0) * (j + 1)) / nz;
        panes.push([a + (i ? m : 0), c + (j ? m : 0), b - (i < nx - 1 ? m : 0), d - (j < nz - 1 ? m : 0)]);
      }
    return { id: `skylight:${s.room}:${k}`, room: s.room, box: s.box, panes };
  });
}

export function viewBox(p: ViewPlan, u0: number, u1: number, t0: number, t1: number): Box {
  return p.along ? [u0, t0, u1, t1] : [t0, u0, t1, u1];
}

export function viewBounds(p: ViewPlan): THREE.Box3 {
  const b = viewBox(p, p.a, p.b, p.back, p.face + VIEWS.sill.reach);
  return new THREE.Box3(new THREE.Vector3(b[0], CUT_WALL_HEIGHT, b[1]), new THREE.Vector3(b[2], p.top + VIEWS.line, b[3]));
}

export function glassBounds(p: ViewPlan): THREE.Box3 {
  const b = viewBox(p, p.wa, p.wb, p.back, p.face);
  return new THREE.Box3(new THREE.Vector3(b[0], p.sill, b[1]), new THREE.Vector3(b[2], p.head, b[3]));
}

export function feedPlane(): number {
  return houseBounds()[1] - MASK_OFFSET;
}

export function feedUv(p: ViewPlan, u: number, y: number): [number, number] {
  const F = VIEWS.feed;
  return [(p.feed[0] + (u - p.wa) - F.x) / F.w, (y - F.y) / F.h];
}

export function feedProjection(plane = feedPlane()): THREE.Matrix4 {
  const F = VIEWS.feed;
  const sx = 2 / F.w;
  const sy = 2 / F.h;
  const sz = 2 / F.far;
  return new THREE.Matrix4().set(sx, 0, -sx, sx * (plane - F.x) - 1, 0, sy, -sy, sy * (plane - F.y) - 1, 0, 0, -sz, sz * plane - 1, 0, 0, 0, 1);
}

const std = (color: string, roughness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

type Mats = { wall: THREE.Material; side: THREE.Material; cut: THREE.Material; frame: THREE.Material; strip: THREE.Material; cutStrip: THREE.Material; glass: THREE.Material; screen: THREE.Material };

export function viewMaterials(screen: THREE.Material = new THREE.MeshBasicMaterial({ color: COLORS.glass })): Mats {
  const lit = (color: string, k: number) => ({ emissive: new THREE.Color(color), emissiveIntensity: k });
  return {
    wall: std(COLORS.wall, 0.82),
    side: std(COLORS.wall, 0.82, lit(COLORS.wall, SIDE_WALL_FILL)),
    cut: std(COLORS.cut, 0.9),
    frame: std(COLORS.frame, 0.35, { metalness: 0.2 }),
    strip: std(COLORS.strip, 0.4, lit(COLORS.strip, GLOW.strip)),
    cutStrip: std(COLORS.strip, 0.4, lit(COLORS.strip, GLOW.cutStrip)),
    glass: new THREE.MeshPhysicalMaterial({ color: COLORS.glass, roughness: 0.05, metalness: 0, transparent: true, opacity: VIEWS.sheen, depthWrite: false }),
    screen,
  };
}

type Sink = Map<THREE.Material, THREE.BufferGeometry[]>;

function sinkAdd(sink: Sink, material: THREE.Material, geo: THREE.BufferGeometry, keepUv = false): void {
  const g = (geo.index ? geo.toNonIndexed() : geo) as THREE.BufferGeometry;
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && !(keepUv && name === "uv")) g.deleteAttribute(name);
  const cls = materialClass(material);
  if (cls) {
    const c = (material as THREE.MeshStandardMaterial).color;
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  }
  const key = cls ?? material;
  sink.set(key, [...(sink.get(key) ?? []), g]);
}

function slab(sink: Sink, m: THREE.Material, b: Box, y0: number, y1: number): void {
  const g = new THREE.BoxGeometry(b[2] - b[0], y1 - y0, b[3] - b[1]);
  g.translate((b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  sinkAdd(sink, m, g);
}

function lid(sink: Sink, m: THREE.Material, b: Box, y: number): void {
  const g = new THREE.PlaneGeometry(b[2] - b[0], b[3] - b[1]).rotateX(-Math.PI / 2);
  g.translate((b[0] + b[2]) / 2, y, (b[1] + b[3]) / 2);
  sinkAdd(sink, m, g);
}

function pane(p: ViewPlan, t: number): THREE.PlaneGeometry {
  const len = p.wb - p.wa;
  const g = new THREE.PlaneGeometry(len, p.head - p.sill);
  if (!p.along) g.rotateY(Math.PI / 2);
  const u = (p.wa + p.wb) / 2;
  g.translate(p.along ? u : t, (p.sill + p.head) / 2, p.along ? t : u);
  return g;
}

export function viewParts(p: ViewPlan, mats: Mats): Sink {
  const sink: Sink = new Map();
  const skin = p.along ? mats.wall : mats.side;
  const C = CUT_WALL_HEIGHT;
  const box = (m: THREE.Material, u0: number, u1: number, t0: number, t1: number, y0: number, y1: number) => slab(sink, m, viewBox(p, u0, u1, t0, t1), y0, y1);
  box(skin, p.a, p.wa, p.back, p.face, C, p.top);
  box(skin, p.wb, p.b, p.back, p.face, C, p.top);
  box(skin, p.wa, p.wb, p.back, p.face, C, p.sill);
  box(skin, p.wa, p.wb, p.back, p.face, p.head, p.top);
  lid(sink, mats.cut, viewBox(p, p.a, p.b, p.back, p.face), p.top + VIEWS.cap);
  const mid = (p.back + p.face) / 2;
  if (p.b - p.a > 0.3) lid(sink, mats.cutStrip, viewBox(p, p.a + 0.04, p.b - 0.04, mid - CUT_STRIP_W / 2, mid + CUT_STRIP_W / 2), p.top + VIEWS.line);
  const f0 = mid - 0.035 + 0.02;
  const f1 = mid + 0.035 + 0.02;
  const ft = VIEWS.frame;
  box(mats.frame, p.wa, p.wb, f0, f1, p.sill, p.sill + ft);
  box(mats.frame, p.wa, p.wb, f0, f1, p.head - ft, p.head);
  box(mats.frame, p.wa, p.wa + ft, f0, f1, p.sill, p.head);
  box(mats.frame, p.wb - ft, p.wb, f0, f1, p.sill, p.head);
  for (const [, e] of p.panes.slice(0, -1)) box(mats.frame, e - VIEWS.mullion, e + VIEWS.mullion, f0, f1, p.sill, p.head);
  const S = VIEWS.sill;
  box(mats.frame, p.wa - S.wing, p.wb + S.wing, p.face, p.face + S.reach, p.sill - S.drop, p.sill);
  box(mats.strip, p.wa - 0.02, p.wb + 0.02, p.face + WINDOW_GLOW.lip[0], p.face + WINDOW_GLOW.lip[1], p.sill - WINDOW_GLOW.sink, p.sill + WINDOW_GLOW.rise);
  box(mats.strip, p.wa, p.wb, p.face + WINDOW_GLOW.inset, p.face + PANELS.depth - WINDOW_GLOW.inset, p.head + WINDOW_GLOW.head[0], p.head + WINDOW_GLOW.head[1]);
  sinkAdd(sink, mats.glass, pane(p, mid));
  const screen = pane(p, mid - VIEWS.screen);
  const pos = screen.attributes.position;
  const uv = screen.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = feedUv(p, p.along ? pos.getX(i) : pos.getZ(i), pos.getY(i));
    uv.setXY(i, u, v);
  }
  sinkAdd(sink, mats.screen, screen, true);
  return sink;
}

export function viewMeshes(p: ViewPlan, mats: Mats = viewMaterials()): THREE.Group {
  const g = new THREE.Group();
  g.name = p.id;
  for (const [m, list] of viewParts(p, mats)) {
    const mesh = new THREE.Mesh(list.length === 1 ? list[0] : mergeGeometries(list, false), m);
    mesh.name = m === mats.screen ? "view.screen" : m === mats.glass ? "view.glass" : `view.${m.name || "wall"}`;
    g.add(mesh);
  }
  return g;
}

function ramp(size: number, alpha: (u: number, v: number) => number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const o = (j * size + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(Math.max(0, Math.min(1, alpha((i + 0.5) / size, (j + 0.5) / size))) * 255);
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const edge = (u: number, w = 0.22) => smooth(0, w, u) * smooth(0, w, 1 - u);

export function lightColor(): THREE.Color {
  return new THREE.Color(BRAND.cyan).lerp(new THREE.Color(BRAND.lavender), VIEWS.light.tint);
}

function quads(list: { corners: THREE.Vector3[]; uv: [number, number][] }[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const q of list)
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(q.corners[k].x, q.corners[k].y, q.corners[k].z);
      uv.push(...q.uv[k]);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function poolQuads(plans: ViewPlan[]): { corners: THREE.Vector3[]; uv: [number, number][] }[] {
  const L = VIEWS.light;
  const y = L.y;
  return plans.flatMap((p) => {
    const [near, depth] = p.band ? L.high : L.low;
    const t0 = p.face + near;
    const t1 = t0 + depth;
    return p.panes.map(([u0, u1]) => {
      const a = u0 + L.inset;
      const b = u1 - L.inset;
      const at = (u: number, t: number) => (p.along ? new THREE.Vector3(u, y, t) : new THREE.Vector3(t, y, u));
      return { corners: [at(a, t1), at(b, t1), at(b, t0), at(a, t0)], uv: [[0, 1], [1, 1], [1, 0], [0, 0]] as [number, number][] };
    });
  });
}

function skyQuads(plans: SkylightPlan[]): { corners: THREE.Vector3[]; uv: [number, number][] }[] {
  const y = VIEWS.light.y;
  return plans.flatMap((s) => s.panes.map((b) => ({ corners: [new THREE.Vector3(b[0], y, b[3]), new THREE.Vector3(b[2], y, b[3]), new THREE.Vector3(b[2], y, b[1]), new THREE.Vector3(b[0], y, b[1])], uv: [[0, 1], [1, 1], [1, 0], [0, 0]] as [number, number][] })));
}

function shaftQuads(plans: SkylightPlan[]): { corners: THREE.Vector3[]; uv: [number, number][] }[] {
  const S = VIEWS.shaft;
  const uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  return plans.flatMap((s) => {
    const [x0, z0, x1, z1] = [s.box[0] + S.inset, s.box[1] + S.inset, s.box[2] - S.inset, s.box[3] - S.inset];
    const rim: [number, number][] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    return rim.map(([ax, az], k) => {
      const [bx, bz] = rim[(k + 1) % 4];
      return { corners: [new THREE.Vector3(ax, 0, az), new THREE.Vector3(bx, 0, bz), new THREE.Vector3(bx, S.top, bz), new THREE.Vector3(ax, S.top, az)], uv };
    });
  });
}

function glowMat(map: THREE.Texture, opacity: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: lightColor(), map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  m.name = "view.light";
  return m;
}

export type Views = {
  group: THREE.Group;
  plans: ViewPlan[];
  skylights: SkylightPlan[];
  owners: Map<string, OwnerParts>;
  step(camera: THREE.Camera, hidden: (id: string) => boolean): void;
  due(camera: THREE.Camera): boolean;
  dueMs(camera: THREE.Camera): number;
  fed(): number;
};

export function buildViews(renderer: THREE.WebGLRenderer, scene: THREE.Scene, space: Space, reducedMotion: boolean): Views {
  const F = VIEWS.feed;
  const plans = viewPlans();
  const skylights = skylightPlans();
  const group = new THREE.Group();
  group.name = "views";
  const target = new THREE.WebGLRenderTarget(Math.round(F.w * F.perMetre), Math.round(F.h * F.perMetre), { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  target.texture.name = "views.feed";
  const screen = new THREE.MeshBasicMaterial({ map: target.texture });
  screen.name = "view.screen";
  const mats = viewMaterials(screen);

  const sinks = plans.map((p) => viewParts(p, mats));
  const batches = new Map<THREE.Material, { mesh: THREE.BatchedMesh; ids: number[] }>();
  for (const m of new Set(sinks.flatMap((s) => [...s.keys()]))) {
    const geos = sinks.map((s) => s.get(m) ?? []);
    const merged = geos.map((list) => (list.length ? (list.length === 1 ? list[0] : mergeGeometries(list, false)) : null));
    const vertices = merged.reduce((n, g) => n + (g ? g.attributes.position.count : 0), 0);
    const mesh = new THREE.BatchedMesh(plans.length, vertices, 0, m);
    mesh.name = `views.${m.name || m.type}`;
    mesh.castShadow = !m.transparent && m !== screen;
    mesh.receiveShadow = m !== screen;
    mesh.sortObjects = m.transparent;
    if (m.transparent) mesh.renderOrder = 3;
    const ids = merged.map((g) => (g ? mesh.addInstance(mesh.addGeometry(g)) : -1));
    batches.set(m, { mesh, ids });
    group.add(mesh);
  }

  const pools = new THREE.Mesh(quads(poolQuads(plans)), glowMat(ramp(VIEWS.light.texture, (u, v) => edge(u) * smooth(0, 0.18, v) * Math.pow(1 - v, 1.6)), VIEWS.light.opacity));
  pools.name = "views.light";
  const sky = new THREE.Mesh(quads(skyQuads(skylights)), glowMat(ramp(VIEWS.light.texture, (u, v) => edge(u, 0.3) * edge(v, 0.3)), VIEWS.skylight.opacity));
  sky.name = "views.skylight";
  const shaft = new THREE.Mesh(quads(shaftQuads(skylights)), glowMat(ramp(VIEWS.light.texture, (u, v) => edge(u, 0.35) * smooth(0, 0.12, v) * smooth(0, 0.55, 1 - v)), VIEWS.shaft.opacity));
  shaft.name = "views.shaft";
  for (const m of [pools, sky, shaft]) {
    m.renderOrder = 2;
    m.castShadow = false;
    m.receiveShadow = false;
    if (m.geometry.attributes.position.count) group.add(m);
  }

  const owners = new Map<string, OwnerParts>();
  const glassBoxes = plans.map(glassBounds);
  plans.forEach((p) => {
    const box = viewBounds(p);
    owners.set(p.id, { box, parts: [box.clone()] });
  });

  const plane = feedPlane();
  const camera = new THREE.Camera();
  camera.matrixAutoUpdate = false;
  camera.matrixWorldAutoUpdate = false;
  camera.projectionMatrix.copy(feedProjection(plane));
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.layers.set(VIEWS.layer);
  const pad = F.pad + MASK_OFFSET * 2;
  const maskMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  maskMat.stencilWrite = true;
  maskMat.stencilRef = 1;
  maskMat.stencilFunc = THREE.AlwaysStencilFunc;
  maskMat.stencilZPass = THREE.ReplaceStencilOp;
  const mask = new THREE.Mesh(new THREE.PlaneGeometry(F.w + pad * 2, F.h + pad * 2), maskMat);
  mask.name = "views.feed.mask";
  mask.position.set(F.x + F.w / 2, F.y + F.h / 2, plane - MASK_OFFSET);
  mask.renderOrder = MASK_ORDER;
  mask.frustumCulled = false;
  mask.layers.set(VIEWS.layer);
  group.add(mask);
  space.sky.traverse((o) => o.layers.enable(VIEWS.layer));

  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const shown = plans.map(() => true);
  let last = -Infinity;
  let count = 0;
  const feed = () => {
    const prev = renderer.getRenderTarget();
    const auto = scene.matrixWorldAutoUpdate;
    scene.matrixWorldAutoUpdate = false;
    space.sky.updateMatrixWorld(true);
    mask.updateMatrixWorld(true);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    scene.matrixWorldAutoUpdate = auto;
    last = performance.now();
    count++;
  };

  const wait = (cam: THREE.Camera): number => {
    cam.updateMatrixWorld();
    view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view);
    if (!plans.some((_, k) => shown[k] && frustum.intersectsBox(glassBoxes[k]))) return Infinity;
    return Math.max(0, last + (reducedMotion ? F.still : F.every) * 1000 - performance.now());
  };

  return {
    group,
    plans,
    skylights,
    owners,
    step(cam, hidden) {
      plans.forEach((p, k) => {
        const on = !hidden(p.id);
        if (on === shown[k]) return;
        shown[k] = on;
        for (const { mesh, ids } of batches.values()) if (ids[k] >= 0) mesh.setVisibleAt(ids[k], on);
      });
      if (count && wait(cam) > 0) return;
      feed();
    },
    due: (cam) => wait(cam) <= 0,
    dueMs: (cam) => wait(cam),
    fed: () => count,
  };
}
