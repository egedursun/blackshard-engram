import "./terrace-fixture";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, buildCtx } from "../../src/anim/actor";
import { CAMERA_HEADING, pathOf, WALK } from "../../src/anim/kits/kit";
import { TERRACE_KITS } from "../../src/anim/kits/terrace";
import { CIGAR, cigarShown } from "../../src/anim/kits/terrace/cigar";
import { CIGARETTE, cigaretteShown } from "../../src/anim/kits/terrace/cigarette";
import { SMOKE } from "../../src/anim/kits/terrace/smoke";
import type { MoveDef } from "../../src/anim/kits/types";
import { cutSeconds } from "../../src/anim/play";
import { copiesOf } from "../../src/anim/spots";
import { JOINTS } from "../../src/character/rig";
import { heldLayer } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { setFxView } from "../../src/fx/view";
import { angleGap } from "../../src/items/place";
import { FACE_VIEW } from "../../src/scene/face";
import { intersects, obbFrom } from "../obb";
import { emptyFx } from "../../src/fx/live";
import { JUMP, LEG_JUMP, ROOT_JUMP, STEP_POP, bodiesFor, itemsFor, runFor, staticSolids } from "./harness";
import { QUALITY, quality } from "./quality";
import { VIEW, seen, staged } from "./view";

const MOVES: MoveDef[] = TERRACE_KITS.flatMap((k) => k.moves);
const D = 180 / Math.PI;
const FPS = 30;
const PLACE = 0.04;
const TURN = 0.12;
const PROP_TOUCH = 0.004;
const FAR = 0.05;
const SURFACE = (100 * Math.PI) / 180;
const PUFF_VERTS = 240;

const byId = (id: string) => MOVES.find((m) => m.id === id)!;

describe("terrace moves keep human joint limits, show the face and loop without a seam", () => {
  for (const m of MOVES) {
    it(`${m.id} meets the motion and staging rules on both bodies`, () => {
      const problems: string[] = [];
      const item = itemsFor(m)[0];
      for (const body of bodiesFor(m)) {
        const q = quality(m, item, body);
        problems.push(...q.limits.map((x) => `${body}: ${x}`), ...q.squats.map((x) => `${body}: ${x}`));
        if (m.facing !== "free" && q.facing > QUALITY.facing) problems.push(`${body}: faces ${(q.facing * D).toFixed(0)}° away from the camera on average`);
        if (q.frames > 0 && q.occluded / q.frames > QUALITY.face) problems.push(`${body}: face hidden in ${q.occluded} of ${q.frames} loop frames`);
        if (q.seam > QUALITY.seam) problems.push(`${body}: loop seam jumps ${q.seam.toFixed(3)} m`);
        const s = seen(m, item, body);
        if (staged(m) && s.frames && s.away > FACE_VIEW.glance + 1e-6) problems.push(`${body}: face away from the camera for ${s.away.toFixed(2)} s`);
        const v = seen(m, item, body, true);
        if (v.frames && v.hidden / v.frames > VIEW.hidden) problems.push(`${body}: head and torso hidden behind the item in ${v.hidden} of ${v.frames} loop frames`);
      }
      expect(problems).toEqual([]);
    });

    it(`${m.id} works on a face of its item the camera sees`, () => {
      for (const s of copiesOf(m.item!)) expect(angleGap(s.place.yaw, CAMERA_HEADING), s.id).toBeLessThanOrEqual(SURFACE);
    });

    it(`${m.id} cut exits land on a stop and stay there`, () => {
      const item = itemsFor(m)[0];
      const normal = runFor(m, item, { loops: 1 });
      const end = normal.actor.at(normal.end);
      const ctx = buildCtx(m, item, { x: 0, y: 0, heading: 0 }, null, false);
      const points = m.stops?.length ? m.stops.map((k, i) => (k.endsWith(".alt") ? ctx.stops[i].alt!.stand : ctx.stops[i].stand)) : [];
      const problems: string[] = [];
      for (const at of [m.enter * 0.3, m.enter * 0.8, m.enter + m.loop * 0.5]) {
        const run = runFor(m, item, { stop: at, cut: true });
        const got = run.actor.at(at + cutSeconds(m) + 0.02);
        const here = run.actor.at(at);
        const standing = here.pose.hips[1] > -0.12;
        const want = points.length ? points.reduce((a, b) => (Math.hypot(b.x - here.x, b.y - here.y) < Math.hypot(a.x - here.x, a.y - here.y) ? b : a)) : end;
        const d = Math.min(Math.hypot(got.x - want.x, got.y - want.y), points.length && standing ? Math.hypot(got.x - here.x, got.y - here.y) : Infinity);
        if (d > PLACE) problems.push(`cut ${at.toFixed(2)} ends ${d.toFixed(2)} m from a stop`);
        if (!points.length && angleGap(got.heading, end.heading) > TURN) problems.push(`cut ${at.toFixed(2)} ends facing ${got.heading.toFixed(2)}`);
        const later = run.actor.at(at + cutSeconds(m) + 0.6);
        if (Math.hypot(later.x - got.x, later.y - got.y) > 0.01) problems.push(`cut ${at.toFixed(2)} still moves after the exit`);
      }
      expect(problems).toEqual([]);
    });

    it(`${m.id} has no pose pops walking in, entering, looping, cut and walking away`, () => {
      const s = copiesOf(m.item!)[0];
      const from = { x: s.stand.x + Math.sin(s.look + Math.PI) * 1.2, y: s.stand.y + Math.cos(s.look + Math.PI) * 1.2 };
      const actor = new Actor({ start: { ...from, heading: s.look } });
      const inPath = [from, s.stand];
      const arrive = 0.2 + pathOf(inPath).length / WALK;
      actor.push({ type: "actor_move", start: 0.2, duration: arrive - 0.2, path: inPath });
      actor.push({ type: "animation_start", start: arrive, animation: m.id, item: s.id });
      const stop = arrive + m.enter + m.loop * 0.43;
      actor.push({ type: "animation_stop", at: stop, animation: m.id, cut: true });
      const problems: string[] = [];
      for (const mark of [arrive, arrive + m.enter, stop, stop + cutSeconds(m)]) {
        let prev: THREE.Vector3[] | null = null;
        let prevRoot: THREE.Vector3 | null = null;
        let prevWorld: THREE.Vector3[] | null = null;
        let before: THREE.Vector3[] | null = null;
        for (let t = mark === arrive ? arrive : Math.max(0, mark - 0.6); t <= mark + 0.6; t += 1 / FPS) {
          const a = actor.at(t);
          const pts = JOINTS.map((j) => new THREE.Vector3().setFromMatrixPosition(a.skeleton[j]));
          const root = new THREE.Vector3(a.x, a.rootY, a.y);
          const place = new THREE.Matrix4().compose(root, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.heading), new THREE.Vector3(1, 1, 1));
          const world = pts.map((p) => p.clone().applyMatrix4(place));
          const walking = a.phase === "walking" || !!a.frame.planted;
          if (prev && prevRoot && a.opacity > 0.99) {
            JOINTS.forEach((j, i) => {
              const leg = /^(foot|shin)/.test(j);
              if (leg && walking) {
                if (!prevWorld || !before) return;
                const d = world[i].clone().sub(prevWorld[i]).sub(prevWorld[i].clone().sub(before[i])).length();
                if (d > STEP_POP) problems.push(`${j} ${d.toFixed(3)} at ${t.toFixed(2)}`);
                return;
              }
              const d = pts[i].distanceTo(prev![i]);
              if (d > (leg ? LEG_JUMP : JUMP)) problems.push(`${j} ${d.toFixed(3)} at ${t.toFixed(2)} (${a.phase})`);
            });
            if (root.distanceTo(prevRoot) > ROOT_JUMP) problems.push(`root ${root.distanceTo(prevRoot).toFixed(3)} at ${t.toFixed(2)}`);
          }
          before = prevWorld;
          prevWorld = world;
          prev = pts;
          prevRoot = root;
        }
      }
      expect(problems.slice(0, 6)).toEqual([]);
    });

    it(`${m.id} keeps its held props out of the furniture`, () => {
      const item = itemsFor(m)[0]!;
      const run = runFor(m, item, { loops: 1 });
      const s = run.spot!;
      const live = buildLive(s.place);
      const statics = staticSolids([s.box[0] - 1, s.box[1] - 1, s.box[2] + 1, s.box[3] + 1], new Set(live.owners));
      const held = heldLayer();
      const hits = new Set<string>();
      for (let t = 0; t <= run.end; t += 1 / 15) {
        const af = run.actor.at(t);
        held.update(af);
        held.group.updateMatrixWorld(true);
        const props: { kind: string; mesh: THREE.Mesh }[] = [];
        held.group.children.forEach((o) => {
          if (!o.visible) return;
          o.traverse((c) => {
            const mesh = c as THREE.Mesh;
            if (mesh.isMesh && mesh.visible && !mesh.name.startsWith("fx.")) props.push({ kind: o.name, mesh });
          });
        });
        for (const p of props) {
          const box = obbFrom(p.mesh.geometry, p.mesh.matrixWorld);
          const shrunk = { ...box, half: box.half.map((h) => Math.max(0, h - PROP_TOUCH)) };
          for (const st of statics) {
            if (st.name === "floor") continue;
            if (m.allow?.some((a) => a.part.test(st.name))) continue;
            if (intersects(shrunk, st.obb)) hits.add(`${p.kind} x ${st.name}`);
          }
        }
      }
      expect([...hits]).toEqual([]);
    });
  }
});

describe("smoke and ember", () => {
  const steps = (id: string, item: string, opts: { stop?: number; cut?: boolean } = {}) => {
    const m = byId(id);
    const run = runFor(m, item, { stop: opts.stop, cut: opts.cut, loops: 2 });
    const live = buildLive(copiesOf(m.item!)[0].place);
    return { m, run, live };
  };
  const drive = (run: ReturnType<typeof runFor>, live: ReturnType<typeof buildLive>, from: number, to: number, step = 1 / 30) => {
    for (let t = from; t <= to; t += step) {
      const af = run.actor.at(t);
      const s = af.items.find((x) => x.id === live.id);
      live.update(s ? { ...s, time: t } : emptyFx(t));
    }
  };

  it("draws all of a smoking item's puffs in one mesh with a fixed vertex budget and no lights", () => {
    for (const [id, item] of [["cigarette", "ashtray_stand_1"], ["cigar", "cigar_chair_1"]] as const) {
      setFxView({ perPx: 0.008 });
      const { m, run, live } = steps(id, item);
      drive(run, live, m.enter, m.enter + m.loop);
      const smoke = live.parts("fx.smoke") as THREE.Mesh[];
      expect(smoke.length, id).toBe(1);
      expect(smoke[0].visible, id).toBe(true);
      const verts = smoke[0].geometry.getAttribute("position").count;
      expect(verts, id).toBeLessThanOrEqual(SMOKE.count * PUFF_VERTS);
      let lights = 0;
      live.root.traverse((o) => {
        if ((o as THREE.Light).isLight) lights++;
      });
      expect(lights, id).toBe(0);
      expect((smoke[0].material as THREE.MeshStandardMaterial).isMeshStandardMaterial).toBe(true);
    }
  });

  it("turns the smoke off when the camera is far and back on when it comes close", () => {
    const { m, run, live } = steps("cigarette", "ashtray_stand_1");
    setFxView({ perPx: FAR });
    drive(run, live, m.enter, m.enter + 3);
    expect((live.parts("fx.smoke")[0] as THREE.Mesh).visible).toBe(false);
    setFxView({ perPx: 0.008 });
    drive(run, live, m.enter + 3, m.enter + 6);
    expect((live.parts("fx.smoke")[0] as THREE.Mesh).visible).toBe(true);
  });

  it("brightens the ember while drawing on the cigarette and the cigar", () => {
    setFxView({ perPx: 0.008 });
    for (const [id, item, marks] of [["cigarette", "ashtray_stand_1", CIGARETTE.loopMarks], ["cigar", "cigar_chair_1", CIGAR.loopMarks]] as const) {
      const { m, run, live } = steps(id, item);
      const ember = () => (live.parts("fx.ember")[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
      drive(run, live, m.enter, m.enter + (marks[1] + marks[2]) / 2);
      const drawing = ember().emissiveIntensity;
      drive(run, live, m.enter + (marks[1] + marks[2]) / 2, m.enter + (marks[4] + marks[5]) / 2);
      const resting = ember().emissiveIntensity;
      expect(drawing, id).toBeGreaterThan(resting * 2);
    }
  });

  it("stubs the cigarette out in the ashtray on leaving, also when cut short", () => {
    const m = byId("cigarette");
    for (const cut of [false, true]) {
      const stop = m.enter + m.loop * 0.4;
      const { run, live } = steps("cigarette", "ashtray_stand_1", { stop, cut });
      const end = stop + (cut ? cutSeconds(m) : m.exit);
      drive(run, live, stop, end + 0.1);
      expect(live.part("fx.ashtray.stub")?.visible, `cut ${cut}`).toBe(true);
      expect(run.actor.at(end + 0.1).held.filter((h) => /^cigarette/.test(h.kind) && h.opacity > 0.01)).toEqual([]);
    }
  });

  it("leaves a half-smoked cigar in the ashtray when cut short, and a short butt after a full smoke", () => {
    const m = byId("cigar");
    const stop = m.enter + m.loop * 0.4;
    const cut = steps("cigar", "cigar_chair_1", { stop, cut: true });
    drive(cut.run, cut.live, stop, stop + cutSeconds(m) + 0.1);
    const rest = cut.live.part("fx.cigar.rest")!;
    expect(rest.visible).toBe(true);
    expect(rest.scale.z).toBeGreaterThan(0.5);
    expect(cigarShown({ ...emptyFx(0), move: "cigar", phase: "exit", cut: true, t: m.exit * 0.9, stopped: { phase: "loop", t: 1 } }).half).toBe(true);
    const full = steps("cigar", "cigar_chair_1", { stop });
    drive(full.run, full.live, stop, stop + m.exit + 0.1);
    expect(full.live.part("fx.cigar.rest")!.scale.z).toBeLessThan(0.5);
  });

  it("keeps an unlit cigar out of the ashtray when the ritual is cut before the match", () => {
    expect(cigarShown({ ...emptyFx(0), move: "cigar", phase: "exit", cut: true, t: CIGAR.exit * 0.9, stopped: { phase: "enter", t: 3 } }).resting).toBe(0);
    expect(cigaretteShown({ ...emptyFx(0), move: "cigarette", phase: "loop", t: CIGARETTE.loopMarks[3] + 0.3 }).exhale).toBeGreaterThan(0);
  });
});
