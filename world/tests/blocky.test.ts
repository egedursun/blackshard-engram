import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

const made = vi.hoisted(() => [] as { cls: string; args: unknown[]; file: string }[]);

vi.mock("three", async (load) => {
  const T = (await load()) as Record<string, unknown>;
  const watched = ["SphereGeometry", "TorusGeometry", "TorusKnotGeometry", "CapsuleGeometry", "CylinderGeometry", "ConeGeometry", "CircleGeometry", "RingGeometry", "LatheGeometry", "TubeGeometry", "IcosahedronGeometry", "OctahedronGeometry", "DodecahedronGeometry", "TetrahedronGeometry", "PolyhedronGeometry", "ExtrudeGeometry", "ShapeGeometry"];
  const caller = (): string => {
    // Stack lines on Windows carry backslashes; the mock factory is hoisted above the imports, so tests/posix-path.ts's
    // toPosix is spelt out here.
    const lines = (new Error().stack ?? "").split("\n").slice(3);
    for (const l of lines) {
      const m = /(\/[^\s():]+\/world\/(src\/[^\s():]+?\.tsx?))/.exec(l.replace(/\\/g, "/"));
      if (m && m[2] !== "src/items/facet.ts") return m[2];
    }
    return "?";
  };
  const out: Record<string, unknown> = { ...T };
  for (const name of watched) {
    const Base = T[name] as new (...a: unknown[]) => object;
    out[name] = class extends Base {
      constructor(...a: unknown[]) {
        super(...a);
        made.push({ cls: name, args: a, file: caller() });
      }
    };
  }
  return out;
});

import * as THREE from "three";
import { FACET, FACET_HOME, POLY_CLASSES, RADIAL_ARGS, ROUND_ALLOW, ROUND_CLASSES } from "../src/items/blocky-rules";
import { roofFaces, terraceRect } from "../src/scene/building";
import { posixRelative } from "./posix-path";

const ROOT = resolve(__dirname, "..");
const TAU = Math.PI * 2;

function allowed(file: string, cls: string): boolean {
  return ROUND_ALLOW.some((a) => a.file === file && (a.geometry === "*" || a.geometry === cls));
}

function turns(pts: THREE.Vector2[]): number[] {
  const ring = pts.length > 2 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-9 ? pts.slice(0, -1) : pts;
  const n = ring.length;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n];
    const b = ring[i];
    const c = ring[(i + 1) % n];
    const u = new THREE.Vector2().subVectors(b, a);
    const v = new THREE.Vector2().subVectors(c, b);
    if (u.length() < 1e-9 || v.length() < 1e-9) continue;
    out.push((Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.dot(v))) * 180) / Math.PI);
  }
  return out;
}

function smoothRun(pts: THREE.Vector2[]): boolean {
  let run = 0;
  for (const t of [...turns(pts), ...turns(pts)]) {
    run = t > 0.5 && t < FACET.smallTurn ? run + 1 : 0;
    if (run >= FACET.run) return true;
  }
  return false;
}

function outlineProblem(shape: THREE.Shape): string | null {
  for (const path of [shape, ...shape.holes]) {
    const curved = path.curves.find((c) => !(c as THREE.LineCurve).isLineCurve);
    if (curved) return `a ${curved.type} in its outline`;
    if (smoothRun(path.getPoints())) return "an outline sampled from a smooth curve";
  }
  return null;
}

function problem(m: { cls: string; args: unknown[] }): string | null {
  if ((ROUND_CLASSES as readonly string[]).includes(m.cls)) return "a smooth round solid";
  if ((POLY_CLASSES as readonly string[]).includes(m.cls)) {
    const detail = (m.args[m.cls === "PolyhedronGeometry" ? 3 : 1] as number | undefined) ?? 0;
    return detail > 0 ? `a subdivided polyhedron (detail ${detail})` : null;
  }
  const r = RADIAL_ARGS[m.cls];
  if (r) {
    const seg = (m.args[r.seg] as number | undefined) ?? r.fallback;
    const arc = r.arc === undefined ? TAU : ((m.args[r.arc] as number | undefined) ?? TAU);
    const cap = Math.ceil((FACET.sides * Math.min(Math.abs(arc), TAU)) / TAU - 1e-9);
    return seg > cap ? `${seg} radial segments over ${((arc * 180) / Math.PI).toFixed(0)} degrees, more than ${cap}` : null;
  }
  if (m.cls === "ExtrudeGeometry" || m.cls === "ShapeGeometry") {
    const shapes = (Array.isArray(m.args[0]) ? m.args[0] : [m.args[0]]) as THREE.Shape[];
    for (const s of shapes) {
      const p = s && outlineProblem(s);
      if (p) return p;
    }
  }
  return null;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

let built = false;
async function buildEverything(): Promise<void> {
  if (built) return;
  built = true;
  vi.resetModules();
  const { useMoves } = await import("../src/anim/moves");
  useMoves(await import("../src/anim/kits"));
  const { placed, placedExtra, extrasOf, placements, loadLateItems } = await import("../src/items/catalog");
  await loadLateItems();
  const { buildLive } = await import("../src/fx/live");
  const { PROP_BUILDS } = await import("../src/fx/props");
  const { warmCapsule } = await import("../src/fx/capsule");
  const { warmMarks } = await import("../src/fx/marks");
  const { buildBuilding, skyOpenings, WALL_T } = await import("../src/scene/building");
  const { buildExterior } = await import("../src/scene/exterior");
  const { buildSpace } = await import("../src/scene/space");
  buildBuilding();
  buildExterior(false);
  buildSpace(skyOpenings(), WALL_T, false);
  for (const p of placements()) {
    buildLive(p);
    placed(p);
    extrasOf(p).forEach((e, k) => placedExtra(e, `${p.id}.extra${k}`));
  }
  for (const make of Object.values(PROP_BUILDS)) make();
  const { buildWork } = await import("../src/hobby/models");
  const { HOBBIES } = await import("../src/hobby/state");
  for (const h of HOBBIES) for (const work of h.works) for (const colour of h.colours) buildWork({ hobby: h.id, work, colour, made_at: 1 });
  warmCapsule("#ffffff");
  warmMarks();
}

describe("blocky brand language", () => {
  it("builds no smooth round geometry in any room item, decor, prop, effect, the station or its exterior", async () => {
    await buildEverything();
    expect(made.length).toBeGreaterThan(500);
    const bad = new Map<string, number>();
    for (const m of made) {
      const p = problem(m);
      if (!p || allowed(m.file, m.cls)) continue;
      const key = `${m.file}: ${m.cls} with ${p}`;
      bad.set(key, (bad.get(key) ?? 0) + 1);
    }
    expect([...bad.entries()].map(([k, n]) => `${k} (x${n})`).sort()).toEqual([]);
  });

  it("makes every round shape in source through the facet builders, and draws no curved outline", () => {
    const direct = new RegExp(`new THREE\\.(${[...ROUND_CLASSES, ...Object.keys(RADIAL_ARGS), ...POLY_CLASSES].join("|")})\\(`, "g");
    const curve = /\.(absarc|absellipse|ellipse|quadraticCurveTo|bezierCurveTo|splineThru)\(/;
    const bad: string[] = [];
    for (const file of sources(join(ROOT, "src"))) {
      const rel = posixRelative(ROOT, file);
      if (rel === FACET_HOME) continue;
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const hit of line.matchAll(direct)) if (!allowed(rel, hit[1])) bad.push(`${rel}:${i + 1} builds ${hit[1]} directly`);
          if (curve.test(line)) bad.push(`${rel}:${i + 1} draws a curved outline`);
        });
    }
    expect(bad).toEqual([]);
  });

  it("keeps an allowlist that is reviewed, explained and still needed", async () => {
    await buildEverything();
    for (const a of ROUND_ALLOW) {
      expect(a.reason.trim().length, a.file).toBeGreaterThan(40);
      expect(
        made.some((m) => m.file === a.file && (a.geometry === "*" || m.cls === a.geometry) && problem(m)),
        `${a.file} ${a.geometry} is allowlisted but builds nothing round`,
      ).toBe(true);
    }
  });

  it("gives the terrace a stepped pavilion of flat glass facets, not a dome", () => {
    const t = terraceRect()!;
    const faces = roofFaces(t);
    expect(faces.length).toBeLessThanOrEqual(9);
    const normals = new Set<string>();
    for (const f of faces) {
      const [a, b, c] = f.map((p) => new THREE.Vector3(...p));
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
      for (const p of f) expect(Math.abs(n.dot(new THREE.Vector3(...p).sub(a)))).toBeLessThan(1e-6);
      normals.add(n.toArray().map((v) => Math.abs(v).toFixed(3)).join(","));
    }
    expect(normals.size).toBeLessThanOrEqual(5);
  });
});
