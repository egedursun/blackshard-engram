import * as THREE from "three";
import { BOWL_PACE } from "../../../panel/games/bowling/rules";
import { ALLEY, ALLEY_TONES, laneZ } from "../../../items/bowling/dims";
import { BALL_HOME, P, pinHome } from "../../../items/bowling/lane";
import { G } from "../../../items/kit";
import { fade } from "../../../fx/glow";
import { screenGeometry, screenMaterial, upload, SCREEN } from "../../../fx/screen";
import { Raster } from "../../../tv/raster";
import { spot } from "../../spots";
import type { FxState, Live } from "../types";
import { BOWL_HOUSE, demoPlan, geoOf, physOf, planOf, rollEnd, wallOf, type Pin, type Plan, type Roll } from "./plan";
import { ballAt, ballSeconds, cachedScript, type Script } from "./script";
import { paintScore, scoreKey, type ScoreView } from "./screen";

const H = BOWL_HOUSE;

export type PinShow = { k: number; x: number; y: number; z: number; tilt: number; dir: number; opacity: number };

export type LaneShow = { pins: PinShow[]; ball: { x: number; y: number; z: number } | null; owner: { x: number; y: number; z: number; opacity: number } | null; sweep: number; score: ScoreView };

function clockOf(st: Pick<FxState, "started" | "phase" | "t" | "cycle">): number {
  const started = st.started ?? 0;
  if (st.phase === "enter") return started + st.t;
  return started + H.enter + st.cycle * H.demo.cycle + st.t;
}

function home(k: number, standing: boolean): PinShow {
  const [x, y, z] = pinHome(k);
  return { k, x, y, z, tilt: 0, dir: 0, opacity: standing ? 1 : 0 };
}

function fromPin(k: number, p: Pin | null, opacity = 1): PinShow {
  if (!p) return { ...home(k, false), opacity: 0 };
  const lift = p.tilt > 1.2 ? 0.06 * (p.tilt / (Math.PI / 2)) : 0;
  return { k, x: p.x, y: ALLEY.lane.bedH + lift, z: laneZ(p.y), tilt: p.tilt, dir: p.dir, opacity };
}

export function releaseOf(sc: Script, r: Roll): number {
  return sc.releases.find((x) => x.roll === r)?.at ?? r.at;
}

export function sweepOf(w: number, end: number): number {
  const s = (w - end) / BOWL_PACE.sweep;
  if (s <= 0 || s >= 1) return 0;
  const hold = BOWL_PACE.hold / BOWL_PACE.sweep;
  return s < 0.45 ? Math.sin((s / 0.45) * (Math.PI / 2)) : s < 0.45 + hold * 0.5 ? 1 : Math.max(0, 1 - (s - 0.45 - hold * 0.5) / (0.55 - hold * 0.5));
}

export function pinsAt(plan: Plan, sc: Script, now: number): { pins: PinShow[]; sweep: number } {
  const r = plan.last;
  if (!r || !r.full) return { pins: plan.standing.map((s, k) => home(k, s)), sweep: 0 };
  const f = r.full;
  const rh = releaseOf(sc, r);
  const w = now - rh;
  const first = f.pins[0];
  const before = (k: number) => (f.before[k] ? fromPin(k, first?.[k] ?? null) : { ...home(k, false), opacity: 0 });
  const pinsFromW = wallOf(r.pinsFrom, r.pinsFrom);
  if (w < pinsFromW || !f.pins.length) return { pins: f.before.map((_, k) => before(k)), sweep: 0 };
  const end = rollEnd(r);
  const tau = physOf(w, r.pinsFrom);
  const i = Math.max(0, Math.min(f.pins.length - 1, Math.floor((tau - r.pinsFrom) * r.fps)));
  const shown = f.pins[w >= end ? f.pins.length - 1 : i];
  const sweep = sweepOf(w, end);
  const after = w - end;
  const fallAt = BOWL_PACE.sweep * 0.45;
  const reset = plan.standing.some((s, k) => s !== f.left[k]);
  const pins = shown.map((p, k) => {
    const down = !f.left[k];
    if (after < fallAt || !down) return fromPin(k, p);
    return { ...fromPin(k, p), opacity: Math.max(0, 1 - (after - fallAt) / H.sweepFall) };
  });
  if (after < BOWL_PACE.sweep) return { pins, sweep };
  if (!reset) return { pins: pins.map((p, k) => (f.left[k] ? p : { ...p, opacity: 0 })), sweep: 0 };
  const drop = Math.min(1, (after - BOWL_PACE.sweep) / H.rackDrop);
  return {
    pins: plan.standing.map((s, k) => {
      const h = home(k, s);
      return { ...h, y: h.y + (1 - drop) * (1 - drop) * 0.45, opacity: s ? Math.min(1, drop * 3) : 0 };
    }),
    sweep: 0,
  };
}

function laneLocal(r: Roll, wall: number): { x: number; y: number; z: number } | null {
  if (!r.full || wall < 0) return null;
  const tau = physOf(wall, r.pinsFrom);
  const i = tau * r.fps;
  const pts = r.full.ball;
  if (i >= pts.length - 1) return null;
  const a = Math.max(0, Math.floor(i));
  const k = Math.max(0, i - a);
  const x = pts[a][0] + (pts[a + 1][0] - pts[a][0]) * k;
  const y = pts[a][1] + (pts[a + 1][1] - pts[a][1]) * k;
  return { x, y: ALLEY.lane.bedH + ALLEY.ball.r, z: laneZ(y) };
}

export function engramBall(sc: Script, now: number): { x: number; y: number; z: number } | null {
  const b = ballAt(sc, now);
  if (b.where === "held" || b.where === "gone") return null;
  if (b.where === "lane" && b.roll && b.release !== undefined) {
    const w = now - b.release;
    const p = laneLocal(b.roll, w);
    if (p && w < H.lay) p.y += (H.release - p.y) * (1 - w / H.lay) ** 2;
    return p;
  }
  const back = sc.ball.filter((x) => x.where === "return" && x.from <= now && Number.isFinite(x.from) && x.from > -1e9).map((x) => x.from);
  const since = back.length ? now - Math.max(...back) : Infinity;
  const k = Math.min(1, since / H.appear / 3);
  const [hx, hy, hz] = BALL_HOME;
  return { x: hx, y: hy, z: hz + (1 - k) * 0.38 };
}

export function ownerBall(sc: Script, now: number): { x: number; y: number; z: number; opacity: number } | null {
  const rel = [...sc.releases].reverse().find((r) => !r.roll.engram && now >= r.at);
  if (!rel) return null;
  const w = now - rel.at;
  const p = laneLocal(rel.roll, w);
  if (!p) return null;
  const left = ballSeconds(rel.roll) - w;
  return { ...p, opacity: Math.min(1, w / H.appear, left / H.appear) };
}

export function scoreAt(plan: Plan, sc: Script, now: number, pins: PinShow[]): ScoreView {
  const r = plan.last;
  let score = plan.score;
  let turn: ScoreView["turn"] = plan.over ? null : plan.next ? "engram" : "owner";
  let frame = plan.frame;
  if (r && plan.before) {
    const rh = releaseOf(sc, r);
    const impact = rh + wallOf(r.pinsFrom + BOWL_PACE.callAfter, r.pinsFrom);
    if (now < impact) {
      score = plan.before;
      turn = r.engram ? "engram" : "owner";
      const mine = r.engram ? plan.before.engram.frames : plan.before.owner.frames;
      const lastF = mine[mine.length - 1];
      frame = !lastF ? 1 : lastF[0] === 10 || lastF.length >= 2 ? Math.min(10, mine.length + 1) : mine.length;
    }
  }
  const standing = pins.map((p) => p.opacity > 0.5 && p.tilt < 0.6);
  return { score, standing, turn, frame };
}

export function laneShow(plan: Plan, sc: Script, now: number): LaneShow {
  const { pins, sweep } = pinsAt(plan, sc, now);
  return { pins, ball: engramBall(sc, now), owner: ownerBall(sc, now), sweep, score: scoreAt(plan, sc, now, pins) };
}

export function showFor(live: Pick<Live, "id">, st: Pick<FxState, "board" | "started" | "phase" | "t" | "cycle" | "move">): LaneShow | null {
  if (st.move !== "bowling_game" || st.phase === "idle") return null;
  const g = geoOf(spot(live.id));
  const plan = (st.board ? planOf(st.board) : null) ?? demoPlan(st.started ?? 0, st.cycle);
  const sc = cachedScript(plan, g, (st.started ?? 0) + H.enter);
  return laneShow(plan, sc, clockOf(st));
}

const axis = new THREE.Vector3();

export function bowlingFx(live: Live) {
  const pins = Array.from({ length: 10 }, (_, k) => live.part(`bowling.pin.${k}`));
  const ball = live.part("fx.ball");
  const sweep = live.part("bowling.sweep");
  const owner = new THREE.Mesh(G.sphere(ALLEY.ball.r), P.ball(ALLEY_TONES.owner).clone());
  owner.name = "fx.ball.owner";
  owner.visible = false;
  live.model.add(owner);
  const Sc = ALLEY.screen;
  const raster = new Raster(Sc.cols, Sc.rows);
  const geo = screenGeometry(Sc.cols, Sc.rows, Sc.w, Sc.h);
  const screen = new THREE.Mesh(geo, screenMaterial());
  screen.name = "fx.score";
  screen.position.set(0, Sc.bottom + Sc.h / 2, Sc.z + Sc.depth / 2 + Sc.glass + SCREEN.lift);
  screen.visible = false;
  live.model.add(screen);
  const attr = geo.getAttribute("color") as THREE.BufferAttribute;
  let painted = "";
  const homes = Array.from({ length: 10 }, (_, k) => pinHome(k));
  const rest = sweep ? sweep.position.clone() : null;
  return (st: FxState) => {
    const show = showFor(live, st);
    if (!show) {
      pins.forEach((o, k) => {
        if (!o) return;
        o.position.set(...homes[k]);
        o.quaternion.identity();
        fade(o, 1);
      });
      if (ball) {
        ball.visible = true;
        ball.position.set(...BALL_HOME);
      }
      owner.visible = false;
      screen.visible = false;
      if (sweep && rest) sweep.position.copy(rest);
      return;
    }
    show.pins.forEach((p) => {
      const o = pins[p.k];
      if (!o) return;
      o.visible = p.opacity > 0.01;
      o.position.set(p.x, p.y, p.z);
      axis.set(-Math.sin(p.dir), 0, -Math.cos(p.dir));
      o.quaternion.setFromAxisAngle(axis, p.tilt);
      fade(o, p.opacity);
    });
    if (ball) {
      ball.visible = !!show.ball;
      if (show.ball) ball.position.set(show.ball.x, show.ball.y, show.ball.z);
    }
    owner.visible = !!show.owner && show.owner.opacity > 0.01;
    if (show.owner) {
      owner.position.set(show.owner.x, show.owner.y, show.owner.z);
      fade(owner, show.owner.opacity);
    }
    if (sweep && rest) {
      const [gy, gz] = ALLEY.sweep.guard;
      sweep.position.set(rest.x, rest.y + (gy - rest.y) * show.sweep, rest.z + (gz - rest.z) * show.sweep);
    }
    const key = scoreKey(show.score);
    if (key !== painted) {
      paintScore(raster, show.score);
      upload(raster, attr);
      painted = key;
    }
    screen.visible = true;
  };
}


export type LaneCues = { rolling: boolean; fallen: number; big: boolean; sweep: boolean };

export function laneCues(live: Pick<Live, "id">, st: Pick<FxState, "board" | "started" | "phase" | "t" | "cycle" | "move">): LaneCues | null {
  const show = showFor(live, st);
  if (!show) return null;
  const plan = (st.board ? planOf(st.board) : null) ?? demoPlan(st.started ?? 0, st.cycle);
  const f = plan.last?.full;
  const down = f ? f.before.filter((b, k) => b && !f.left[k]).length : 0;
  const fallen = show.pins.filter((p) => p.opacity > 0.5 && p.tilt > 0.6).length;
  const laneBall = !!show.ball && show.ball.z < BALL_HOME[2] - 0.6;
  return { rolling: laneBall || !!show.owner, fallen, big: down >= 7, sweep: show.sweep > 0.05 };
}
