import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { rootMatrix } from "../../src/anim/frame";
import { camSide } from "../../src/anim/kits/library/common";
import { palmWorld } from "../../src/fx/held";
import { colorOf, glow, holding, near, part, parts, snap, visible, type Snap } from "./beat";

const at = (id: string, t: number, cycle = 0) => snap(id, move(id).enter + move(id).loop * cycle + t);

function fx(s: Snap, name: string): THREE.Object3D[] {
  return parts(s, name).filter((o) => o.name === name);
}

function lit(s: Snap, name: string): THREE.Object3D[] {
  return fx(s, name).filter((o) => visible(o));
}

function world(o: THREE.Object3D): THREE.Vector3 {
  return o.getWorldPosition(new THREE.Vector3());
}

function nearest(s: Snap, name: string, p: THREE.Vector3): number {
  return Math.min(...lit(s, name).map((o) => world(o).distanceTo(p)));
}

function head(s: Snap): THREE.Vector3 {
  const m = (s.af.skeleton as unknown as Record<string, THREE.Matrix4>).head;
  return new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(rootMatrix(s.af.x, s.af.y, s.af.heading, s.af.rootY));
}

function cam(s: Snap): "L" | "R" {
  return camSide(s.af.heading);
}

function counter(s: Snap): number {
  const g = fx(s, "fx.counter")[0];
  const t = g?.children.find((c) => c.name.startsWith("fx.text."));
  return t ? Number(t.name.slice(8)) : NaN;
}

describe("library beats (Ek B, orb cabinet, orb bench, hologram, scan cabin, light table, DNA helix)", () => {
  it("ListIndexTool walks along the cabinet and lights the shelf cell it looks at", () => {
    const cell = (s: Snap) => {
      const cells = lit(s, "fx.cell");
      expect(cells.length).toBeGreaterThan(0);
      expect(Math.max(...cells.map((c) => glow(c)))).toBeGreaterThan(0.2);
      return world(cells.reduce((p, q) => (glow(q) > glow(p) ? q : p)));
    };
    const a = at("ListIndexTool", 0.2);
    const ca = cell(a);
    cell(at("ListIndexTool", 1.0));
    const b = at("ListIndexTool", 1.9);
    const cb = cell(b);
    expect(Math.hypot(b.af.x - a.af.x, b.af.y - a.af.y)).toBeGreaterThan(0.6);
    expect(cb.distanceTo(ca)).toBeGreaterThan(0.4);
  });

  it("IndexMappingTool lifts four compartments out of the shelf into the air and lights each label", () => {
    const rest = at("IndexMappingTool", 0.2);
    expect(lit(rest, "fx.ghost").length).toBe(0);
    const s = at("IndexMappingTool", 2.4);
    const ghosts = lit(s, "fx.ghost");
    expect(ghosts.length).toBe(4);
    const xs = ghosts.map((g) => g.position.x).sort((p, q) => p - q);
    expect(xs[3] - xs[0]).toBeGreaterThan(1.0);
    for (const g of ghosts) expect(g.position.z).toBeGreaterThan(0.3);
    expect(lit(s, "fx.ghost.tag").length).toBe(4);
    expect(lit(at("IndexMappingTool", 1.35), "fx.ghost.tag").length).toBeLessThan(4);
  });

  it("SearchIndexTool reaches out and the right orb floats from its shelf into the camera-side palm", () => {
    const s = at("SearchIndexTool", 1.6);
    const palm = palmWorld(s.af, cam(s));
    expect(nearest(s, "fx.orb", palm)).toBeLessThan(0.16);
    const shelf = at("SearchIndexTool", 0.3);
    expect(lit(shelf, "fx.orb").length).toBe(0);
  });

  it("MsearchTool raises both arms and several orbs rise from different shelves above the cabinet", () => {
    const s = at("MsearchTool", 2.0);
    const orbs = lit(s, "fx.orb").filter((o) => world(o).y > 1.9);
    expect(orbs.length).toBeGreaterThanOrEqual(4);
    for (const side of ["L", "R"] as const) expect(palmWorld(s.af, side).y).toBeGreaterThan(1.3);
  });

  it("CountTool touches orbs one by one and the counter on top counts up", () => {
    const a = counter(at("CountTool", 0.3));
    const tap = at("CountTool", 0.7);
    expect(lit(tap, "fx.touch").length).toBe(1);
    expect(nearest(tap, "fx.orb", palmWorld(tap.af, cam(tap)))).toBeLessThan(0.26);
    const b = counter(at("CountTool", 1.6));
    const c = counter(at("CountTool", 2.9));
    expect(b).toBe(a + 2);
    expect(c).toBe(a + 3);
  });

  it("life_save brings the hands together and gathers light into a new orb between them", () => {
    const a = at("life_save", 0.8);
    expect(lit(a, "fx.mote").length).toBeGreaterThanOrEqual(5);
    const ob = lit(at("life_save", 1.3), "fx.orb")[0].scale.x;
    const c = at("life_save", 1.75);
    const oc = lit(c, "fx.orb")[0];
    expect(oc.scale.x).toBeGreaterThan(ob + 0.2);
    const mid = palmWorld(c.af, "L").add(palmWorld(c.af, "R")).multiplyScalar(0.5);
    expect(world(oc).distanceTo(mid)).toBeLessThan(0.12);
  });

  it("life_update lifts the orb, kneads it in the hands and its colour changes", () => {
    const ca = colorOf(lit(at("life_update", 1.0), "fx.orb")[0]);
    const cb = colorOf(lit(at("life_update", 2.35), "fx.orb")[0]);
    expect(ca && cb).toBeTruthy();
    expect(Math.abs(ca!.r - cb!.r) + Math.abs(ca!.g - cb!.g) + Math.abs(ca!.b - cb!.b)).toBeGreaterThan(0.3);
    const k = at("life_update", 1.6);
    const ok = lit(k, "fx.orb")[0];
    expect(Math.abs(ok.scale.x - ok.scale.y)).toBeGreaterThan(0.01);
  });

  it("life_forget drops the orb into the basin, where it melts into light liquid and goes out", () => {
    const a = at("life_forget", 1.3);
    expect(lit(a, "fx.orb").length).toBe(1);
    const b = at("life_forget", 2.1);
    expect(lit(b, "fx.splash").length).toBe(1);
    const melt = lit(b, "fx.orb")[0];
    expect(melt.scale.x).toBeGreaterThan(melt.scale.y * 1.5);
    const c = at("life_forget", 2.58);
    expect(lit(c, "fx.orb").filter((o) => world(o).distanceTo(world(melt)) < 0.1).length).toBe(0);
  });

  it("find_people sweeps a hand, the faces spin fast and stop on the right person", () => {
    const ring = (s: Snap) => fx(s, "fx.faces.spin")[0].rotation.y;
    const a = ring(at("find_people", 0.9));
    const b = ring(at("find_people", 1.1));
    expect(Math.abs(b - a)).toBeGreaterThan(2);
    const c = ring(at("find_people", 2.4));
    const d = at("find_people", 2.7);
    expect(Math.abs(ring(d) - c)).toBeLessThan(1e-6);
    expect(lit(d, "fx.face.pick").length).toBeGreaterThan(0);
  });

  it("read_person opens the person at full size, memory frames orbit and the agent walks among them", () => {
    const a = at("read_person", 0.1);
    const m0 = world(lit(a, "fx.memory")[0]);
    const ax = a.af.x;
    const ay = a.af.y;
    const b = at("read_person", 1.2);
    const person = lit(b, "fx.person")[0];
    expect(person.scale.x).toBeGreaterThan(1.4);
    expect(lit(b, "fx.memory").length).toBeGreaterThanOrEqual(4);
    expect(Math.hypot(b.af.x - ax, b.af.y - ay)).toBeGreaterThan(0.35);
    expect(m0.distanceTo(world(lit(b, "fx.memory")[0]))).toBeGreaterThan(0.1);
  });

  it("speaker_set lays the palm on the pedestal pad and the silhouette fills with pink", () => {
    const s = at("speaker_set", 1.5);
    const pad = part(s, "holo.palm")!;
    expect(palmWorld(s.af, cam(s)).distanceTo(world(pad))).toBeLessThan(0.14);
    const low = lit(at("speaker_set", 0.8), "fx.fill").length;
    const full = lit(at("speaker_set", 2.2), "fx.fill");
    expect(full.length).toBeGreaterThan(low);
    expect(near(colorOf(full[0]), 0xf472b6)).toBe(true);
  });

  it("person_update places a glowing info piece onto the hologram and it sinks in", () => {
    const a = at("person_update", 0.6);
    const chip = lit(a, "fx.chip")[0];
    expect(chip).toBeTruthy();
    expect(world(chip).distanceTo(palmWorld(a.af, cam(a)))).toBeLessThan(0.12);
    const b = at("person_update", 1.8);
    expect(lit(b, "fx.ripple").length).toBe(1);
    const fill = lit(b, "fx.fill");
    expect(fill.length).toBeGreaterThan(0);
    expect(near(colorOf(fill[0]), 0xfbbf24)).toBe(true);
    expect(lit(at("person_update", 2.4), "fx.chip").length).toBe(0);
  });

  it("see_own_face brings the face to the glass, a line passes the face and the face appears on the side screen", () => {
    const a = at("see_own_face", 1.2);
    const line = lit(a, "fx.scan.line")[0];
    expect(line).toBeTruthy();
    expect(world(line).distanceTo(head(a))).toBeLessThan(0.45);
    const b = at("see_own_face", 2.2);
    expect(lit(b, "fx.screen.face").length).toBeGreaterThan(0);
    expect(lit(at("see_own_face", 0.3), "fx.screen.face").length).toBe(0);
  });

  it("see_own_body opens the arms a little while the light ring scans from head to toe", () => {
    const y = (t: number) => world(fx(at("see_own_body", t), "fx.scan.ring")[0]).y;
    expect(y(0.35)).toBeGreaterThan(1.7);
    expect(y(1.4)).toBeLessThan(y(0.35));
    expect(y(2.35)).toBeLessThan(0.4);
    const s = at("see_own_body", 1.4);
    expect(palmWorld(s.af, "L").distanceTo(palmWorld(s.af, "R"))).toBeGreaterThan(0.48);
  });

  it("search_photos sweeps the magnifier over the photos and stops on the right one", () => {
    const a = at("search_photos", 0.5);
    expect(holding(a, "magnifier", "L", 0.12)).toBe(true);
    expect(lit(a, "fx.photo.pick").length).toBe(0);
    const b = at("search_photos", 2.4);
    const pick = lit(b, "fx.photo.pick")[0];
    expect(pick).toBeTruthy();
    const lens = b.held.shown().find((h) => h.kind === "magnifier")!;
    expect(Math.hypot(lens.position.x - world(pick).x, lens.position.z - world(pick).z)).toBeLessThan(0.3);
    const c = at("search_photos", 2.6);
    expect(c.held.shown().find((h) => h.kind === "magnifier")!.position.distanceTo(lens.position)).toBeLessThan(0.03);
  });

  it("list_photos lays the long film strip out on the table and its frames light up in sequence", () => {
    const cyan = (s: Snap) => lit(s, "fx.film.frame").filter((o) => near(colorOf(o), 0x22d3ee, 0.15)).length;
    const rolled = at("list_photos", 1.15);
    expect(lit(rolled, "fx.film.roll").length).toBe(2);
    const a = cyan(at("list_photos", 2.1));
    const b = cyan(at("list_photos", 2.75));
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(b).toBe(8);
    expect(cyan(at("list_photos", 0.2))).toBe(0);
  });

  it("view_photos lifts the photo with both hands and holds it up to the table light", () => {
    const s = at("view_photos", 1.5);
    const p = s.held.shown().find((h) => h.kind === "photo" && h.opacity > 0.5)!;
    expect(p).toBeTruthy();
    expect(p.position.y).toBeGreaterThan(1.1);
    for (const side of ["L", "R"] as const) expect(palmWorld(s.af, side).distanceTo(p.position)).toBeLessThan(0.16);
    expect(lit(s, "fx.photo.light").length).toBe(1);
  });

  it("dna_overview turns the helix one round with two hands and the helix lights from the bottom up", () => {
    const rot = (s: Snap) => fx(s, "fx.helix")[0].rotation.y;
    const a = rot(at("dna_overview", 0.7));
    const b = rot(at("dna_overview", 2.9));
    expect(Math.abs(b - a)).toBeGreaterThan(Math.PI * 1.6);
    const mid = at("dna_overview", 1.4);
    const ys = lit(mid, "fx.rung").map((o) => (o as THREE.Mesh).geometry.boundingBox ?? ((o as THREE.Mesh).geometry.computeBoundingBox(), (o as THREE.Mesh).geometry.boundingBox!)).map((bb) => (bb.min.y + bb.max.y) / 2);
    expect(ys.length).toBeGreaterThan(0);
    expect(Math.min(...ys)).toBeLessThan(0.5);
    expect(lit(at("dna_overview", 2.8), "fx.rung").length).toBeGreaterThan(ys.length);
    const g = at("dna_overview", 1.2);
    const glass = part(g, "helix.glass")!;
    const c = world(glass);
    for (const side of ["L", "R"] as const) expect(Math.hypot(palmWorld(g.af, side).x - c.x, palmWorld(g.af, side).z - c.z)).toBeLessThan(0.42);
  });

  it("dna_traits touches a rung and an eye or ruler icon appears beside it", () => {
    expect(lit(at("dna_traits", 0.2), "fx.trait").length).toBe(0);
    const s = at("dna_traits", 1.6);
    expect(lit(s, "fx.trait").length).toBeGreaterThan(0);
    const rung = lit(s, "fx.rung");
    expect(rung.length).toBeGreaterThan(0);
    expect(near(colorOf(rung[0]), 0xfbbf24)).toBe(true);
  });

  it("dna_health_risks blinks some rungs yellow and the agent bends toward each one", () => {
    const a = at("dna_health_risks", 0.5);
    const rungs = lit(a, "fx.rung");
    expect(rungs.length).toBeGreaterThanOrEqual(2);
    for (const r of rungs) expect(near(colorOf(r), 0xfbbf24)).toBe(true);
    const g1 = rungs.map((r) => glow(r)).join(",");
    const g2 = lit(at("dna_health_risks", 0.62), "fx.rung").map((r) => glow(r)).join(",");
    expect(g1).not.toBe(g2);
    const head = (s: Snap) => s.af.pose.joints.hips[0] + s.af.pose.joints.spine[0];
    expect(head(at("dna_health_risks", 2.8))).toBeGreaterThan(head(at("dna_health_risks", 0.5)) + 0.08);
  });

  it("dna_clinvar clips a small clip onto each red rung one by one", () => {
    const a = at("dna_clinvar", 0.3);
    for (const r of lit(a, "fx.rung")) expect(near(colorOf(r), 0xff5f7e)).toBe(true);
    const groups = (s: Snap) => lit(s, "fx.clip").filter((o) => o.type === "Group").length;
    const b = groups(at("dna_clinvar", 1.2));
    expect(b).toBeGreaterThanOrEqual(1);
    expect(groups(at("dna_clinvar", 2.75))).toBeGreaterThan(b);
  });

  it("dna_drug_response drips from a dropper onto a rung and the colour spreads", () => {
    const a = at("dna_drug_response", 0.9);
    const pip = lit(a, "fx.pipette")[0];
    expect(pip).toBeTruthy();
    expect(world(pip).distanceTo(palmWorld(a.af, cam(a)))).toBeLessThan(0.2);
    const b = at("dna_drug_response", 2.0);
    const spread = lit(b, "fx.rung");
    expect(spread.length).toBeGreaterThanOrEqual(3);
    expect(spread.some((r) => near(colorOf(r), 0x8b6cff))).toBe(true);
  });

  it("dna_lookup types the position on the base panel and the helix slides round and stops on that rung", () => {
    const a = at("dna_lookup", 0.74);
    expect(lit(a, "fx.keys").length).toBeGreaterThan(0);
    const keys = fx(a, "fx.keys").filter((o) => (o as THREE.Mesh).isMesh && near(colorOf(o), 0xfbbf24));
    expect(keys.length).toBeGreaterThan(0);
    const rot = (s: Snap) => fx(s, "fx.helix")[0].rotation.y;
    const r1 = rot(at("dna_lookup", 1.7));
    const r2 = rot(at("dna_lookup", 2.3));
    expect(Math.abs(r2 - r1)).toBeGreaterThan(1.5);
    const r3 = rot(at("dna_lookup", 2.9));
    const s1 = at("dna_lookup", 2.8);
    expect(Math.abs(r3 - rot(s1))).toBeLessThan(0.05);
    const rung = lit(s1, "fx.rung");
    expect(rung.length).toBe(1);
    expect(near(colorOf(rung[0]), 0xfbbf24)).toBe(true);
  });
});
