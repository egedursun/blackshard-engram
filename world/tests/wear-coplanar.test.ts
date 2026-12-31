import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHEST_LAYERS, LAYER, layChest, layChestNow, spanOf } from "../src/anim/kits/chest-layers";
import { useChestLayers } from "../src/character/clothes";
import { BODIES, BUILDS, SERVED, lookFor, outfitOf, type BodyType } from "../src/character/outfit";
import { buildRig, skins, type Rig } from "../src/character/rig";
import { character } from "../src/settings/character";
import type { Look, Worn } from "../src/protocol";
import wardrobe from "../src/protocol/wardrobe.json";
import { clashes, facesOf } from "./coplanar";

// Every way the catalog can cover the torso (each top bare and under the jacket, the jacket alone, each one-piece) worn
// with each accessory that lies on the chest, alone and all together, on every body and build. The chest's layers
// (the tie, the necklace, the scarf, the open jacket's lapels and the collar points over them, the backpack straps)
// must share no plane with anything, and their front faces must stand a clear layer step off whatever lies under or
// over them.

const worn = (piece: string, colour: string, pattern = "plain"): Worn => ({ piece, colour, pattern, tone: null });

const pieces = wardrobe.pieces as { id: string; slot: string }[];
const of = (slot: string) => pieces.filter((p) => p.slot === slot).map((p) => p.id);

const CHEST_EXTRAS = ["tie", "necklace", "scarf", "backpack"];

function wears(): [string, Partial<Look>][] {
  const out: [string, Partial<Look>][] = [];
  for (const top of of("top")) {
    out.push([top, { top: worn(top, "green"), outer: null, one_piece: null }]);
    for (const outer of of("outer")) out.push([`${top} under ${outer}`, { top: worn(top, "green"), outer: worn(outer, "blue"), one_piece: null }]);
  }
  for (const outer of of("outer")) out.push([outer, { top: null, outer: worn(outer, "blue"), one_piece: null }]);
  for (const one of of("one_piece")) out.push([one, { top: null, outer: null, bottom: null, one_piece: worn(one, "green") }]);
  return out;
}

function sets(): [string, Worn[]][] {
  return [
    ...CHEST_EXTRAS.map((x): [string, Worn[]] => [x, [worn(x, "brown")]]),
    ["checked scarf", [worn("scarf", "brown", "checked")]],
    ["all four", [worn("backpack", "brown"), worn("scarf", "brown", "checked"), worn("tie", "red"), worn("necklace", "brown")]],
  ];
}

const NAMED = new RegExp(`^(${CHEST_LAYERS.map((l) => l.replace(/\./g, "\\.")).join("|")})$`);

function faults(body: BodyType): string[] {
  const bad: string[] = [];
  for (const build of BUILDS)
    for (const [wn, w] of wears())
      for (const [xn, extras] of sets()) {
        const rig = buildRig(lookFor(body, outfitOf({ ...SERVED[body], ...w, extras }, body), build));
        const faces = facesOf([rig.root]);
        const at = `${body} ${build}, ${wn}, ${xn}`;
        for (const c of clashes(faces)) if (NAMED.test(c.a) || NAMED.test(c.b)) bad.push(`${at}: ${c.a} | ${c.b} on one plane, ${(c.gap * 1e3).toFixed(2)} mm`);
        const fronts = faces.filter((f) => f.n.z > 0.99);
        for (const c of clashes(fronts, LAYER.sep - 1e-5)) if (NAMED.test(c.a) || NAMED.test(c.b)) bad.push(`${at}: ${c.a} | ${c.b} fronts closer than a layer step`);
      }
  return [...new Set(bad)];
}

describe("z-fighting on the worn torso", () => {
  it("covers every top, outer and one-piece in the catalog and every chest accessory", () => {
    expect(of("top").length).toBeGreaterThan(5);
    expect(of("outer")).toContain("jacket");
    expect(of("one_piece").length).toBeGreaterThan(2);
    for (const x of CHEST_EXTRAS) expect(of("extra")).toContain(x);
    expect(LAYER.sep).toBeGreaterThanOrEqual(0.0015);
  });

  it("stacks the chest back to front: shirt, necklace, scarf tails, open lapels, collar points, backpack straps; the tails over a closed jacket", () => {
    const fronts = (look: Partial<Look>) => {
      const rig = buildRig(lookFor("male", outfitOf({ ...SERVED.male, ...look }, "male")));
      const chest = rig.joints.chest;
      const shell = chest.children.find((o) => o.name === "body.chest") as THREE.Mesh;
      const front = spanOf(shell).max.z;
      const most = (name: string) => Math.max(...chest.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && o.name === name).map(spanOf).filter((b) => b.max.z > front - LAYER.thin).map((b) => b.max.z));
      return { front, most };
    };
    const open = fronts({ top: worn("shirt", "green"), outer: worn("jacket", "blue"), extras: [worn("backpack", "navy"), worn("scarf", "brown"), worn("necklace", "brown")] });
    const order = ["body.top.inner", "body.necklace", "body.scarf", "body.collar.lapel", "body.collar.point", "body.backpack"].map(open.most);
    for (let i = 1; i < order.length; i++) expect(order[i] - order[i - 1], `layer ${i}`).toBeGreaterThanOrEqual(LAYER.sep - 1e-6);
    const closed = fronts({ top: null, outer: worn("jacket", "blue"), extras: [worn("scarf", "brown")] });
    expect(closed.most("body.scarf") - closed.most("body.chest.panel")).toBeCloseTo(LAYER.sep, 6);
  });

  it("draws a look dressed before the layering loaded again once it loads, exactly as one dressed after it", () => {
    const look = lookFor("male", outfitOf({ ...SERVED.male, top: worn("shirt", "green"), outer: worn("jacket", "blue"), extras: [worn("scarf", "brown"), worn("necklace", "brown"), worn("backpack", "navy"), worn("tie", "red")] }, "male"));
    const depths = (r: Rig) =>
      ["chest", "spine"].flatMap((j) =>
        r.joints[j as "chest"].children
          .filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh)
          .map((m) => `${j} ${m.name} ${spanOf(m).min.toArray().concat(spanOf(m).max.toArray()).map((v) => v.toFixed(5)).join(",")}`)
          .sort(),
      );
    const skin = (r: Rig) => {
      const out: number[] = [];
      r.root.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(...((o as THREE.SkinnedMesh).geometry.attributes.position.array as Float32Array));
      });
      return out;
    };
    const after = depths(buildRig(look));
    skins.clear();
    const afterSkin = skin(buildRig(look, { merged: true }));
    skins.clear();
    useChestLayers(null);
    let redrawn: Rig | null = null;
    let remerged: Rig | null = null;
    const stop = character.subscribe(() => {
      redrawn = buildRig(look);
      remerged = buildRig(look, { merged: true });
    });
    try {
      const early = buildRig(look);
      const earlySkin = skin(buildRig(look, { merged: true }));
      expect(depths(early)).not.toEqual(after);
      expect(earlySkin).not.toEqual(afterSkin);
      layChestNow();
      expect(redrawn).not.toBeNull();
      expect(depths(redrawn!)).toEqual(after);
      expect(skin(remerged!)).toEqual(afterSkin);
    } finally {
      stop();
      useChestLayers(layChest);
    }
  });

  for (const body of BODIES)
    it(`lays the ${body} body's chest accessories in clear layers over and under every top`, () => {
      expect(faults(body)).toEqual([]);
    }, 600_000);
});
