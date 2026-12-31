import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BODIES, BUILDS, OUTFITS, SERVED, lookFor, outfitOf, type BodyType, type Build } from "../src/character/outfit";
import { JOINTS, buildRig } from "../src/character/rig";
import { BOTTOMS, CUT, ONES, TOPS } from "../src/character/wear-rules";
import type { Look, Worn } from "../src/protocol";
import { corners, partsOf, type OBB } from "./obb";
import { LAYER } from "../src/anim/kits/chest-layers";

const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });

function rigOf(body: BodyType, look: Partial<Look>, build: Build = "medium") {
  return buildRig(lookFor(body, outfitOf({ ...SERVED[body], ...look }, body), build));
}

function named(root: THREE.Object3D, name: string, joint?: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name === name && (!joint || o.parent?.name === joint)) out.push(o as THREE.Mesh);
  });
  return out;
}

function shown(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

const inside = (o: OBB, p: THREE.Vector3) => o.axes.every((a, i) => Math.abs(p.clone().sub(o.center).dot(a)) <= o.half[i] + 1e-6);

const hex = (m: THREE.Mesh) => `#${(m.material as THREE.MeshStandardMaterial).color.getHexString()}`;

const size = (m: THREE.Mesh) => {
  m.geometry.computeBoundingBox();
  return m.geometry.boundingBox!.getSize(new THREE.Vector3());
};

describe("tops", () => {
  it("leaves today's two looks undressed, so they draw exactly as before", () => {
    for (const body of BODIES) expect(OUTFITS[body].dress).toBeUndefined();
    expect(outfitOf({ ...SERVED.male, outer: worn("jacket", "red") }, "male").dress).toBeUndefined();
    expect(outfitOf({ ...SERVED.female, top: worn("shirt", "white") }, "female").dress?.top?.piece).toBe("shirt");
    expect(outfitOf({ ...SERVED.female, top: worn("tshirt", "red") }, "female").dress).toBeUndefined();
    expect(outfitOf({ ...SERVED.male, top: worn("tshirt", "red") }, "male").dress?.top?.piece).toBe("tshirt");
  });

  it("cuts every sleeve to the top: bare arms for the tank top, short sleeves for the T-shirt, long ones for the rest", () => {
    for (const body of BODIES) {
      const skin = OUTFITS[body].skin.color;
      for (const [piece, cut] of Object.entries(TOPS)) {
        const r = rigOf(body, { top: worn(piece, "red"), outer: null });
        const fore = named(r.root, "body.forearm", "forearm.L")[0];
        const arm = named(r.root, "body.upperArm", "upperArm.L");
        expect(hex(fore), `${body} ${piece}`).toBe(cut.sleeve === "long" ? "#c23b3b" : skin);
        expect(arm.length, `${body} ${piece}`).toBe(cut.sleeve === "short" ? 3 : 1);
        expect(named(r.root, "body.chest.panel").length).toBe(0);
      }
    }
  });

  it("gives each top its own details", () => {
    const r = (piece: string, outer: Worn | null = null) => rigOf("male", { top: worn(piece, "green"), outer });
    expect(named(r("hoodie").root, "body.hood").length).toBe(7);
    expect(named(r("sweater").root, "body.top.inner").length).toBeGreaterThan(8);
    expect(named(r("hoodie").root, "body.top.string").length).toBe(4);
    expect(named(r("hoodie").root, "body.top.pocket").length).toBe(2);
    expect(named(r("shirt").root, "body.collar.point").length).toBe(2);
    expect(named(r("shirt").root, "body.top.button").length).toBeGreaterThan(4);
    expect(named(r("tank_top").root, "body.top.strap").length).toBe(2);
    const swim = r("swim_shirt");
    const green = hex(named(swim.root, "body.chest")[0]);
    expect(named(swim.root, "body.top.seam").length).toBe(4);
    for (const m of [...named(swim.root, "body.top.seam"), ...named(swim.root, "body.collar"), ...named(swim.root, "body.jacket.band")]) expect(hex(m)).not.toBe(green);
    expect(new Set(named(swim.root, "body.top.seam").map(hex)).size).toBe(1);
    expect(named(r("tshirt").root, "body.top.seam").length).toBe(0);
    const sweater = named(r("sweater").root, "body.collar")[0];
    const crew = named(r("tshirt").root, "body.collar")[0];
    expect(size(sweater).y).toBeGreaterThan(size(crew).y);
  });

  it("opens the jacket over a top with lapels, buttons and the top's own cuff, and shows the top's collar, buttons and hood above it", () => {
    const jacket = worn("jacket", "grey");
    for (const [piece, cut] of Object.entries(TOPS)) {
      const r = rigOf("male", { top: worn(piece, "white"), outer: jacket });
      expect(hex(named(r.root, "body.forearm", "forearm.L")[0])).toBe("#8a8f98");
      const cuff = hex(named(r.root, "body.cuff", "forearm.L")[0]);
      expect(cuff, piece).not.toBe("#ff8a5c");
      if (cut.sleeve === "long" && cut.cuff !== "rib") expect(cuff, piece).toBe("#f2f2ef");
      expect(named(r.root, "body.top.inner", "chest").length).toBeGreaterThan(0);
      expect(named(r.root, "body.collar.lapel").length).toBe(2);
      expect(named(r.root, "body.top.button", "spine").length).toBeGreaterThanOrEqual(2);
    }
    expect(named(rigOf("male", { top: worn("shirt", "white"), outer: jacket }).root, "body.collar.point").length).toBe(2);
    expect(named(rigOf("male", { top: worn("hoodie", "grey"), outer: jacket }).root, "body.hood").length).toBe(7);
  });

  it("fits every top to every build through the body's own blocks", () => {
    for (const body of BODIES)
      for (const build of BUILDS) {
        const plain = buildRig(lookFor(body, undefined, build));
        const tee = rigOf(body, { top: worn("tshirt", "red"), outer: null }, build);
        const arm = size(named(plain.root, "body.upperArm", "upperArm.R")[0]);
        const sleeve = size(named(tee.root, "body.upperArm", "upperArm.R")[0]);
        expect(sleeve.x, `${body} ${build}`).toBeCloseTo(arm.x, 6);
        expect(sleeve.y).toBeLessThan(arm.y);
      }
  });

  it("prints the top on the large build's belly and arm bulk, keeping a placket down the belly only where the top has one", () => {
    for (const body of BODIES)
      for (const [piece, cut] of Object.entries(TOPS)) {
        const r = rigOf(body, { top: { piece, colour: "red", pattern: "striped", tone: null }, outer: null }, "large");
        const belly = named(r.root, "body.belly");
        expect(belly.length, `${body} ${piece}`).toBeGreaterThan(0);
        for (const m of belly) expect((m.material as THREE.MeshStandardMaterial).userData.pattern, `${body} ${piece}`).toBe("striped");
        for (const m of named(r.root, "body.upperArm.bulk")) expect(hex(m), `${body} ${piece}`).toBe(cut.sleeve === "none" ? OUTFITS[body].skin.color : "#c23b3b");
        const strips = named(r.root, "body.top.inner", "body.belly.tuck");
        expect(strips.length > 0, `${body} ${piece}`).toBe(cut.placket);
      }
  });

  it("puts every piece straight on a joint, so the merged body takes it in its draw calls", () => {
    for (const piece of Object.keys(TOPS)) {
      const r = rigOf("male", { top: worn(piece, "purple"), outer: null });
      r.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && /^body\.(top|hood|collar|cuff)/.test(o.name)) expect(JOINTS as readonly string[]).toContain(o.parent?.name);
      });
      const merged = buildRig(lookFor("male", outfitOf({ ...SERVED.male, top: worn(piece, "purple"), outer: null }, "male")), { merged: true });
      const skins = merged.root.children.filter((o) => (o as THREE.SkinnedMesh).isSkinnedMesh);
      expect(skins.length).toBeLessThan(24);
    }
  });
});

describe("bottoms", () => {
  const legs = (bottom: string, body: BodyType = "female", build: Build = "medium") => rigOf(body, { top: worn("tshirt", "white"), outer: null, bottom: worn(bottom, "blue") }, build);

  it("covers the legs as each bottom is cut: full, tight, short or a skirt with bare legs below", () => {
    for (const body of BODIES) {
      const skin = OUTFITS[body].skin.color;
      for (const [piece, cut] of Object.entries(BOTTOMS)) {
        const r = legs(piece, body);
        const shins = named(r.root, "body.shin", "shin.L").map(hex);
        expect(shins.includes(skin), `${body} ${piece}`).toBe(cut.leg === "short" || cut.leg === "skirt" || cut.ankle);
        expect(shins.includes("#3a63b8"), `${body} ${piece}`).toBe(cut.leg === "full" || cut.leg === "tight");
        expect(hex(named(r.root, "body.hips")[0])).toBe("#3a63b8");
      }
    }
  });

  it("gives each bottom its own details", () => {
    const count = (piece: string, name: string) => named(legs(piece).root, name).length;
    expect(count("jeans", "body.bottom.seam")).toBe(4);
    expect(count("jeans", "body.bottom.pocket")).toBe(6);
    expect(count("trousers", "body.bottom.crease")).toBe(4);
    expect(count("trousers", "body.bottom.belt")).toBeGreaterThan(5);
    expect(count("joggers", "body.bottom.stripe")).toBe(4);
    expect(count("joggers", "body.bottom.cord")).toBe(4);
    expect(count("skirt", "body.skirt")).toBeGreaterThan(10);
    expect(count("skirt", "body.bottom.waist")).toBe(1);
    expect(count("leggings", "body.bottom.belt")).toBe(0);
    expect(count("leggings", "body.bottom.waist")).toBe(1);
    expect(count("swim_shorts", "body.bottom.cord")).toBe(4);
    expect(count("swim_shorts", "body.bottom.stripe")).toBe(2);
    expect(count("swim_shorts", "body.bottom.waist")).toBe(1);
    expect(count("swim_shorts", "body.bottom.belt")).toBe(0);
    expect(count("swim_shorts", "body.bottom.pocket")).toBe(0);
    expect(count("shorts", "body.bottom.stripe")).toBe(0);
  });

  it("hangs the skirt as one A-line panel whose front stays flush with the thighs and which follows the thighs forward", () => {
    for (const body of BODIES) {
      const plain = buildRig(lookFor(body));
      const thigh = named(plain.root, "body.thigh", "thigh.R")[0];
      const front = thigh.position.z + size(thigh).z / 2;
      const r = legs("skirt", body);
      const panels = named(r.root, "body.skirt");
      for (const m of panels) expect(m.position.z + size(m).z / 2).toBeLessThanOrEqual(front + 0.0011);
      const waist = Math.max(...panels.filter((m) => m.parent?.name === "body.skirt" && size(m).y > 0.05).map((m) => size(m).x));
      r.root.updateMatrixWorld(true);
      const hem = new THREE.Box3();
      for (const m of panels.filter((p) => p.parent?.name.startsWith("thigh"))) hem.expandByObject(m);
      expect(hem.max.x - hem.min.x).toBeGreaterThan(waist + 0.04);
      r.joints["thigh.L"].rotation.x = -1.4;
      r.joints["thigh.R"].rotation.x = -1.4;
      r.root.updateMatrixWorld(true);
      expect(panels.find((m) => m.parent?.name === "body.skirt")!.parent!.rotation.x).toBeCloseTo(-1.4, 6);
    }
  });

  it("ends the skirt below the knee on every body, all the way round", () => {
    for (const body of BODIES) {
      const r = legs("skirt", body);
      r.root.updateMatrixWorld(true);
      const knee = new THREE.Box3().setFromObject(named(r.root, "body.knee", "shin.L")[0]);
      const hem = new THREE.Box3();
      for (const m of named(r.root, "body.skirt").filter((p) => p.parent?.name.startsWith("thigh") || p.parent?.parent?.name.startsWith("thigh"))) hem.expandByObject(m);
      expect(hem.min.y, body).toBeLessThan(knee.min.y - 0.01);
      const all = named(r.root, "body.skirt").map((m) => new THREE.Box3().setFromObject(m));
      for (const x of [-0.004, 0.004])
        for (const z of [hem.min.z + 0.004, hem.max.z - 0.004]) {
          const p = new THREE.Vector3(x, hem.min.y + 0.004, z);
          expect(all.some((b) => b.containsPoint(p)), `${body} ${x} ${z}`).toBe(true);
        }
    }
  });

  it("lifts the skirt's knee drop off a leg or an arm that comes across it, and lets it fall back", () => {
    const r = legs("skirt", "male");
    const hemOf = () => {
      r.root.updateMatrixWorld(true);
      const b = new THREE.Box3();
      for (const m of named(r.root, "body.skirt").filter((p) => p.visible && p.parent?.visible && p.parent?.parent?.name === "thigh.L")) b.expandByObject(m);
      return b.min.y;
    };
    const down = hemOf();
    r.joints["thigh.R"].rotation.set(-0.3, 0, 0.45);
    const crossed = hemOf();
    expect(crossed).toBeGreaterThan(down + 0.05);
    r.joints["thigh.R"].rotation.set(0, 0, 0);
    expect(hemOf()).toBeCloseTo(down, 6);
  });

  it("makes the leggings clearly slimmer than trousers", () => {
    for (const body of BODIES) {
      for (const [part, bone] of [["body.thigh", "thigh.L"], ["body.knee", "shin.L"], ["body.shin", "shin.L"]]) {
        const w = (piece: string) => size(named(legs(piece, body).root, part, bone)[0]);
        expect(w("trousers").x - w("leggings").x, `${body} ${part}`).toBeGreaterThan(0.045);
        expect(w("trousers").z - w("leggings").z, `${body} ${part}`).toBeGreaterThan(0.045);
      }
    }
  });

  it("fits every bottom to every build", () => {
    for (const body of BODIES)
      for (const build of BUILDS)
        for (const piece of Object.keys(BOTTOMS)) {
          const r = legs(piece, body, build);
          expect(named(r.root, "body.thigh", "thigh.L").length, `${body} ${build} ${piece}`).toBeGreaterThan(0);
        }
  });
});

describe("one-pieces and sets", () => {
  const one = (piece: string, body: BodyType = "female") => rigOf(body, { one_piece: worn(piece, "blue"), top: null, outer: null, bottom: null });

  it("draws each one-piece as one garment from the shoulders down", () => {
    for (const body of BODIES) {
      const skin = OUTFITS[body].skin.color;
      for (const [piece, cut] of Object.entries(ONES)) {
        const r = one(piece, body);
        expect(hex(named(r.root, "body.chest")[0]), `${body} ${piece}`).toBe("#3a63b8");
        expect(hex(named(r.root, "body.hips")[0]), `${body} ${piece}`).toBe("#3a63b8");
        const shins = named(r.root, "body.shin", "shin.L").map(hex);
        expect(shins.includes(skin), `${body} ${piece}`).toBe(cut.bottom.leg === "skirt" || cut.bottom.leg === "brief");
        expect(named(r.root, "body.bottom.waist").length, `${body} ${piece}`).toBe(cut.waist === "none" ? 0 : 1);
      }
    }
  });

  it("gives each one-piece what tells it apart", () => {
    expect(named(one("dress").root, "body.skirt").length).toBeGreaterThan(10);
    expect(named(one("dress").root, "body.collar.point").length).toBe(0);
    expect(named(one("jumpsuit").root, "body.collar.point").length).toBe(2);
    expect(named(one("jumpsuit").root, "body.top.button").length).toBeGreaterThan(3);
    expect(named(one("jumpsuit").root, "body.bottom.belt").length).toBe(1);
    const robe = one("bathrobe");
    expect(named(robe.root, "body.collar.lapel").length).toBe(2);
    expect(named(robe.root, "body.bottom.belt").length).toBe(3);
    expect(named(robe.root, "body.skirt").length).toBeGreaterThan(5);
    const cuffs = named(robe.root, "body.cuff", "forearm.L");
    expect(cuffs.length).toBe(1);
    expect(hex(cuffs[0])).not.toBe(hex(named(robe.root, "body.forearm", "forearm.L")[0]));
  });

  it("cuts the swimsuit high at the leg with bare arms and thighs, shoulder straps and a trimmed leg opening, on all six bodies", () => {
    for (const body of BODIES)
      for (const build of BUILDS) {
        const what = `${body} ${build}`;
        const skin = OUTFITS[body].skin.color;
        const r = rigOf(body, { one_piece: { piece: "swimsuit", colour: "red", pattern: "dotted", tone: null }, top: null, outer: null, bottom: null }, build);
        const suit = named(r.root, "body.chest")[0];
        expect(hex(suit), what).toBe("#c23b3b");
        expect((suit.material as THREE.MeshStandardMaterial).userData.pattern, what).toBe("dotted");
        for (const name of ["body.waist", "body.hips", "body.jacket.hem"]) expect(hex(named(r.root, name)[0]), `${what} ${name}`).toBe("#c23b3b");
        for (const [name, joint] of [["body.thigh", "thigh.L"], ["body.thigh", "thigh.R"], ["body.knee", "shin.L"], ["body.shin", "shin.L"], ["body.upperArm", "upperArm.L"], ["body.shoulder", "upperArm.R"], ["body.forearm", "forearm.L"]])
          for (const m of named(r.root, name, joint)) expect(hex(m), `${what} ${name}@${joint}`).toBe(skin);
        for (const m of named(r.root, "body.upperArm.bulk")) expect(hex(m), `${what} bulk`).toBe(skin);
        expect(named(r.root, "body.top.strap").length, what).toBe(2);
        const leg = named(r.root, "body.bottom.leg", "hips");
        expect(leg.length, what).toBe(1);
        const hips = named(r.root, "body.hips")[0];
        expect(leg[0].position.y - size(leg[0]).y / 2, what).toBeCloseTo(hips.position.y - size(hips).y / 2, 6);
        expect(hex(leg[0])).not.toBe("#c23b3b");
      }
  });

  it("hangs the bathrobe and the dress as one wrapped piece to below the knee, solid front and back", () => {
    for (const body of BODIES)
      for (const piece of ["bathrobe", "dress"]) {
        const r = one(piece, body);
        r.root.updateMatrixWorld(true);
        const knee = new THREE.Box3().setFromObject(named(r.root, "body.knee", "shin.L")[0]);
        const parts = named(r.root, "body.skirt").filter(shown).flatMap(partsOf);
        const hem = new THREE.Box3();
        for (const o of parts) for (const c of corners(o)) hem.expandByPoint(c);
        expect(hem.min.y, `${body} ${piece}`).toBeLessThan(knee.min.y - 0.01);
        for (const y of [hem.min.y + 0.004, (hem.min.y + knee.max.y) / 2, knee.max.y + 0.05])
          for (const x of [-0.004, 0.004])
            for (const [from, dir] of [[hem.min.z, 1], [hem.max.z, -1]] as const) {
              const depths = Array.from({ length: 16 }, (_, k) => from + dir * k * 0.001);
              const hit = depths.some((z) => parts.some((o) => inside(o, new THREE.Vector3(x, y, z))));
              expect(hit, `${body} ${piece} ${x} ${y.toFixed(3)} ${dir > 0 ? "back" : "front"}`).toBe(true);
            }
      }
    const robe = one("bathrobe", "male");
    const edges = named(robe.root, "body.skirt").filter((m) => size(m).x < 0.03 && size(m).z < 0.005);
    expect(edges.length).toBeGreaterThanOrEqual(2);
    expect(named(robe.root, "body.top.inner", "spine").length).toBeGreaterThan(0);
  });

  it("trims the pyjamas with piping in a second tone", () => {
    const r = rigOf("male", { top: worn("pyjama_top", "navy"), outer: null, bottom: worn("pyjama_bottoms", "navy") });
    const navy = hex(named(r.root, "body.chest")[0]);
    const trims = [...named(r.root, "body.cuff", "forearm.L"), ...named(r.root, "body.jacket.band"), ...named(r.root, "body.collar.point")].map(hex);
    expect(trims.length).toBeGreaterThan(3);
    for (const t of trims) expect(t).not.toBe(navy);
    expect(named(r.root, "body.shin", "shin.L").map(hex)).toContain(trims[0]);
    expect(named(r.root, "body.bottom.waist").length).toBe(1);
    expect(named(r.root, "body.bottom.cord").length).toBe(4);
  });

  it("ties the suit's tie on the chest, over the shirt and inside the jacket", () => {
    for (const body of BODIES) {
      const r = rigOf(body, { top: worn("shirt", "white"), outer: worn("jacket", "navy"), bottom: worn("trousers", "navy"), extras: [worn("tie", "red")] });
      const ties = named(r.root, "body.tie");
      expect(ties.length).toBe(4);
      const chest = named(r.root, "body.chest")[0];
      const front = chest.position.z + size(chest).z / 2;
      const lapel = Math.min(...named(r.root, "body.collar.lapel").map((m) => m.position.z + size(m).z / 2));
      const buttons = named(r.root, "body.top.button", "chest");
      for (const m of ties.filter((m) => m.parent?.name === "chest")) {
        const tie = m.position.z + size(m).z / 2;
        const covered = buttons.filter((b) => Math.abs(b.position.y - m.position.y) < size(m).y / 2).map((b) => b.position.z + size(b).z / 2);
        expect(tie).toBeGreaterThanOrEqual(Math.max(front, ...covered) + LAYER.sep - 1e-6);
        expect(tie).toBeLessThanOrEqual(lapel - LAYER.sep + 1e-6);
      }
      expect(new Set(ties.map(hex)).size).toBe(2);
    }
  });
});

describe("shoes and socks", () => {
  const feet = (shoes: string, extra: Partial<Look> = {}, body: BodyType = "female") =>
    rigOf(body, { top: worn("tshirt", "white"), outer: null, bottom: worn("shorts", "navy"), shoes: { piece: shoes, colour: shoes === "barefoot" ? null : "red", pattern: "plain", tone: null }, ...extra });
  const box = (r: ReturnType<typeof feet>, joint: string) => {
    r.root.updateMatrixWorld(true);
    const b = new THREE.Box3();
    for (const m of r.joints[joint as "foot.L"].children) if ((m as THREE.Mesh).isMesh) b.expandByObject(m);
    return b;
  };

  it("keeps every shoe on the same ground and inside today's trainer, except the boot that rises up the leg", () => {
    for (const body of BODIES) {
      const today = box(feet("trainers", {}, body), "foot.L");
      for (const piece of ["dress_shoes", "boots", "heels", "sandals", "slippers", "barefoot"]) {
        const b = box(feet(piece, {}, body), "foot.L");
        expect(Math.abs(b.min.y - today.min.y), `${body} ${piece}`).toBeLessThan(0.0015);
        expect(b.max.x - b.min.x, `${body} ${piece}`).toBeLessThanOrEqual(today.max.x - today.min.x + 1e-4);
        expect(b.max.z - b.min.z, `${body} ${piece}`).toBeLessThanOrEqual(today.max.z - today.min.z + 1e-4);
      }
    }
  });

  it("gives each shoe what tells it apart", () => {
    const skin = OUTFITS.female.skin.color;
    const skinFeet = (piece: string) => named(feet(piece).root, "body.foot", "foot.L").filter((m) => hex(m) === skin).length;
    expect(skinFeet("barefoot")).toBe(1);
    expect(skinFeet("sandals")).toBe(1);
    expect(skinFeet("heels")).toBe(1);
    expect(skinFeet("slippers")).toBe(1);
    expect(skinFeet("dress_shoes")).toBe(0);
    expect(named(feet("trainers").root, "body.shoe", "foot.L").length).toBe(1);
    expect(named(feet("boots").root, "body.shin", "shin.L").map(hex)).toContain("#c23b3b");
    expect(named(feet("boots", { bottom: worn("jeans", "blue") }).root, "body.shin", "shin.L").map(hex)).not.toContain("#c23b3b");
  });

  it("shows socks only where the leg or foot is bare, at their own height", () => {
    const sock = (piece: string, shoes = "trainers", bottom = "shorts") => feet(shoes, { socks: worn(piece, "green"), bottom: worn(bottom, "navy") });
    const top = (r: ReturnType<typeof feet>) => {
      r.root.updateMatrixWorld(true);
      const b = new THREE.Box3();
      r.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && hex(o as THREE.Mesh) === "#2f7d4f") b.expandByObject(o);
      });
      return b.max.y;
    };
    const short = top(sock("short_socks"));
    const long = top(sock("long_socks"));
    const over = top(sock("over_knee_socks"));
    expect(short).toBeGreaterThan(0.1);
    expect(long).toBeGreaterThan(short + 0.1);
    expect(over).toBeGreaterThan(0.55);
    expect(top(sock("long_socks", "trainers", "jeans"))).toBe(-Infinity);
    expect(named(sock("short_socks", "barefoot").root, "body.foot", "foot.L").map(hex)).toContain("#2f7d4f");
  });
});

describe("accessories", () => {
  const hair = (style: string) => ({ style, colour: "brown", tone: null });
  const dressed = (extra: Partial<Look>, body: BodyType = "female") => rigOf(body, { top: worn("tshirt", "white"), outer: null, ...extra });
  const slabsOf = (r: ReturnType<typeof dressed>) => (named(r.root, "body.hair", "head")[0]?.userData.boxes ?? []) as number[][];

  it("presses the hair under every hat so none of it shows through the crown", () => {
    for (const body of BODIES)
      for (const style of ["short", "bob", "long", "ponytail"])
        for (const piece of ["hat", "beanie", "cap"]) {
          const r = dressed({ hair: hair(style), head: worn(piece, "red") }, body);
          const crowns = named(r.root, "body.hat", "head").filter((m) => m.rotation.x === 0 && size(m).y > 0.014);
          const x = Math.max(...crowns.map((m) => Math.abs(m.position.x) + size(m).x / 2));
          const base = Math.min(...crowns.map((m) => m.position.y - size(m).y / 2));
          const crownTop = Math.max(...crowns.map((m) => m.position.y + size(m).y / 2));
          for (const b of slabsOf(r)) {
            expect(b[4], `${body} ${style} ${piece}`).toBeLessThan(crownTop);
            if (Math.max(Math.abs(b[0]), Math.abs(b[3])) > x) expect(b[4], `${body} ${style} ${piece}`).toBeLessThanOrEqual(base + 1e-6);
          }
          const raised = slabsOf(dressed({ hair: hair(style) }, body)).map((b) => b[4]);
          expect(Math.max(...slabsOf(r).map((b) => b[4])), `${body} ${style} ${piece}`).toBeLessThanOrEqual(Math.max(...raised));
        }
  });

  it("lets a bun rise through the hat and presses an afro under it inside its own height and width", () => {
    for (const piece of ["hat", "beanie", "cap"]) {
      const bun = dressed({ hair: hair("bun"), head: worn(piece, "red") });
      const plain = slabsOf(dressed({ hair: hair("bun") }));
      expect(Math.max(...slabsOf(bun).map((b) => b[4]))).toBeCloseTo(Math.max(...plain.map((b) => b[4])), 6);
      const top = Math.max(...plain.map((b) => b[4]));
      const knot = plain.filter((b) => b[4] === top)[0];
      for (const m of named(bun.root, "body.hat", "head")) {
        const b = new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute("position") as THREE.BufferAttribute).translate(m.position);
        if (m.rotation.x !== 0) continue;
        const apart = b.max.x <= knot[0] + 1e-6 || b.min.x >= knot[3] - 1e-6 || b.max.z <= knot[2] + 1e-6 || b.min.z >= knot[5] - 1e-6 || b.min.y >= knot[4] || b.max.y <= knot[1] + 1e-6;
        expect(apart, piece).toBe(true);
      }
      const afro = dressed({ hair: hair("afro"), head: worn(piece, "red") });
      const bare = dressed({ hair: hair("afro") });
      const tallest = (r: ReturnType<typeof dressed>) => Math.max(...[...named(r.root, "body.hat", "head"), ...named(r.root, "body.hair", "head")].map((m) => new THREE.Box3().setFromObject(m).max.y));
      expect(tallest(afro), piece).toBeLessThanOrEqual(tallest(bare) + 1e-6);
      const reach = (r: ReturnType<typeof dressed>, name: string) => new THREE.Box3().setFromObject(named(r.root, name, "head")[0]);
      const rings = named(afro.root, "body.hat", "head").filter((m) => m.rotation.x === 0 && size(m).y > 0.014);
      const x = Math.max(...rings.map((m) => Math.abs(m.position.x) + size(m).x / 2));
      const ringBase = Math.min(...rings.map((m) => m.position.y - size(m).y / 2));
      const ringTop = Math.max(...rings.map((m) => m.position.y + size(m).y / 2));
      for (const b of slabsOf(afro)) {
        expect(b[4], piece).toBeLessThan(ringTop);
        if (Math.max(Math.abs(b[0]), Math.abs(b[3])) > x) expect(b[4], piece).toBeLessThanOrEqual(ringBase + 1e-6);
      }
      expect(Math.max(...slabsOf(afro).map((b) => b[4]))).toBeLessThan(Math.max(...slabsOf(bare).map((b) => b[4])));
      for (const m of named(afro.root, "body.hat", "head")) {
        const b = new THREE.Box3().setFromObject(m);
        const all = reach(bare, "body.hair");
        expect(b.min.x, piece).toBeGreaterThanOrEqual(all.min.x - 1e-6);
        expect(b.max.x, piece).toBeLessThanOrEqual(all.max.x + 1e-6);
      }
    }
  });

  it("rests the headphone band on the hair or head piece and keeps its sides flush to the head, for every hair and head piece", () => {
    const local = (m: THREE.Mesh) => {
      m.geometry.computeBoundingBox();
      m.updateMatrix();
      return m.geometry.boundingBox!.clone().applyMatrix4(m.matrix);
    };
    const gap = (a: THREE.Box3, b: THREE.Box3) => Math.hypot(...(["x", "y", "z"] as const).map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));
    const B = CUT.headphones.band;
    for (const body of BODIES)
      for (const style of ["short", "bob", "long", "bun", "afro"])
        for (const head of [null, "hat", "cap", "beanie"]) {
          const r = dressed({ hair: hair(style), ...(head ? { head: worn(head, "grey") } : {}), extras: [worn("headphones", "black")] }, body);
          const what = `${body} ${style} ${head ?? "bare"}`;
          const solid = [...named(r.root, "body.head", "head"), ...named(r.root, "body.hat", "head")].map(local);
          for (const b of slabsOf(r)) solid.push(new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])));
          const band = named(r.root, "body.headphones.band", "head").map(local);
          const crown = band.reduce((a, b) => (b.max.y > a.max.y ? b : a));
          const under = Math.max(...solid.filter((s) => s.max.z > crown.min.z && s.min.z < crown.max.z).map((s) => s.max.y));
          expect(crown.max.y, what).toBeCloseTo(under + B.h, 3);
          expect(crown.max.y, what).toBeLessThanOrEqual(Math.max(...solid.map((s) => s.max.y)) + B.h + 1e-6);
          for (const piece of band) expect(Math.min(...solid.map((s) => gap(piece, s))), what).toBeLessThanOrEqual(1e-3);
        }
  });

  it("draws every accessory on both bodies, the watch on the left wrist", () => {
    for (const body of BODIES) {
      const count = (extra: Partial<Look>, name: string, joint?: string) => named(dressed(extra, body).root, name, joint).length;
      expect(count({ eyewear: worn("glasses", "black") }, "body.glasses")).toBeGreaterThan(8);
      expect(count({ eyewear: worn("sunglasses", "black") }, "body.glasses")).toBeGreaterThan(8);
      expect(count({ extras: [worn("scarf", "red")] }, "body.scarf")).toBe(5);
      expect(count({ extras: [{ piece: "necklace", colour: null, pattern: "plain", tone: null }] }, "body.necklace")).toBe(3);
      expect(count({ extras: [{ piece: "earrings", colour: null, pattern: "plain", tone: null }] }, "body.earring")).toBe(4);
      expect(count({ extras: [{ piece: "watch", colour: null, pattern: "plain", tone: null }] }, "body.watch", "forearm.L")).toBe(3);
      expect(count({ extras: [{ piece: "watch", colour: null, pattern: "plain", tone: null }] }, "body.watch", "forearm.R")).toBe(0);
      expect(count({ extras: [worn("backpack", "green")] }, "body.backpack")).toBe(6);
      expect(count({ extras: [worn("headphones", "black")] }, "body.headphones")).toBe(4);
      expect(count({ extras: [worn("headphones", "black")] }, "body.headphones.band")).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("the watch", () => {
  it("sits at the wrist on top of the sleeve, face out, on all six bodies in every top, dress and jacket", () => {
    const watch = worn("watch", "black");
    const looks: [string, Partial<Look>][] = [
      ...Object.keys(TOPS).flatMap((top): [string, Partial<Look>][] => [
        [top, { top: worn(top, "grey"), outer: null }],
        [`${top} and jacket`, { top: worn(top, "grey"), outer: worn("jacket", "navy") }],
      ]),
      ...Object.keys(ONES).map((one): [string, Partial<Look>] => [one, { one_piece: worn(one, "grey"), top: null, bottom: null, outer: null }]),
    ];
    const bad: string[] = [];
    for (const body of BODIES)
      for (const build of BUILDS)
        for (const [name, look] of looks) {
          const what = `${body} ${build} ${name}`;
          const r = rigOf(body, { ...look, extras: [watch] }, build);
          r.root.updateMatrixWorld(true);
          const fa = r.joints["forearm.L"];
          const box = (m: THREE.Object3D) => new THREE.Box3().setFromObject(m);
          const [band, face] = named(r.root, "body.watch", "forearm.L").map(box);
          const fore = box(named(r.root, "body.forearm", "forearm.L")[0]);
          const elbow = named(r.root, "body.elbow", "forearm.L").map(box)[0];
          const hand = box(named(r.root, "body.hand", "hand.L")[0]);
          if (!band || !face) {
            bad.push(`${what}: no watch`);
            continue;
          }
          if (band.min.y <= hand.max.y || band.max.y >= (fore.min.y + fore.max.y) / 2) bad.push(`${what}: band ${band.min.y.toFixed(3)}..${band.max.y.toFixed(3)} not on the wrist half of ${fore.min.y.toFixed(3)}..${fore.max.y.toFixed(3)}`);
          if (elbow && band.max.y >= elbow.min.y) bad.push(`${what}: band reaches the elbow`);
          for (const m of fa.children) {
            if (!(m as THREE.Mesh).isMesh || m.name === "body.watch") continue;
            const b = box(m);
            if (b.max.y <= band.min.y || b.min.y >= band.max.y) continue;
            if (b.min.x < band.min.x || b.max.x > band.max.x || b.min.z < band.min.z || b.max.z > band.max.z) bad.push(`${what}: ${m.name} covers the band`);
          }
          if (face.max.x <= band.max.x) bad.push(`${what}: the face is not on the outside`);
        }
    expect(bad).toEqual([]);
  });
});

describe("patterns", () => {
  const kindOf = (m: THREE.Mesh) => (m.material as THREE.MeshStandardMaterial).userData.pattern as string | undefined;

  it("prints each pattern on the garment that carries it and nowhere else", () => {
    for (const body of BODIES)
      for (const pattern of ["striped", "checked", "dotted", "camo"]) {
        const r = rigOf(body, { top: { piece: "shirt", colour: "navy", pattern, tone: null }, outer: null, bottom: worn("jeans", "blue") });
        expect(kindOf(named(r.root, "body.chest")[0]), `${body} ${pattern}`).toBe(pattern);
        expect(kindOf(named(r.root, "body.thigh", "thigh.L")[0])).toBeUndefined();
        const one = rigOf(body, { one_piece: { piece: "dress", colour: "red", pattern, tone: null }, top: null, outer: null, bottom: null });
        expect(kindOf(named(one.root, "body.hips")[0])).toBe(pattern);
        const jacket = rigOf(body, { top: worn("shirt", "white"), outer: { piece: "jacket", colour: "brown", pattern, tone: null } });
        expect(kindOf(named(jacket.root, "body.chest")[0])).toBe(pattern);
        expect(kindOf(named(jacket.root, "body.upperArm", "upperArm.L")[0])).toBe(pattern);
      }
  });

  it("leaves today's looks and plain garments unprinted", () => {
    for (const body of BODIES) {
      const r = buildRig(lookFor(body));
      r.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) expect(kindOf(o as THREE.Mesh)).toBeUndefined();
      });
    }
  });
});
