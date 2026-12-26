import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PROP_BUILDS } from "../src/fx/props";
import { FLUSH, layered } from "../src/items/kit";
import { ISO } from "../src/scene/camera";
import { COPLANAR, clashes, facesOf, type Clash } from "./coplanar";
import { builtAll } from "./models";

function report(owner: string, list: Clash[]): string[] {
  return list.map((c) => `${owner}: ${c.a} | ${c.b} ${(c.area * 1e4).toFixed(2)} cm² gap ${(c.gap * 1e3).toFixed(2)} mm`);
}

function pair(lift: number, same = false): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: "#ffffff" });
  const a = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), body);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.01, 0.5), same ? body : new THREE.MeshStandardMaterial({ color: "#000000" }));
  a.name = "body";
  b.name = "decal";
  b.position.y = 0.045 + lift;
  g.add(a, b);
  return g;
}

describe("coplanar faces (z-fighting)", () => {
  it("keeps the flush step and the layer lattice above the depth tolerance", () => {
    expect(FLUSH).toBeGreaterThan(COPLANAR.gap);
    expect(FLUSH / 2).toBeGreaterThan(COPLANAR.gap);
    const tops = [0, 1, 2].map((t) => layered(0.4321, t, 3));
    for (let i = 0; i < tops.length; i++) for (let j = i + 1; j < tops.length; j++) expect(Math.abs(tops[i] - tops[j])).toBeGreaterThan(COPLANAR.gap);
  });

  it("skips only undersides that the iso camera can never face", () => {
    const down = COPLANAR.down;
    const v = ISO;
    const reach = Math.sqrt(1 - down * down) * Math.hypot(v.x, v.z) + down * v.y;
    expect(reach).toBeLessThan(0);
  });

  it("finds a decal sitting flush on a body and clears it once lifted", () => {
    expect(clashes(facesOf([pair(0)])).map((c) => `${c.a}|${c.b}`)).toEqual(["body|decal"]);
    expect(clashes(facesOf([pair(FLUSH)]))).toEqual([]);
  });

  it("treats two faces of one material and tint as one surface", () => {
    expect(clashes(facesOf([pair(0, true)]))).toEqual([]);
  });

  it("builds no item or decor kind with two overlapping faces on one plane", () => {
    const bad = builtAll().flatMap((b) => report(b.p.kind, clashes(facesOf([b.root, ...b.extras]))).map((line) => `${line} (${b.p.id})`));
    expect(bad).toEqual([]);
  });

  it("builds no held prop with two overlapping faces on one plane", () => {
    const bad = Object.entries(PROP_BUILDS).flatMap(([kind, build]) => report(`prop ${kind}`, clashes(facesOf([build()]))));
    expect(bad).toEqual([]);
  });
});
