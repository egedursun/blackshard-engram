import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Seen } from "./motion";
import { NEUTRAL } from "./theme";
import type { SeasonMix } from "../protocol";
import { ROLES, seasonColor, type Role } from "./seasonal";
import { geoBox, mergeSafe } from "./geometry";

export type Piece = {
  id: string;
  owner: string;
  key: string;
  index: number;
  matrix: THREE.Matrix4;
  build: () => THREE.Object3D;
};

export const GHOST_OPACITY = 0.26;
// Foliage (a tree's crown, a palm's fronds, a bed's flowers) ghosts as one soft crown: fainter than furniture, and in
// the colour its leaves show this season, so a crown in the way reads as a veil rather than as loose translucent blades.
export const FOLIAGE_GHOST_OPACITY = 0.12;
// How many pieces' ghosts are kept ready once made. A ghost merges its piece's parts into new geometries (two or so per
// material), so keeping every one ever made would grow the GPU's geometry count as the engram walks; the least
// recently used ones beyond this are disposed (never one on screen), and made again if the engram walks behind them.
export const GHOST_CACHE = 64;
export const ROUGH_STEP = 0.2;
export const METAL_STEP = 0.25;
export const DETAIL = { size: 0.05, width: 26 };

export const SPIN_REACH = 0.8;

// soft: how far a seasonal part moves toward its season colour (1 = all the way, the house; the station uses a slight shift).
type Part = { material: THREE.Material; geometry: THREE.BufferGeometry; shadow: boolean; tints: string[] | null; spin: number; pivot: THREE.Matrix4 | null; detail: boolean; season: Role | null; base: THREE.Color | null; soft: number };

type Slot = { batch: number; geometry: number; tints: string[] | null; spin: number; pivot: THREE.Matrix4 | null; detail: boolean; season: Role | null; base: THREE.Color | null; soft: number };

const slotOf = (m: Part, batch: number, geometry: number): Slot => ({ batch, geometry, tints: m.tints, spin: m.spin, pivot: m.pivot, detail: m.detail, season: m.season, base: m.base, soft: m.soft });

// An empty batch for one material, sized for `instances` copies of `vertices` vertices in all.
function batchOf(material: THREE.Material, instances: number, vertices: number): THREE.BatchedMesh {
  const b = new THREE.BatchedMesh(instances, vertices, 0, material);
  b.name = `batch.${(material as THREE.MeshStandardMaterial).name || material.type}`;
  b.receiveShadow = true;
  b.sortObjects = material.transparent;
  return b;
}

export type Batches = {
  group: THREE.Group;
  stats: { pieces: number; variants: number; geometries: number; batches: number; instances: number; copiesByKey: Record<string, number>; geometriesByKey: Record<string, number> };
  owners(): string[];
  setHidden(owner: string, hidden: boolean): void;
  setDetail(on: boolean): void;
  detailInstances(): number;
  ghost(owner: string): THREE.Object3D;
  // One small mesh for every ghost material and attribute layout any piece's ghost can use, for the shader warm-up:
  // drawing these compiles every ghost program without making (and uploading) a ghost for every piece.
  ghostSamples(): THREE.Object3D;
  // How many pieces' ghosts are cached right now (at most GHOST_CACHE beyond those on screen).
  ghostsCached(): number;
  update(time: number): void;
  setSeason(mix: SeasonMix): void;
  seasonal(): number;
  moving(seen: Seen): boolean;
  prototype(key: string): THREE.Object3D;
  extend(more: Piece[]): void;
};

function clean(g: THREE.BufferGeometry, m: THREE.Matrix4 | null): THREE.BufferGeometry {
  let out = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(out.attributes)) if (name !== "position" && name !== "normal") out.deleteAttribute(name);
  if (!out.attributes.normal) out.computeVertexNormals();
  if (m) out.applyMatrix4(m);
  out.morphAttributes = {};
  out.clearGroups();
  return out;
}

function visibleChain(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) if (!p.visible) return false;
  return true;
}

const classes = new Map<string, THREE.MeshStandardMaterial>();
const glowing = new Set<THREE.MeshStandardMaterial>();

export function setGlow(scale: number, fill?: { material: THREE.Material; scale: number }): void {
  for (const c of glowing) c.emissive.setScalar(c === fill?.material ? fill.scale : scale);
}

/// Every shared class material made so far: the materials the house's item batches draw with.
export function classMaterials(): THREE.MeshStandardMaterial[] {
  return [...classes.values()];
}

export function materialClass(m: THREE.Material): THREE.MeshStandardMaterial | null {
  const std = m as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial || m.transparent || std.map || std.vertexColors) return null;
  const lit = std.emissiveIntensity > 0 && std.emissive.getHex() !== 0;
  if (lit && std.emissive.getHex() !== std.color.getHex()) return null;
  const glow = lit ? Math.round(std.emissiveIntensity * 10) / 10 : 0;
  const rough = Math.round(std.roughness / ROUGH_STEP) * ROUGH_STEP;
  const metal = Math.round(std.metalness / METAL_STEP) * METAL_STEP;
  const key = [rough.toFixed(2), metal.toFixed(2), m.side, std.envMapIntensity.toFixed(2), m.polygonOffset ? m.polygonOffsetFactor : 0, glow].join("|");
  let c = classes.get(key);
  if (!c) {
    c = new THREE.MeshStandardMaterial({ color: NEUTRAL.white, roughness: rough, metalness: metal, side: m.side, vertexColors: true, envMapIntensity: std.envMapIntensity });
    if (glow > 0) {
      c.emissive.set(NEUTRAL.white);
      c.emissiveIntensity = glow;
      glowing.add(c);
      c.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance = vColor.rgb * emissive.r;");
      };
    }
    c.polygonOffset = m.polygonOffset;
    c.polygonOffsetFactor = m.polygonOffsetFactor;
    c.polygonOffsetUnits = m.polygonOffsetUnits;
    c.name = `class:${key}`;
    classes.set(key, c);
  }
  return c;
}

// An item part that glows draws in one lit class for its finish, whatever its glow level: the level rides on a `glow`
// vertex attribute (as on the station's light strips), so a level is not a material, a batch and a draw call of its
// own in every room that sees it. The light is the same: the class's emissive is the day's glow scale, as a level
// class's was, times the part's level. A class kept whole (the side walls' fill, which glows to its own scale) stays.
const litClasses = new Map<string, THREE.MeshStandardMaterial>();
const kept = new Set<THREE.Material>();

/// Keeps `m` (a class from materialClass) out of the shared lit classes; returns it.
export function keepClass<T extends THREE.Material>(m: T): T {
  kept.add(m);
  return m;
}

function litClass(c: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const key = c.name.slice(0, c.name.lastIndexOf("|"));
  let l = litClasses.get(key);
  if (!l) {
    l = new THREE.MeshStandardMaterial({ color: NEUTRAL.white, roughness: c.roughness, metalness: c.metalness, side: c.side, vertexColors: true, envMapIntensity: c.envMapIntensity, emissive: NEUTRAL.white });
    l.polygonOffset = c.polygonOffset;
    l.polygonOffsetFactor = c.polygonOffsetFactor;
    l.polygonOffsetUnits = c.polygonOffsetUnits;
    l.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvGlow = glow;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlow;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance = vColor.rgb * emissive.r * vGlow;");
    };
    l.name = `${key}|lit`;
    glowing.add(l);
    litClasses.set(key, l);
  }
  return l;
}

function painted(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}

export function isDetail(geometry: THREE.BufferGeometry, material: THREE.Material): boolean {
  const std = material as THREE.MeshStandardMaterial;
  if (std.emissiveIntensity > 0 && std.emissive && std.emissive.getHex() !== 0) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const b = geoBox(geometry);
  return Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) < DETAIL.size;
}

const WHITE = new THREE.Color(NEUTRAL.white);

function classify(p: Part): Part {
  const c = materialClass(p.material);
  if (!c) return { ...p, season: null };
  const color = (p.material as THREE.MeshStandardMaterial).color;
  const geometry = painted(p.geometry, p.season ? WHITE : color);
  if (!glowing.has(c) || kept.has(c)) return { ...p, material: c, base: p.season ? color.clone() : null, geometry };
  geometry.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(c.emissiveIntensity), 1));
  return { ...p, material: litClass(c), base: p.season ? color.clone() : null, geometry };
}

export function roleOf(o: THREE.Object3D): Role | null {
  return ROLES.includes(o.userData.season as Role) ? (o.userData.season as Role) : null;
}

export function partsOf(proto: THREE.Object3D): Part[] {
  proto.updateMatrixWorld(true);
  const inv = proto.matrixWorld.clone().invert();
  const parts: Part[] = [];
  proto.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !visibleChain(mesh, proto)) return;
    const material = mesh.material as THREE.Material;
    if (Array.isArray(mesh.material) || (material as THREE.ShaderMaterial).isShaderMaterial) return;
    const rel = inv.clone().multiply(mesh.matrixWorld);
    const tints = Array.isArray(mesh.userData.tints) ? (mesh.userData.tints as string[]) : null;
    const spin = typeof mesh.userData.spin === "number" ? (mesh.userData.spin as number) : 0;
    const season = roleOf(mesh);
    const soft = typeof mesh.userData.soft === "number" ? (mesh.userData.soft as number) : 1;
    const inst = mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      const mi = new THREE.Matrix4();
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mi);
        const geometry = clean(inst.geometry, rel.clone().multiply(mi));
        parts.push({ material, geometry, shadow: mesh.castShadow, tints, spin: 0, pivot: null, detail: isDetail(geometry, material), season, base: null, soft });
      }
      return;
    }
    if (spin) parts.push({ material, geometry: clean(mesh.geometry, null), shadow: mesh.castShadow, tints, spin, pivot: rel, detail: false, season, base: null, soft });
    else {
      const geometry = clean(mesh.geometry, rel);
      parts.push({ material, geometry, shadow: mesh.castShadow, tints, spin: 0, pivot: null, detail: isDetail(geometry, material), season, base: null, soft });
    }
  });
  return parts;
}

function merge(parts: Part[]): Part[] {
  const buckets = new Map<string, Part[]>();
  let n = 0;
  for (const p of parts) {
    const key = p.spin ? `spin:${n++}` : `${p.material.uuid}|${p.tints ? p.tints.join(",") : ""}|${p.detail ? 1 : 0}|${p.season ?? ""}|${p.base ? p.base.getHexString() : ""}|${p.soft}`;
    const list = buckets.get(key) ?? [];
    list.push(p);
    buckets.set(key, list);
  }
  return [...buckets.values()].map((list) => ({
    material: list[0].material,
    geometry: list.length === 1 ? list[0].geometry : mergeSafe(list.map((l) => l.geometry)),
    shadow: list.some((l) => l.shadow),
    tints: list[0].tints,
    spin: list[0].spin,
    pivot: list[0].pivot,
    detail: list[0].detail,
    season: list[0].season,
    base: list[0].base,
    soft: list[0].soft,
  }));
}

export const ghostDepth = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, side: THREE.FrontSide });
ghostDepth.name = "ghost.depth";

// A ghost draws as few meshes as it can: every plain mesh of one ghost material (and every depth pass) merged into one,
// in the ghost's own space, so ghosting a many-part piece (a planted bed, a shelf of books) costs a couple of draws, not
// one per part. Instanced and hidden parts are kept as they are.
function mergedGhost(g: THREE.Object3D): THREE.Group {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert();
  const buckets = new Map<string, { material: THREE.Material; order: number; geos: THREE.BufferGeometry[] }>();
  const keep: THREE.Object3D[] = [];
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let shown = true;
    for (let p: THREE.Object3D | null = mesh; p && p !== g; p = p.parent) if (!p.visible) shown = false;
    if (!shown) return;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh || Array.isArray(mesh.material)) {
      keep.push(mesh);
      return;
    }
    const geo = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(inv.clone().multiply(mesh.matrixWorld));
    for (const name of Object.keys(geo.attributes)) if (!["position", "normal", "color", "uv"].includes(name)) geo.deleteAttribute(name);
    geo.morphAttributes = {};
    geo.clearGroups();
    const key = `${(mesh.material as THREE.Material).uuid}|${Object.keys(geo.attributes).sort().join(",")}`;
    const b = buckets.get(key) ?? { material: mesh.material as THREE.Material, order: mesh.renderOrder, geos: [] };
    b.geos.push(geo);
    buckets.set(key, b);
  });
  const out = new THREE.Group();
  out.name = g.name;
  out.renderOrder = g.renderOrder;
  for (const { material, order, geos } of buckets.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, material);
    m.userData.ownGeometry = true;
    m.name = material === ghostDepth ? "ghost.depth" : "ghost";
    m.renderOrder = order;
    m.castShadow = false;
    m.receiveShadow = false;
    out.add(m);
  }
  for (const mesh of keep) {
    mesh.updateMatrixWorld(true);
    const copy = mesh.clone();
    copy.matrixAutoUpdate = false;
    copy.matrix.copy(inv.clone().multiply(mesh.matrixWorld));
    out.add(copy);
  }
  return out;
}

export function ghostMaterial(m: THREE.Material, cache: Map<string, THREE.Material>, opacity = GHOST_OPACITY): THREE.Material {
  const key = opacity === GHOST_OPACITY ? m.uuid : `${m.uuid}|${opacity}`;
  let g = cache.get(key);
  if (!g) {
    g = m.clone();
    g.transparent = true;
    g.opacity = Math.min(m.opacity, opacity);
    g.depthWrite = false;
    g.depthFunc = THREE.LessEqualDepth;
    g.side = THREE.FrontSide;
    g.polygonOffset = false;
    cache.set(key, g);
  }
  return g;
}

export function buildBatches(pieces: Piece[]): Batches {
  const group = new THREE.Group();
  group.name = "items";
  const byKey = new Map<string, Piece[]>();
  for (const p of pieces) {
    const list = byKey.get(p.key) ?? [];
    list.push(p);
    byKey.set(p.key, list);
  }
  type Pending = { material: THREE.Material; geometries: THREE.BufferGeometry[]; instances: number; vertices: number; shadow: boolean };
  const batchIndex = new Map<string, number>();
  const pending: Pending[] = [];
  const variantSlots = new Map<string, Slot[]>();
  const protos = new Map<string, THREE.Object3D>();
  const stats = { pieces: pieces.length, variants: byKey.size, geometries: 0, batches: 0, instances: 0, copiesByKey: {} as Record<string, number>, geometriesByKey: {} as Record<string, number> };

  for (const [key, list] of byKey) {
    const proto = list[0].build();
    protos.set(key, proto);
    const merged = merge(partsOf(proto).map(classify));
    const slots: Slot[] = [];
    for (const m of merged) {
      let b = batchIndex.get(m.material.uuid);
      if (b === undefined) {
        b = pending.length;
        batchIndex.set(m.material.uuid, b);
        pending.push({ material: m.material, geometries: [], instances: 0, vertices: 0, shadow: false });
      }
      const pb = pending[b];
      pb.geometries.push(m.geometry);
      pb.vertices += m.geometry.attributes.position.count;
      pb.instances += list.length;
      pb.shadow ||= m.shadow;
      slots.push(slotOf(m, b, pb.geometries.length - 1));
    }
    variantSlots.set(key, slots);
    stats.copiesByKey[key] = list.length;
    stats.geometriesByKey[key] = merged.length;
    stats.geometries += merged.length;
  }

  const batches = pending.map((p) => {
    const b = batchOf(p.material, p.instances, p.vertices);
    b.castShadow = p.shadow && !p.material.transparent;
    const ids = p.geometries.map((g) => b.addGeometry(g));
    group.add(b);
    return { mesh: b, ids };
  });
  stats.batches = batches.length;

  const owned = new Map<string, { batch: number; instance: number; detail: boolean }[]>();
  const spinning: { batch: number; instance: number; base: THREE.Matrix4; pivot: THREE.Matrix4; speed: number }[] = [];
  let turned = false;
  let spunAt = NaN;
  let spun: THREE.Sphere[] | null = null;
  const color = new THREE.Color();
  const seasonal: { batch: number; instance: number; role: Role; base: THREE.Color; k: number; soft: number }[] = [];
  const seasonalOf = new Map<string, { batch: number; instance: number; role: Role }[]>();
  const place = (piece: Piece, slots: Slot[]) => {
    const mine = owned.get(piece.owner) ?? [];
    for (const s of slots) {
      const b = batches[s.batch];
      const instance = b.mesh.addInstance(b.ids[s.geometry]);
      if (s.pivot) {
        b.mesh.setMatrixAt(instance, piece.matrix.clone().multiply(s.pivot));
        spinning.push({ batch: s.batch, instance, base: piece.matrix, pivot: s.pivot, speed: s.spin });
      } else b.mesh.setMatrixAt(instance, piece.matrix);
      if (s.tints) b.mesh.setColorAt(instance, color.set(s.tints[piece.index % s.tints.length]));
      if (s.season) {
        const base = s.tints ? new THREE.Color(s.tints[piece.index % s.tints.length]) : (s.base ?? WHITE).clone();
        seasonal.push({ batch: s.batch, instance, role: s.season, base, k: seasonal.length, soft: s.soft });
        seasonalOf.set(piece.owner, [...(seasonalOf.get(piece.owner) ?? []), { batch: s.batch, instance, role: s.season }]);
        b.mesh.setColorAt(instance, base);
      }
      mine.push({ batch: s.batch, instance, detail: s.detail });
      stats.instances++;
    }
    owned.set(piece.owner, mine);
  };
  for (const [key, list] of byKey) for (const piece of list) place(piece, variantSlots.get(key)!);

  const ghosts = new Map<string, THREE.Object3D>();
  const ghostMats = new Map<string, THREE.Material>();
  // A cached ghost's own foliage materials, recoloured when the season moves.
  const crowns = new Map<string, { material: THREE.MeshStandardMaterial; role: Role }[]>();
  // The colour a piece's leaves (or flowers) show now: the mean of its instances of that role in the batches.
  const crownColor = (owner: string, role: Role, out: THREE.Color): THREE.Color | null => {
    const list = (seasonalOf.get(owner) ?? []).filter((s) => s.role === role);
    if (!list.length) return null;
    out.set(NEUTRAL.black);
    const c = new THREE.Color();
    for (const s of list) {
      batches[s.batch].mesh.getColorAt(s.instance, c);
      out.r += c.r / list.length;
      out.g += c.g / list.length;
      out.b += c.b / list.length;
    }
    return out;
  };
  const release = (owner: string) => {
    const g = ghosts.get(owner);
    if (!g) return;
    g.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.ownGeometry) mesh.geometry.dispose();
    });
    for (const c of crowns.get(owner) ?? []) c.material.dispose();
    crowns.delete(owner);
    ghosts.delete(owner);
  };
  const SAMPLE_ATTRS = ["position", "normal", "color", "uv"];
  const sampleGeos = new Map<string, THREE.BufferGeometry>();
  const sampleGeometry = (layout: string): THREE.BufferGeometry => {
    let g = sampleGeos.get(layout);
    if (!g) {
      g = new THREE.BufferGeometry();
      for (const part of layout.split(",")) {
        const [name, size] = part.split(":");
        g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * Number(size)), Number(size)));
      }
      sampleGeos.set(layout, g);
    }
    return g;
  };
  const pieceByOwner = new Map<string, Piece[]>();
  for (const p of pieces) pieceByOwner.set(p.owner, [...(pieceByOwner.get(p.owner) ?? []), p]);
  const hiddenOwners = new Set<string>();
  let detailOn = true;
  const rot = new THREE.Matrix4();
  const m4 = new THREE.Matrix4();

  return {
    group,
    stats,
    owners: () => [...owned.keys()],
    setHidden(owner, hidden) {
      if (hidden) hiddenOwners.add(owner);
      else hiddenOwners.delete(owner);
      for (const o of owned.get(owner) ?? []) batches[o.batch].mesh.setVisibleAt(o.instance, !hidden && (detailOn || !o.detail));
    },
    setDetail(on) {
      if (on === detailOn) return;
      detailOn = on;
      for (const [owner, list] of owned) {
        if (hiddenOwners.has(owner)) continue;
        for (const o of list) if (o.detail) batches[o.batch].mesh.setVisibleAt(o.instance, on);
      }
    },
    detailInstances: () => [...owned.values()].reduce((a, l) => a + l.filter((o) => o.detail).length, 0),
    ghost(owner) {
      let g = ghosts.get(owner);
      if (g) {
        ghosts.delete(owner);
        ghosts.set(owner, g);
      } else {
        g = new THREE.Group();
        g.name = `ghost.${owner}`;
        const ownCrowns = new Map<string, THREE.MeshStandardMaterial>();
        const color = new THREE.Color();
        for (const piece of pieceByOwner.get(owner) ?? []) {
          const copy = protos.get(piece.key)!.clone(true);
          const solid: THREE.Mesh[] = [];
          copy.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            if (Array.isArray(mesh.material)) return;
            const src = mesh.material as THREE.Material;
            if (!src.transparent && src.opacity >= 1 && !(src as THREE.ShaderMaterial).isShaderMaterial) solid.push(mesh);
            const role = roleOf(mesh);
            const foliage = role === "leaf" || role === "bloom";
            mesh.material = ghostMaterial(src, ghostMats, foliage ? FOLIAGE_GHOST_OPACITY : GHOST_OPACITY);
            if (role && crownColor(owner, role, color) && (mesh.material as THREE.MeshStandardMaterial).color) {
              const key = `${mesh.material.uuid}|${role}`;
              let own = ownCrowns.get(key);
              if (!own) {
                own = (mesh.material as THREE.MeshStandardMaterial).clone();
                own.color.copy(color);
                own.userData.crownOf = mesh.material.uuid;
                ownCrowns.set(key, own);
                crowns.set(owner, [...(crowns.get(owner) ?? []), { material: own, role }]);
              }
              mesh.material = own;
            }
            mesh.renderOrder = 1;
          });
          for (const mesh of solid) {
            const inst = mesh as THREE.InstancedMesh;
            let d: THREE.Mesh;
            if (inst.isInstancedMesh) {
              const di = new THREE.InstancedMesh(inst.geometry, ghostDepth, inst.count);
              di.instanceMatrix.copy(inst.instanceMatrix);
              d = di;
            } else d = new THREE.Mesh(mesh.geometry, ghostDepth);
            d.name = "ghost.depth";
            d.renderOrder = 0;
            d.position.copy(mesh.position);
            d.quaternion.copy(mesh.quaternion);
            d.scale.copy(mesh.scale);
            d.visible = mesh.visible;
            mesh.parent!.add(d);
          }
          copy.matrixAutoUpdate = false;
          copy.matrix.copy(piece.matrix);
          g.add(copy);
        }
        g.renderOrder = 4;
        g = mergedGhost(g);
        ghosts.set(owner, g);
        for (const old of ghosts.keys()) {
          if (ghosts.size <= GHOST_CACHE) break;
          if (old !== owner && !hiddenOwners.has(old)) release(old);
        }
      }
      return g;
    },
    ghostSamples() {
      const out = new THREE.Group();
      out.name = "ghost.samples";
      const seen = new Set<string>();
      const add = (material: THREE.Material, layout: string, instanced: boolean, order: number) => {
        const key = `${material.uuid}|${layout}|${instanced}`;
        if (seen.has(key)) return;
        seen.add(key);
        const geo = sampleGeometry(layout);
        const m = instanced ? new THREE.InstancedMesh(geo, material, 1) : new THREE.Mesh(geo, material);
        m.renderOrder = order;
        m.castShadow = false;
        m.receiveShadow = false;
        out.add(m);
      };
      for (const proto of protos.values())
        proto.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || Array.isArray(mesh.material)) return;
          const src = mesh.material as THREE.Material;
          const role = roleOf(mesh);
          const material = ghostMaterial(src, ghostMats, role === "leaf" || role === "bloom" ? FOLIAGE_GHOST_OPACITY : GHOST_OPACITY);
          const instanced = !!(mesh as THREE.InstancedMesh).isInstancedMesh;
          // A merged ghost keeps only these attributes; an instanced part keeps its own geometry.
          const attrs = (instanced ? Object.keys(mesh.geometry.attributes) : SAMPLE_ATTRS.filter((n) => mesh.geometry.attributes[n])).sort();
          const layout = attrs.map((n) => `${n}:${mesh.geometry.attributes[n].itemSize}`).join(",");
          add(material, layout, instanced, 1);
          if (!src.transparent && src.opacity >= 1 && !(src as THREE.ShaderMaterial).isShaderMaterial) add(ghostDepth, layout, instanced, 0);
        });
      return out;
    },
    ghostsCached: () => ghosts.size,
    setSeason(mix) {
      for (const p of seasonal) {
        seasonColor(p.role, p.base, p.k, mix, color);
        if (p.soft < 1) color.lerpColors(p.base, color, p.soft);
        batches[p.batch].mesh.setColorAt(p.instance, color);
      }
      for (const [owner, list] of crowns) for (const c of list) crownColor(owner, c.role, c.material.color);
    },
    seasonal: () => seasonal.length,
    moving(seen) {
      if (!turned) return false;
      spun ??= spinning.map((s) => new THREE.Sphere(new THREE.Vector3().setFromMatrixPosition(s.base).applyMatrix4(group.matrixWorld), SPIN_REACH));
      return spun.some(seen);
    },
    update(time) {
      turned = spinning.length > 0 && time !== spunAt;
      spunAt = time;
      for (const s of spinning) {
        rot.makeRotationY(time * s.speed);
        m4.copy(s.base).multiply(s.pivot).multiply(rot);
        batches[s.batch].mesh.setMatrixAt(s.instance, m4);
      }
    },
    prototype(key) {
      return protos.get(key)!;
    },
    extend(more) {
      const keyed = new Map<string, Piece[]>();
      for (const p of more) keyed.set(p.key, [...(keyed.get(p.key) ?? []), p]);
      // Every new variant is built first, so each batch grows once for the whole call: growing a BatchedMesh copies all
      // of its geometry (or instance) buffers, and growing it once per added part made the station's load quadratic.
      const fresh = new Map<string, Part[]>();
      for (const [key, list] of keyed) {
        if (variantSlots.has(key)) continue;
        const proto = list[0].build();
        protos.set(key, proto);
        fresh.set(key, merge(partsOf(proto).map(classify)));
      }
      type Growth = { material: THREE.Material; vertices: number; instances: number };
      const grow = new Map<string, Growth>();
      const growthOf = (material: THREE.Material): Growth => {
        let g = grow.get(material.uuid);
        if (!g) grow.set(material.uuid, (g = { material, vertices: 0, instances: 0 }));
        return g;
      };
      for (const [key, list] of keyed) {
        const merged = fresh.get(key);
        if (merged)
          for (const m of merged) {
            const g = growthOf(m.material);
            g.vertices += m.geometry.attributes.position.count;
            g.instances += list.length;
          }
        else for (const s of variantSlots.get(key)!) growthOf(batches[s.batch].mesh.material as THREE.Material).instances += list.length;
      }
      for (const [uuid, g] of grow) {
        const b = batchIndex.get(uuid);
        if (b === undefined) {
          batchIndex.set(uuid, batches.length);
          const mesh = batchOf(g.material, Math.max(1, g.instances), Math.max(1, g.vertices));
          group.add(mesh);
          batches.push({ mesh, ids: [] });
          stats.batches++;
          continue;
        }
        const mesh = batches[b].mesh as THREE.BatchedMesh & { _maxVertexCount: number; _maxInstanceCount: number };
        if (g.vertices > 0) mesh.setGeometrySize(mesh._maxVertexCount + g.vertices, 0);
        if (g.instances > 0) mesh.setInstanceCount(mesh._maxInstanceCount + g.instances);
      }
      for (const [key, list] of keyed) {
        const merged = fresh.get(key);
        if (merged) {
          const slots: Slot[] = [];
          for (const m of merged) {
            const b = batchIndex.get(m.material.uuid)!;
            const bm = batches[b];
            bm.mesh.castShadow ||= m.shadow && !m.material.transparent;
            bm.ids.push(bm.mesh.addGeometry(m.geometry));
            slots.push(slotOf(m, b, bm.ids.length - 1));
          }
          variantSlots.set(key, slots);
          stats.variants++;
          stats.geometries += merged.length;
          stats.geometriesByKey[key] = merged.length;
        }
        stats.copiesByKey[key] = (stats.copiesByKey[key] ?? 0) + list.length;
        for (const piece of list) place(piece, variantSlots.get(key)!);
      }
      for (const p of more) pieceByOwner.set(p.owner, [...(pieceByOwner.get(p.owner) ?? []), p]);
      for (const b of batches) {
        b.mesh.boundingSphere = null;
        b.mesh.boundingBox = null;
      }
      spun = null;
      stats.pieces += more.length;
      if (!detailOn) for (const p of more) for (const o of owned.get(p.owner) ?? []) if (o.detail) batches[o.batch].mesh.setVisibleAt(o.instance, false);
    },
  };
}
