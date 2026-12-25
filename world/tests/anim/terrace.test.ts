import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { TERRACE_KITS } from "../../src/anim/kits/terrace";
import { CIGAR, cigarShown } from "../../src/anim/kits/terrace/cigar";
import { CIGARETTE, cigaretteShown } from "../../src/anim/kits/terrace/cigarette";
import { SMOKE } from "../../src/anim/kits/terrace/smoke";
import type { MoveDef } from "../../src/anim/kits/types";
import { cutSeconds } from "../../src/anim/play";
import { copiesOf } from "../../src/anim/spots";
import { heldLayer } from "../../src/fx/held";
import { buildLive, emptyFx } from "../../src/fx/live";
import { setFxView } from "../../src/fx/view";
import { intersects, obbFrom } from "../obb";
import { itemsFor, runFor, staticSolids } from "./harness";

const MOVES: MoveDef[] = TERRACE_KITS.flatMap((k) => k.moves);
const PROP_TOUCH = 0.004;
const FAR = 0.05;
const PUFF_VERTS = 240;

const byId = (id: string) => MOVES.find((m) => m.id === id)!;

describe("terrace held props stay out of the furniture", () => {
  for (const m of MOVES) {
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
