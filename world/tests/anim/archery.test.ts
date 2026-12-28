import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { geoOf, planOf, ARCHERY_HOUSE } from "../../src/anim/kits/archery/plan";
import { cachedScript, segAt, stuckAt } from "../../src/anim/kits/archery/script";
import { ARCHERY_MOVE, releaseFrom, stuckPose } from "../../src/anim/kits/archery/moves";
import { rangeCues, shownArrows } from "../../src/anim/kits/archery/fx";
import { watcherFor } from "../../src/sfx/ahead";
import { buildLive } from "../../src/fx/live";
import { copiesOf, spot } from "../../src/anim/spots";
import { worldJoint } from "../../src/anim/frame";
import { heldMatrix } from "../../src/fx/held";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { BODIES, lookFor } from "../../src/character/outfit";
import { onFace, octagonReach, RANGE, FACE_ZONES } from "../../src/items/archery/dims";
import { faceRings } from "../../src/items/archery/models";
import { bowRoutine, hashOf } from "../../src/items/archery/pane";
import { BOW_STATES, nockAt } from "../../src/items/archery/pane";
import * as paneBow from "../../src/panel/games/aim/props/bow";
import { houseArrow, recurve } from "../../src/items/archery/bow-model";
import { AIM_TONES } from "../../src/scene/theme";
import { ISO } from "../../src/scene/camera";
import { ARROW } from "../../src/items/archery/pane";
import { G, M, put } from "../../src/items/kit";
import type { ArrowStage } from "../../src/protocol/ArrowStage";
import type { BoardView } from "../../src/protocol/BoardView";
import { BODY_SHRINK } from "./harness";
import { intersects, obbFrom, partsOf, type OBB } from "../obb";
import { shrink } from "../models";

const RACK = copiesOf("bow_rack")[0].id;
const SIGHT_SAMPLES = 24;
const SIGHT_SHARE = { arrow: 0.6, string: 0.6 };
const GAME = 41;

function arrowAt(index: number, engram: boolean, end: number, at: number, x_mm = 120, y_mm = -80): ArrowStage {
  return { engram, index, end, x_mm, y_mm, at, flight_ms: 930 };
}

function view(arrows: ArrowStage[], next: boolean, over = false): BoardView {
  return { game: "archery", color: "white", cells: [], mine: [], theirs: [], moved: null, ply: arrows.length, skill: { visits: [], pool: null, archery: { game: GAME, from: 0, over, next_engram: next, face_mm: 1220, arrows } } };
}

function staged(v: BoardView) {
  const s = spot(RACK);
  const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
  actor.push({ type: "animation_start", start: 0, animation: ARCHERY_MOVE.id, item: RACK, board: { view: v, at: null, shift: 0 } });
  return { s, actor };
}

const END0 = [arrowAt(0, false, 0, 6000, 40, 30), arrowAt(1, true, 0, 20000, -150, 90), arrowAt(2, false, 0, 30000, 300, -200), arrowAt(3, true, 0, 40000, 10, 10), arrowAt(4, false, 0, 50000, -420, 380), arrowAt(5, true, 0, 60000, 210, 0)];

describe("archery against the owner on the house range", () => {
  it("is the bow rack's move, staged by the server like every skill game with a room", () => {
    const m = move(ARCHERY_MOVE.id);
    expect(m.item).toBe("bow_rack");
    expect(m.stops).toEqual(["bow_rack", "archery_target"]);
    const g = geoOf(spot(RACK));
    expect(g.target.kind).toBe("archery_target");
    const face = new THREE.Vector3(...g.face.centre);
    expect(Math.hypot(face.x - g.line.x, face.z - g.line.y)).toBeCloseTo(RANGE.distance, 1);
    expect(face.y).toBeCloseTo(RANGE.face.centre, 1);
  });

  it("times each of the engram's shots with the very routine the game pane plays, so the house and the pane loose together", () => {
    const plan = planOf({ view: view(END0, false), at: null, shift: 0 })!;
    const g = geoOf(spot(RACK));
    const sc = cachedScript(plan, g, ARCHERY_HOUSE.enter);
    for (const s of plan.shots.filter((x) => x.engram)) {
      const r = bowRoutine(hashOf(GAME, s.index), s.flight);
      expect(s.routine!.release).toBeCloseTo(r.release, 9);
      const shot = sc.segs.find((x) => x.kind === "shot" && x.shot.index === s.index)!;
      expect(shot.kind).toBe("shot");
      if (shot.kind !== "shot") continue;
      expect(shot.t0).toBeCloseTo(s.at, 6);
      expect(shot.release).toBeCloseTo(s.at + r.release, 6);
      const landing = sc.landings.find((l) => l.shot.index === s.index)!;
      expect(landing.land - landing.release!).toBeCloseTo(RANGE.flight, 6);
    }
    for (const s of plan.shots.filter((x) => !x.engram)) expect(sc.landings.find((l) => l.shot.index === s.index)!.land).toBeCloseTo(s.at + s.flight, 6);
  });

  it("puts every arrow on the house target where the game scored it, and clears the end when the next end's first arrow lands", () => {
    const arrows = [...END0, arrowAt(6, false, 1, 70000, -30, 60)];
    const { actor } = staged(view(arrows, true));
    const fx = (t: number) => actor.at(t).items.find((i) => i.id === RACK)!;
    const plan = planOf({ view: view(arrows, true), at: null, shift: 0 })!;
    const sc = cachedScript(plan, geoOf(spot(RACK)), ARCHERY_HOUSE.enter);
    const land = (i: number) => sc.landings.find((l) => l.shot.index === i)!.land;
    const shown = (t: number) => shownArrows({ ...fx(t), move: ARCHERY_MOVE.id }).map((a) => a.index);
    expect(shown(land(0) - 0.05)).toEqual([]);
    expect(shown(land(0) + 0.05)).toEqual([0]);
    expect(shown(land(5) + 0.05)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(shown(land(6) - 0.05)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(shown(land(6) + 0.05)).toEqual([6]);
    for (const a of arrows) {
      const s = plan.shots.find((x) => x.index === a.index)!;
      expect(s.spot).toEqual(onFace(a.x_mm, a.y_mm));
      expect(s.engram).toBe(a.engram);
    }
    const stuck = stuckAt(sc, land(5) + 0.1);
    expect(stuck.filter((a) => a.engram).length).toBe(3);
  });

  it("sounds the nock, the draw and the release at the archer and each arrow's strike at the target, once each", () => {
    const { actor } = staged(view(END0.slice(0, 2), false));
    const g = geoOf(spot(RACK));
    const w = watcherFor(ARCHERY_MOVE.id)!;
    expect(w).toBeTruthy();
    const heard: { sound: string; at: { x: number; z: number } }[] = [];
    let past: number[][][] = [];
    for (let t = 0; t < 26; t += 1 / 30) {
      const fx = actor.at(t).items.find((i) => i.id === RACK)!;
      const r = w(spot(RACK), fx, past);
      past = [r.read, ...past].slice(0, 2);
      for (const h of r.hits) heard.push({ sound: h.sounds[0], at: h.at! });
    }
    expect(heard.map((h) => h.sound)).toEqual(["arrow-hit", "arrow-nock", "bow-draw", "bow-release", "arrow-hit"]);
    const archer = { x: g.line.x, z: g.line.y };
    const target = { x: g.face.centre[0], z: g.face.centre[2] };
    expect(heard.filter((h) => h.sound.startsWith("bow") || h.sound === "arrow-nock").every((h) => h.at.x === archer.x && h.at.z === archer.z)).toBe(true);
    expect(heard.filter((h) => h.sound === "arrow-hit").every((h) => h.at.x === target.x && h.at.z === target.z)).toBe(true);
    expect(rangeCues({ move: "idle", board: null, started: 0, phase: "loop", t: 1, cycle: 0 })).toBeNull();
  });

  it("draws the landed arrows of the current end in the house target, tinted by archer, and hides the bow it took from the rack", () => {
    const { actor } = staged(view(END0, false));
    const g = geoOf(spot(RACK));
    const live = buildLive(spot(RACK).place);
    const plan = planOf({ view: view(END0, false), at: null, shift: 0 })!;
    const sc = cachedScript(plan, g, ARCHERY_HOUSE.enter);
    const t = Math.max(...sc.landings.map((l) => l.land)) + 0.2;
    live.update(actor.at(t).items.find((i) => i.id === RACK)!);
    live.root.updateMatrixWorld(true);
    const stuck = live.overlay.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    expect(stuck.length).toBeGreaterThan(0);
    const m = new THREE.Matrix4();
    const shown: THREE.Vector3[] = [];
    for (let i = 0; i < stuck[0].count; i++) {
      stuck[0].getMatrixAt(i, m);
      const s = new THREE.Vector3().setFromMatrixScale(m);
      if (s.x > 0.5) shown.push(new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(stuck[0].matrixWorld));
    }
    expect(shown).toHaveLength(6);
    const face = new THREE.Vector3(...g.face.centre);
    for (const p of shown) expect(p.distanceTo(face)).toBeLessThan(1.2);
    expect(live.part(`archery.rack.bow.${ARCHERY_MOVE.slot}`)!.visible).toBe(false);
  });

  it("maps the game's circular rings onto the octagonal face so every arrow sits in the ring it scored", () => {
    const F = RANGE.face;
    const ring = (r_mm: number) => (r_mm >= F.game ? 0 : 10 - Math.min(9, Math.floor(r_mm / (F.game / 10))));
    const octRadius = (x: number, y: number) => Math.hypot(x, y) / octagonReach(Math.atan2(y, x));
    for (let k = 0; k < 400; k++) {
      const a = k * 2.39996;
      const r = ((k * 37) % 600) + 3.37;
      const [x, y] = onFace(Math.cos(a) * r, Math.sin(a) * r);
      const back = (octRadius(x, y) / F.r) * F.game;
      expect(ring(back), `${r} at ${a.toFixed(2)}`).toBe(ring(r));
    }
  });

  it("draws the house bow with the game pane's limb states and nock travel, so both bows bend alike", () => {
    expect(BOW_STATES).toEqual(paneBow.BOW_STATES);
    for (const d of [0, 0.25, 0.5, 1]) expect(nockAt(d).toArray()).toEqual(paneBow.nockAt(d).toArray());
  });

  it("paints the house faces with the 3D game's ring colours, in disjoint rings", () => {
    const rings = faceRings(RANGE.face.r, RANGE.face.line);
    const all = [...FACE_ZONES.flatMap((z) => rings.zone[z]), ...rings.dark, ...rings.light].sort((p, q) => p[0] - q[0]);
    for (let i = 1; i < all.length; i++) expect(all[i][0]).toBeGreaterThanOrEqual(all[i - 1][1] - 1e-9);
    expect(all[all.length - 1][1]).toBeCloseTo(RANGE.face.r, 9);
    for (const z of FACE_ZONES) expect(typeof AIM_TONES[z]).toBe("string");
  });

  it("walks to the line on its turn, takes an arrow, draws to the chin with the right hand and holds the bow in the left", () => {
    const { actor } = staged(view(END0.slice(0, 2), false));
    const plan = planOf({ view: view(END0.slice(0, 2), false), at: null, shift: 0 })!;
    const g = geoOf(spot(RACK));
    const sc = cachedScript(plan, g, ARCHERY_HOUSE.enter);
    const shot = sc.segs.find((x) => x.kind === "shot")!;
    if (shot.kind !== "shot") throw new Error("no shot");
    const full = shot.release - 0.05;
    const a = actor.at(full);
    expect(Math.hypot(a.x - g.line.x, a.y - g.line.y)).toBeLessThan(0.02);
    const s = { x: a.x, y: a.y, heading: a.heading, rootY: a.rootY, skeleton: a.skeleton } as never;
    const chin = worldJoint(s, "head", [0, -0.035, 0]);
    const handR = worldJoint(s, "hand.R");
    const handL = worldJoint(s, "hand.L");
    const nock = new THREE.Vector3(...a.frame.held.find((h) => h.kind === "arrow.engram")!.at!);
    expect(handR.distanceTo(nock)).toBeLessThan(0.14);
    expect(nock.distanceTo(chin)).toBeLessThan(0.24);
    expect(Math.abs(nock.y - chin.y)).toBeLessThan(0.06);
    const target = new THREE.Vector3(...g.face.centre);
    expect(handL.distanceTo(target)).toBeLessThan(handR.distanceTo(target) - 0.45);
    expect(a.frame.held.some((h) => h.kind === "recurve" && (h.pose ?? 0) >= BOW_STATES.length - 2)).toBe(true);
    expect(a.frame.held.some((h) => h.kind === "arrow.engram")).toBe(true);
    expect(segAt(sc, shot.release + 0.05).kind).toBe("shot");
    const flying = actor.at(shot.release + RANGE.flight / 2).frame.held.filter((h) => h.kind === "arrow.flying");
    expect(flying).toHaveLength(1);
    const p = new THREE.Vector3(...flying[0].at!);
    const from = releaseFrom(g);
    const end = stuckPose(g, plan.shots[1].spot, 1).at;
    expect(p.distanceTo(from) + p.distanceTo(end)).toBeLessThan(from.distanceTo(end) + 0.1);
  });

  it("keeps the bow, its string and the arrow off the body through a whole shot, but where the hands hold them", () => {
    const { actor } = staged(view(END0.slice(0, 2), false));
    const plan = planOf({ view: view(END0.slice(0, 2), false), at: null, shift: 0 })!;
    const sc = cachedScript(plan, geoOf(spot(RACK)), ARCHERY_HOUSE.enter);
    const fetch = sc.segs.find((x) => x.kind === "fetch")!;
    const shot = sc.segs.find((x) => x.kind === "shot")!;
    const raw = BOW_STATES.map((d) => recurve(d, "bow"));
    const shaft = houseArrow("#ffffff", "arrow");
    const cord = new THREE.Group();
    put(cord, G.cyl(0.0012, 0.0012, 1, 6), M.white(), [0, 0, 0], { name: "string" });
    const allowed = [
      { body: /^hand\.L$/, part: /^bow\.(grip|riser|rest)|^arrow\./ },
      { body: /^hand\.R$/, part: /^(string|arrow\.)/ },
      { body: /^forearm\.R$/, part: /^arrow\.(nock|vane)/ },
    ];
    const problems: string[] = [];
    for (const body of BODIES) {
      const rig = buildRig(lookFor(body));
      const parts: { name: string; mesh: THREE.Mesh }[] = [];
      rig.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) parts.push({ name: o.parent?.name ?? "body", mesh: o as THREE.Mesh });
      });
      for (let t = fetch.t0; t < shot.t1; t += 1 / 15) {
        const af = actor.at(t);
        rig.root.position.set(af.x, af.rootY, af.y);
        rig.root.rotation.y = af.heading;
        applyPose(rig, af.pose);
        rig.root.updateMatrixWorld(true);
        const held: { name: string; obb: OBB }[] = [];
        for (const h of af.held) {
          const proto = h.kind === "recurve" ? raw[h.pose ?? 0] : h.kind.startsWith("bow.string.") ? cord : h.kind === "arrow.engram" ? shaft : null;
          if (!proto) continue;
          const m = heldMatrix(af, h);
          proto.updateMatrixWorld(true);
          proto.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            held.push({ name: mesh.name, obb: obbFrom(mesh.geometry, m.clone().multiply(mesh.matrixWorld)) });
          });
        }
        for (const p of parts) {
          const obbs = partsOf(p.mesh).map((o) => shrink(o, BODY_SHRINK));
          for (const h of held) {
            if (allowed.some((a) => a.body.test(p.name) && a.part.test(h.name))) continue;
            if (obbs.some((o) => intersects(o, h.obb))) problems.push(`${body} ${p.name} x ${h.name} at ${t.toFixed(2)}`);
          }
        }
      }
    }
    const first = new Map<string, string>();
    for (const p of problems) if (!first.has(p.replace(/ at .*/, ""))) first.set(p.replace(/ at .*/, ""), p);
    expect([...first.values()].slice(0, 14)).toEqual([]);
  });
  it("shows the arrow and the string to the house camera at full draw: the head and body hide neither", () => {
    const { actor } = staged(view(END0.slice(0, 2), false));
    const plan = planOf({ view: view(END0.slice(0, 2), false), at: null, shift: 0 })!;
    const sc = cachedScript(plan, geoOf(spot(RACK)), ARCHERY_HOUSE.enter);
    const shot = sc.segs.find((x) => x.kind === "shot")!;
    if (shot.kind !== "shot") throw new Error("no shot");
    const af = actor.at(shot.release - 0.05);
    const caster = new THREE.Raycaster();
    const seen: string[] = [];
    for (const body of BODIES) {
      const rig = buildRig(lookFor(body));
      rig.root.position.set(af.x, af.rootY, af.y);
      rig.root.rotation.y = af.heading;
      applyPose(rig, af.pose);
      rig.root.updateMatrixWorld(true);
      const open = (pts: THREE.Vector3[]) => {
        let n = 0;
        for (const p of pts) {
          caster.set(p.clone().addScaledVector(ISO, 1e-3), ISO);
          if (!caster.intersectObject(rig.root, true).length) n++;
        }
        return n / pts.length;
      };
      const along = (a: THREE.Vector3, b: THREE.Vector3) => Array.from({ length: SIGHT_SAMPLES }, (_, i) => a.clone().lerp(b, (i + 0.5) / SIGHT_SAMPLES));
      const arrow = af.held.find((h) => h.kind === "arrow.engram")!;
      const m = heldMatrix(af, arrow);
      const shaft = along(new THREE.Vector3(0, 0, 0).applyMatrix4(m), new THREE.Vector3(0, 0, -ARROW.shaft.len).applyMatrix4(m));
      const strings = af.held.filter((h) => h.kind.startsWith("bow.string.")).flatMap((h) => {
        const sm = heldMatrix(af, h);
        return along(new THREE.Vector3(0, -0.5, 0).applyMatrix4(sm), new THREE.Vector3(0, 0.5, 0).applyMatrix4(sm));
      });
      const a = open(shaft);
      const s = open(strings);
      if (a < SIGHT_SHARE.arrow || s < SIGHT_SHARE.string) seen.push(`${body}: arrow ${(a * 100).toFixed(0)}% and string ${(s * 100).toFixed(0)}% in sight`);
    }
    expect(seen).toEqual([]);
  });
});
