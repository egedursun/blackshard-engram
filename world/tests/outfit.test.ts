import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BODIES, OUTFITS, PROPORTIONS, bodyFor, lookFor } from "../src/character/outfit";
import { JOINTS, OFFSET, PARENT, buildRig } from "../src/character/rig";
import { parseView } from "../src/view";

describe("body types and outfits", () => {
  it("maps the profile gender to a body type", () => {
    expect(bodyFor("female")).toBe("female");
    expect(bodyFor("male")).toBe("male");
    expect(bodyFor("other")).toBe("male");
    expect(bodyFor(undefined)).toBe("male");
    expect(parseView("?body=female", false).body).toBe("female");
    expect(parseView("", false).body).toBeNull();
  });

  it("builds every body type on the same joints and pivots", () => {
    for (const body of BODIES) {
      const rig = buildRig(lookFor(body));
      for (const name of JOINTS) {
        const p = PARENT[name];
        expect(rig.joints[name].parent).toBe(p ? rig.joints[p] : rig.root);
        expect(rig.joints[name].position.toArray()).toEqual(OFFSET[name].map(Number));
      }
    }
  });

  it("gives each body its own default outfit and proportions", () => {
    expect(OUTFITS.female.hair.style).not.toBe(OUTFITS.male.hair.style);
    expect(OUTFITS.female.top.color).not.toBe(OUTFITS.male.top.color);
    expect(PROPORTIONS.female.chest.w).toBeLessThan(PROPORTIONS.male.chest.w);
    expect(PROPORTIONS.female.shoulder.s).toBeLessThan(PROPORTIONS.male.shoulder.s);
    const tall = (body: "male" | "female") => {
      const box = new THREE.Box3();
      buildRig(lookFor(body)).root.traverse((o) => {
        if (/^body\.hair/.test(o.name) && (o as THREE.Mesh).isMesh) box.expandByObject(o);
      });
      return box.max.y - box.min.y;
    };
    expect(tall("female") - tall("male")).toBeGreaterThan(0.15);
  });

  it("takes the outfit colours from data", () => {
    const custom = { ...OUTFITS.male, top: { ...OUTFITS.male.top, color: "#123456" } };
    const rig = buildRig({ body: "male", outfit: custom });
    const chest = rig.root.getObjectByName("body.chest") as THREE.Mesh;
    expect((chest.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("123456");
  });
});

describe("character setting", () => {
  it("uses the setting first, then the profile gender, and male for other", async () => {
    const { resolveBody, characterStore, CHARACTER_TEXT } = await import("../src/settings/character");
    expect(resolveBody(null, { gender: "female" })).toBe("female");
    expect(resolveBody(null, { gender: "male" })).toBe("male");
    expect(resolveBody(null, { gender: "other" })).toBe("male");
    expect(resolveBody("male", { gender: "female" })).toBe("male");
    expect(resolveBody("female", null)).toBe("female");
    expect(resolveBody("female", null, "male")).toBe("male");
    const store = characterStore({ body: null }, { gender: "female" });
    const seen: string[] = [];
    store.subscribe((b) => seen.push(b));
    expect(store.get()).toBe("female");
    expect(store.choose("male")).toEqual({ body: "male" });
    store.apply({}, { gender: "female" });
    expect(store.get()).toBe("male");
    store.apply({ body: null });
    expect(store.get()).toBe("female");
    expect(seen).toEqual(["male", "female"]);
    for (const k of ["title", "male", "female"] as const) {
      expect(CHARACTER_TEXT[k].tr.length).toBeGreaterThan(0);
      expect(CHARACTER_TEXT[k].en.length).toBeGreaterThan(0);
    }
    expect(CHARACTER_TEXT.title).toEqual({ tr: "Karakter", en: "Character" });
  });
});

describe("outfits read on the station floors", () => {
  it("keeps every body's jacket at least 3:1 against every floor", async () => {
    const { FLOORS, contrast } = await import("../src/scene/theme");
    const floors = Object.entries(FLOORS).map(([id, f]) => [id, typeof f === "string" ? f : (f as { color: string }).color] as const);
    for (const [, f] of floors) expect(f).toMatch(/^#[0-9a-f]{6}$/i);
    expect(floors.length).toBeGreaterThan(5);
    for (const body of BODIES) for (const [id, f] of floors) expect(contrast(f, OUTFITS[body].top.color), `${body} ${id}`).toBeGreaterThanOrEqual(3);
  });
});
