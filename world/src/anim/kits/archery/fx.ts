import * as THREE from "three";
import { RANGE } from "../../../items/archery/dims";
import { houseArrow, merged } from "../../../items/archery/bow-model";
import { TINTABLE, TONES } from "../../../scene/theme";
import { copiesOf } from "../../spots";
import type { FxState, Live, Spot } from "../types";
import { ARCHERY_HOUSE, demoPlan, geoOf, planOf } from "./plan";
import { cachedScript, flyingAt, segAt, stuckAt, type Stuck } from "./script";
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

function arrowPool(count: number): { mesh: THREE.InstancedMesh[]; count: number; set(i: number, m: THREE.Matrix4 | null, tone: THREE.Color): void } {
  const parts = merged(houseArrow(TINTABLE, "archery.stuck"), "archery.stuck", false).children as THREE.Mesh[];
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const white = new THREE.Color(1, 1, 1);
  const mesh = parts.map((p) => {
    const im = new THREE.InstancedMesh(p.geometry, p.material, count);
    im.name = "archery.stuck";
    im.castShadow = false;
    im.frustumCulled = false;
    const tinted = (p.material as THREE.MeshStandardMaterial).color.getHex() === 0xffffff;
    for (let i = 0; i < count; i++) {
      im.setMatrixAt(i, hidden);
      if (tinted) im.setColorAt(i, white);
    }
    return im;
  });
  return {
    mesh,
    count,
    set(i, m, tone) {
      for (const im of mesh) {
        im.setMatrixAt(i, m ?? hidden);
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) {
          im.setColorAt(i, tone);
          im.instanceColor.needsUpdate = true;
        }
      }
    },
  };
}

function targetArrows(live: Live): ((st: FxState) => void) | null {
  const s = rackSpot();
  const g = s ? geoOf(s) : null;
  if (!g || g.rack.id !== live.id) return null;
  const holder = live.model.parent!;
  const pool = arrowPool(RANGE.arrow.stuck);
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
        pool.set(i, null, tones.owner);
        continue;
      }
      const p = stuckPose(g, a.spot, a.index);
      q.setFromUnitVectors(into, p.dir);
      m4.compose(p.at, q, one.set(RANGE.arrow.girth, RANGE.arrow.girth, 1));
      pool.set(i, inv.clone().multiply(m4), a.engram ? tones.engram : tones.owner);
    }
  };
}

function rackFx(live: Live) {
  const bow = live.part(`archery.rack.bow.${ARCHERY_MOVE.slot}`);
  const arrows = targetArrows(live);
  return (st: FxState) => {
    if (bow) bow.visible = st.move !== ARCHERY_MOVE.id || bowOnRack(st.phase, st.t, st.cut);
    arrows?.(st);
  };
}

export const ARCHERY_FX = { rack: rackFx };

export function rangeCues(st: Pick<FxState, "move" | "board" | "started" | "phase" | "t" | "cycle">): { draw: number; loose: number; hit: number; nock: number; archer: { x: number; z: number }; target: { x: number; z: number } } | null {
  const s = rackSpot();
  if (!s || st.move !== ARCHERY_MOVE.id || st.phase !== "loop") return null;
  const g = geoOf(s);
  const plan = (st.board ? planOf(st.board) : null) ?? demoPlan(st.started ?? 0, st.cycle);
  const sc = cachedScript(plan, g, (st.started ?? 0) + H.enter);
  const now = clockOf(st);
  const seg = segAt(sc, now);
  let draw = -1;
  let nock = -1;
  if (seg.kind === "shot" && seg.shot.routine) {
    const r = seg.shot.routine;
    const drawFrom = seg.t0 + (r.steps.find((x) => x.name === "draw")?.from ?? 0);
    if (now >= drawFrom && now < seg.release) draw = seg.shot.index;
  }
  if (seg.kind === "fetch" && now >= seg.t0 + (seg.t1 - seg.t0) * 0.9) nock = Math.round(seg.t0 * 10);
  const fl = flyingAt(sc, now);
  const landed = sc.landings.filter((l) => l.land <= now);
  const hit = landed.length ? landed.reduce((a, b) => (b.land >= a.land ? b : a)).shot.index : -1;
  return { draw, loose: fl ? fl.landing.shot.index : -1, hit, nock, archer: { x: g.line.x, z: g.line.y }, target: { x: g.face.centre[0], z: g.face.centre[2] } };
}
