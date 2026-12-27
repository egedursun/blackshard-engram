import * as THREE from "three";
import { RANGE } from "../../../items/archery/dims";
import { instanced, type Pool } from "../../../panel/games/aim/common";
import { arrow } from "../../../panel/games/aim/props/arrow";
import { TINTABLE, TONES } from "../../../scene/theme";
import { copiesOf } from "../../spots";
import type { FxState, Live, Spot } from "../types";
import { ARCHERY_HOUSE, demoPlan, geoOf, planOf } from "./plan";
import { cachedScript, stuckAt, type Stuck } from "./script";
import { ARCHERY_MOVE, bowOnRack, stuckPose } from "./moves";

const H = ARCHERY_HOUSE;
const T = TONES.archery;

function clockOf(st: Pick<FxState, "started" | "phase" | "t" | "cycle">): number {
  const started = st.started ?? 0;
  if (st.phase === "enter") return started + st.t;
  return started + H.enter + st.cycle * H.demo.cycle + st.t;
}

function rackSpot(): Spot | null {
  return copiesOf("bow_rack")[0] ?? null;
}

export function shownArrows(st: Pick<FxState, "move" | "board" | "started" | "phase" | "t" | "cycle" | "stopped" | "cut">): Stuck[] {
  const s = rackSpot();
  if (!s || st.move !== ARCHERY_MOVE.id || st.phase === "idle") return [];
  const g = geoOf(s);
  const plan = (st.board ? planOf(st.board) : null) ?? (st.phase === "loop" ? demoPlan(st.started ?? 0, st.cycle) : null);
  if (!plan) return [];
  const ls = (st.started ?? 0) + H.enter;
  const sc = cachedScript(plan, g, ls);
  const now = st.phase === "exit" ? (st.stopped && st.stopped.phase === "loop" ? clockOf({ ...st, phase: "loop", t: st.stopped.t }) : Infinity) : clockOf(st);
  return stuckAt(sc, now);
}

function targetFx(live: Live) {
  const s = rackSpot();
  const g = s ? geoOf(s) : null;
  if (!g || g.target.id !== live.id) return () => {};
  const holder = live.model.parent!;
  const pool: Pool = instanced(arrow(TINTABLE, "archery.stuck"), (m) => (m as THREE.MeshStandardMaterial).color?.getHex() === 0xffffff, RANGE.arrow.stuck, "archery.stuck");
  for (const m of pool.mesh) live.overlay.add(m);
  const tones = { engram: new THREE.Color(T.engram), owner: new THREE.Color(T.owner) };
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const into = new THREE.Vector3(0, 0, -1);
  const one = new THREE.Vector3();
  let shown = "";
  return (st: FxState) => {
    const list = shownArrows(st);
    const key = list.map((a) => a.index).join(",");
    if (key === shown) return;
    shown = key;
    holder.updateMatrixWorld(true);
    const inv = holder.matrixWorld.clone().invert();
    for (let i = 0; i < pool.count; i++) {
      const a = list[i];
      if (!a) {
        pool.set(i, null);
        continue;
      }
      const p = stuckPose(g, a.spot, a.index);
      q.setFromUnitVectors(into, p.dir);
      m4.compose(p.at, q, one.set(1, 1, 1));
      pool.set(i, inv.clone().multiply(m4), a.engram ? tones.engram : tones.owner);
    }
  };
}

function rackFx(live: Live) {
  const bow = live.part(`archery.rack.bow.${ARCHERY_MOVE.slot}`);
  return (st: FxState) => {
    if (!bow) return;
    bow.visible = st.move !== ARCHERY_MOVE.id || bowOnRack(st.phase, st.t, st.cut);
  };
}

export const ARCHERY_FX = { target: targetFx, rack: rackFx };
