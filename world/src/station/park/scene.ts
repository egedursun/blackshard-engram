import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { AudioEngine } from "../../audio/engine";
import type { Box } from "../../house";
import { mat } from "../../items/kit";
import { materialClass } from "../../scene/instancer";
import type { SoundBank } from "../../sfx/bank";
import { Player, inReach, type Loop } from "../../sfx/director";
import { ZONE } from "../../sfx/rules";
import { station, type Venue } from "../layout";
import type { VenueLayer } from "../venues";
import { PARK_DIMS as D } from "./dims";
import { PARK_TONES as T } from "./theme";

// The park's floors and the pond's water, from the features scripts/venues/park.mjs wrote for this venue:
// - the loop's sand walking lane (soft tiles, a dashed centre line) and terracotta running lane (white edge lines, a
//   start line at the start post), the cross of stone paths, the plaza, the fitness corner's sage rubber tiles and the
//   buffet's forecourt, all merged into one mesh in the house's matte class (coloured per vertex), each floor at its
//   own height (PARK_DIMS.floor) over the turf so no two of them share a plane;
// - the pond's water: one mesh with a calm, slow ripple and a soft sky reflection in the shader (no geometry rebuilt
//   per frame; still under reduced motion), lit like everything else so it darkens at night, the cascade's falling
//   sheet and the foam at its foot in the same draw;
// - the cascade's sound: the house fountain loop, placed at the cascade and heard within a few metres.
type Feature = { kind: string; name: string; box: Box; venue?: string };

export const PARK_SOUND = { cascade: { sound: "fountain-loop", gain: 0.22, reach: 8 } };

const F = D.floor;

// Geometry merged into one vertex-coloured mesh in the house's matte class.
class Floors {
  private geos: THREE.BufferGeometry[] = [];
  private paint(g: THREE.BufferGeometry, color: string): void {
    const c = new THREE.Color(color);
    const n = g.getAttribute("position").count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
    this.geos.push(g);
  }
  // A slab from the deck up to `top`: its sides show the floor's thickness at its edges.
  slab(b: Box, top: number, color: string): void {
    this.paint(new THREE.BoxGeometry(b[2] - b[0], top, b[3] - b[1]).translate((b[0] + b[2]) / 2, top / 2, (b[1] + b[3]) / 2).toNonIndexed(), color);
  }
  // A face-up tile at `y`.
  quad(b: Box, y: number, color: string): void {
    if (b[2] - b[0] < 1e-3 || b[3] - b[1] < 1e-3) return;
    this.paint(new THREE.PlaneGeometry(b[2] - b[0], b[3] - b[1]).rotateX(-Math.PI / 2).translate((b[0] + b[2]) / 2, y, (b[1] + b[3]) / 2).toNonIndexed(), color);
  }
  mesh(name: string): THREE.Mesh | null {
    if (!this.geos.length) return null;
    const m = new THREE.Mesh(mergeGeometries(this.geos, false)!, materialClass(mat(T.paver, { rough: 0.6 }))!);
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = true;
    m.geometry.computeBoundingSphere();
    for (const g of this.geos) g.dispose();
    this.geos = [];
    return m;
  }
}

const hashed = (x: number, y: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

// Rows of pavers along a strip's length in a running bond, with a darker edge course on both long sides, laid over a
// joint bed so the hairline gaps read.
function pavers(k: Floors, b: Box, o: { tile: number; row: number; edge: number; a: string; b: string; edgeTone: string }): void {
  const top = F.path;
  const gap = 0.01;
  k.slab(b, top - 0.003, T.joint);
  const along = b[2] - b[0] >= b[3] - b[1];
  const [a0, a1, c0, c1] = along ? [b[0], b[2], b[1], b[3]] : [b[1], b[3], b[0], b[2]];
  const box = (p: number, q: number, u: number, v: number): Box => (along ? [p + gap / 2, u + gap / 2, q - gap / 2, v - gap / 2] : [u + gap / 2, p + gap / 2, v - gap / 2, q - gap / 2]);
  const edge = Math.min(o.edge, (c1 - c0) / 4);
  for (const [u, v] of [
    [c0, c0 + edge],
    [c1 - edge, c1],
  ])
    for (let p = a0, i = 0; p < a1 - 1e-6; p += o.row, i++) k.quad(box(p, Math.min(a1, p + o.row), u, v), top, o.edgeTone);
  const rows = Math.max(1, Math.round((c1 - c0 - 2 * edge) / o.row));
  const w = (c1 - c0 - 2 * edge) / rows;
  for (let j = 0; j < rows; j++) {
    const u = c0 + edge + j * w;
    for (let p = a0 - (j % 2 ? o.tile / 2 : 0), i = 0; p < a1 - 1e-6; p += o.tile, i++) {
      const p0 = Math.max(a0, p);
      const p1 = Math.min(a1, p + o.tile);
      if (p1 - p0 < 0.05) continue;
      k.quad(box(p0, p1, u, u + w), top, hashed(p0, u) < 0.5 ? o.a : o.b);
    }
  }
}

// A square grid of tiles in two tones inside a border course.
function grid(k: Floors, b: Box, o: { top: number; cell: number; border: number; a: string; b: string; edgeTone: string; bed: string; gap: number }): void {
  k.slab(b, o.top - 0.002, o.bed);
  const g = o.gap / 2;
  const r = o.border;
  k.quad([b[0] + g, b[1] + g, b[2] - g, b[1] + r - g], o.top, o.edgeTone);
  k.quad([b[0] + g, b[3] - r + g, b[2] - g, b[3] - g], o.top, o.edgeTone);
  k.quad([b[0] + g, b[1] + r + g, b[0] + r - g, b[3] - r - g], o.top, o.edgeTone);
  k.quad([b[2] - r + g, b[1] + r + g, b[2] - g, b[3] - r - g], o.top, o.edgeTone);
  const inner: Box = [b[0] + r, b[1] + r, b[2] - r, b[3] - r];
  const nx = Math.max(1, Math.round((inner[2] - inner[0]) / o.cell));
  const nz = Math.max(1, Math.round((inner[3] - inner[1]) / o.cell));
  const sx = (inner[2] - inner[0]) / nx;
  const sz = (inner[3] - inner[1]) / nz;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const x = inner[0] + i * sx;
      const z = inner[1] + j * sz;
      k.quad([x + g, z + g, x + sx - g, z + sz - g], o.top, (i + j) % 2 ? o.a : o.b);
    }
}

// The four runs of a lane, and the outer and inner rectangles they make.
function ring(list: Feature[]): { runs: Box[]; outer: Box; inner: Box } {
  const runs = list.map((f) => f.box);
  const outer: Box = [Math.min(...runs.map((b) => b[0])), Math.min(...runs.map((b) => b[1])), Math.max(...runs.map((b) => b[2])), Math.max(...runs.map((b) => b[3]))];
  const inner: Box = [Math.min(...runs.map((b) => b[2])), Math.min(...runs.map((b) => b[3])), Math.max(...runs.map((b) => b[0])), Math.max(...runs.map((b) => b[1]))];
  return { runs, outer, inner };
}

// A line drawn as four strips just inside (`inset` > 0) or outside a rectangle.
function outline(k: Floors, r: Box, inset: number, w: number, y: number, color: string): void {
  const [x0, z0, x1, z1] = [r[0] + inset, r[1] + inset, r[2] - inset, r[3] - inset];
  const h = w / 2;
  k.quad([x0 - h, z0 - h, x1 + h, z0 + h], y, color);
  k.quad([x0 - h, z1 - h, x1 + h, z1 + h], y, color);
  k.quad([x0 - h, z0 + h, x0 + h, z1 - h], y, color);
  k.quad([x1 - h, z0 + h, x1 + h, z1 - h], y, color);
}

function lanes(k: Floors, walk: Feature[], run: Feature[]): void {
  // The walking lane: sand rubber in soft panels over a joint bed, a dashed line along its middle.
  if (walk.length) {
    const W = ring(walk);
    for (const b of W.runs) {
      k.slab(b, F.walk - 0.002, T.walkDeep);
      const along = b[2] - b[0] >= b[3] - b[1];
      const len = along ? b[2] - b[0] : b[3] - b[1];
      const n = Math.max(1, Math.round(len / 1.2));
      const step = len / n;
      for (let i = 0; i < n; i++) {
        const p = (along ? b[0] : b[1]) + i * step;
        const t: Box = along ? [p + 0.004, b[1] + 0.004, p + step - 0.004, b[3] - 0.004] : [b[0] + 0.004, p + 0.004, b[2] - 0.004, p + step - 0.004];
        k.quad(t, F.walk, hashed(p, i) < 0.5 ? T.walk : T.walkDeep);
      }
    }
    const mid = (W.outer[2] - W.outer[0] - (W.inner[2] - W.inner[0])) / 4;
    const r: Box = [W.outer[0] + mid, W.outer[1] + mid, W.outer[2] - mid, W.outer[3] - mid];
    const dash = 0.6;
    const y = F.walk + 0.0015;
    for (const [a, b, fixed, horizontal] of [
      [r[0], r[2], r[1], true],
      [r[0], r[2], r[3], true],
      [r[1], r[3], r[0], false],
      [r[1], r[3], r[2], false],
    ] as const)
      for (let p = a + 0.2; p < b - 0.2; p += dash * 2) {
        const q = Math.min(b - 0.2, p + dash);
        k.quad(horizontal ? [p, fixed - 0.02, q, fixed + 0.02] : [fixed - 0.02, p, fixed + 0.02, q], y, T.line);
      }
  }
  // The running lane: terracotta rubber with white edge lines.
  if (run.length) {
    const R = ring(run);
    for (const b of R.runs) k.slab(b, F.run, T.run);
    outline(k, R.outer, 0.06, 0.05, F.run + 0.0015, T.line);
    outline(k, R.inner, -0.06, 0.05, F.run + 0.0015, T.line);
    // The start line across the lane at the start post.
    const post = station.items.find((i) => i.item === "park_track");
    if (post) {
      const x = (post.box[0] + post.box[2]) / 2;
      const south = R.runs.find((b) => b[3] >= R.outer[3] - 1e-3 && b[2] - b[0] > b[3] - b[1]);
      if (south) {
        k.quad([x - 0.04, south[1] + 0.085, x + 0.04, south[3] - 0.085], F.run + 0.0015, T.line);
        for (let i = 0; i < 6; i++) k.quad([x + 0.06, south[1] + 0.2 + i * 0.14, x + 0.13, south[1] + 0.27 + i * 0.14], F.run + 0.0015, i % 2 ? T.run : T.line);
      }
    }
  }
}

// The pond's water: a still surface inside the coping, east of the cascade wall; the cascade's falling sheet under
// its lip; a band of foam at its foot. `kind` tells the shader which (0 still, 1 falling, 2 foam).
function waterGeometry(pond: Box): THREE.BufferGeometry {
  const P = D.pond;
  const c = P.copingW;
  const [x0, z0, x1, z1] = [pond[0] + c, pond[1] + c, pond[2] - c, pond[3] - c];
  const face = x0 + P.cascade.w;
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, kind: number) => {
    const n = g.getAttribute("position").count;
    g.setAttribute("kind", new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
    g.deleteAttribute("uv");
    parts.push(g.toNonIndexed());
  };
  add(new THREE.PlaneGeometry(x1 - face, z1 - z0, 24, 16).rotateX(-Math.PI / 2).translate((face + x1) / 2, P.water, (z0 + z1) / 2), 0);
  const top = P.cascade.h - 0.05;
  add(new THREE.PlaneGeometry(z1 - z0 - 0.3, top - P.water).rotateY(Math.PI / 2).translate(face + 0.03, (top + P.water) / 2, (z0 + z1) / 2), 1);
  add(new THREE.PlaneGeometry(0.28, z1 - z0 - 0.3).rotateX(-Math.PI / 2).translate(face + 0.14, P.water + 0.0015, (z0 + z1) / 2), 2);
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  g.computeBoundingSphere();
  return g;
}

function waterMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: T.water, roughness: 0.22, metalness: 0.05, transparent: true, opacity: 0.86, depthWrite: false });
  m.name = "park.water";
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float kind;\nvarying float vKind;\nvarying vec3 vWorld;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvKind = kind;\n\tvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uTime;
varying float vKind;
varying vec3 vWorld;
float parkRipple(vec2 p, float t) {
  return 0.5 * sin(dot(p, vec2(0.83, 0.55)) * 1.6 + t * 0.5) + 0.35 * sin(dot(p, vec2(-0.42, 0.91)) * 2.3 - t * 0.42) + 0.2 * sin(dot(p, vec2(0.97, -0.26)) * 3.7 + t * 0.7);
}`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
	{
		vec2 p = vWorld.xz;
		float r = parkRipple(p, uTime);
		if (vKind < 0.5) {
			vec2 grad = vec2(parkRipple(p + vec2(0.05, 0.0), uTime) - r, parkRipple(p + vec2(0.0, 0.05), uTime) - r) / 0.05;
			normal = normalize(normal + (viewMatrix * vec4(-grad.x * 0.03, 0.0, -grad.y * 0.03, 0.0)).xyz);
			float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.0);
			diffuseColor.rgb = mix(diffuseColor.rgb * (0.97 + 0.03 * r), vec3(0.7, 0.82, 0.9), clamp(0.05 + fres * 0.32 + 0.025 * r, 0.0, 0.45));
		} else if (vKind < 1.5) {
			float s = fract(vWorld.y * 2.6 + uTime * 1.3 + sin(vWorld.z * 7.0) * 0.35);
			diffuseColor.rgb = mix(vec3(0.68, 0.84, 0.9), vec3(0.97, 0.99, 1.0), 0.45 + 0.5 * smoothstep(0.5, 1.0, s));
			diffuseColor.a = 0.85;
		} else {
			float f = 0.5 + 0.5 * sin(vWorld.x * 16.0 - uTime * 2.4 + sin(vWorld.z * 6.0) * 2.0);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.98, 1.0), 0.55 + 0.3 * f);
			diffuseColor.a = 0.55 + 0.3 * f;
		}
	}`,
      );
  };
  m.customProgramCacheKey = () => "park-water";
  return m;
}

// The cascade's fountain loop, started and stopped as the listener comes within reach, like the house's item beds.
class CascadeSound {
  private readonly player: Player;
  private loop: Loop | null = null;
  constructor(
    private readonly engine: AudioEngine,
    bank: SoundBank,
    private readonly at: { x: number; z: number },
  ) {
    this.player = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), Math.random);
    void bank.load(PARK_SOUND.cascade.sound);
  }
  update(time: number): void {
    const S = PARK_SOUND.cascade;
    this.player.tick(time);
    const near = inReach(this.engine.listenerAt(), { at: this.at, reach: S.reach }, this.loop !== null);
    if (near && !this.loop) this.loop = this.player.loop(S.sound, this.at, S.gain, ZONE.fade, 1, S.reach);
    else if (!near && this.loop) {
      this.loop.stop(ZONE.fade);
      this.loop = null;
    }
  }
}

export function parkFeatures(v: Venue): Feature[] {
  return ((station as unknown as { features?: Feature[] }).features ?? []).filter((f) => f.venue === v.id);
}

export function buildParkScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "park.scene";
  const features = parkFeatures(v);
  const named = (n: string) => features.filter((f) => f.name === n);
  const k = new Floors();
  lanes(k, named("park yuruyus seridi"), named("park kosu seridi"));
  const paver = { tile: 0.6, row: 0.3, edge: 0.15, a: T.paver, b: T.paverAlt, edgeTone: T.paverEdge };
  for (const f of [...named("park yolu"), ...named("park giris yolu")]) pavers(k, f.box, paver);
  for (const f of named("park meydani")) grid(k, f.box, { top: F.path, cell: 0.6, border: 0.3, a: T.plaza, b: T.plazaAlt, edgeTone: T.paverEdge, bed: T.joint, gap: 0.01 });
  for (const f of named("park spor zemini")) grid(k, f.box, { top: F.rubber, cell: 1.0, border: 0.1, a: T.rubberFloor, b: T.rubberFloorAlt, edgeTone: T.rubberEdge, bed: T.rubberFloorAlt, gap: 0.008 });
  for (const f of named("park bufe onu")) pavers(k, f.box, { tile: 0.45, row: 0.45, edge: 0.15, a: T.forecourt, b: T.forecourtAlt, edgeTone: T.paverEdge });
  const floors = k.mesh("park.floors");
  if (floors) group.add(floors);

  const time = { value: 0 };
  const pond = features.find((f) => f.kind === "pond");
  let water: THREE.Mesh | null = null;
  let cascade = { x: 0, z: 0 };
  if (pond) {
    water = new THREE.Mesh(waterGeometry(pond.box), waterMaterial(time));
    water.name = "park.water";
    water.castShadow = false;
    water.receiveShadow = true;
    water.renderOrder = 1;
    group.add(water);
    cascade = { x: pond.box[0] + D.pond.copingW + D.pond.cascade.w, z: (pond.box[1] + pond.box[3]) / 2 };
  }
  let sound: CascadeSound | null = null;
  return {
    group,
    update(t) {
      time.value = still ? 0 : t;
      sound?.update(t);
    },
    moving: (seen) => !still && !!water && seen(water.geometry.boundingSphere!),
    listen(audio, bank) {
      if (pond) sound ??= new CascadeSound(audio, bank, cascade);
    },
  };
}
