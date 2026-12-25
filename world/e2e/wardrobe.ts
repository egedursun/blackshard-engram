import * as THREE from "three";
import { Actor } from "../src/anim/actor";
import { IN_PLACE } from "../src/anim/ekb";
import { move } from "../src/anim/kits";
import { loadMoves } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { STRIDE, applyPose, idlePose, walkPose, type Pose } from "../src/character/pose";
import { buildRig } from "../src/character/rig";
import { BUILDS, SERVED, bodyFor, outfitOf, type Build } from "../src/character/outfit";
import type { Look } from "../src/protocol";
import { ISO_DIRECTION, buildStage } from "../src/scene/stage";
import { RENDER } from "../src/scene/theme";

type Pick = "down" | "reach" | "walk" | "rest" | number;

export const SHEET = {
  cell: 240,
  body: 2.05,
  torso: 0.95,
  lift: 0.07,
  head: 0.62,
  crown: 0.1,
  legs: 1.3,
  drop: -0.32,
  yaws: [0, 45, 90, 135, 180, 225, 270, 315],
  poses: [
    { name: "stand", move: null, pick: "rest" },
    { name: "sit", move: "lounge", pick: "down" },
    { name: "desk", move: "artifact_create.typewriter", pick: "down" },
    { name: "bow", move: "brush", pick: "down" },
    { name: "reach", move: "exercise.pull_up", pick: "reach" },
    { name: "walk", move: null, pick: "walk" },
  ] as { name: string; move: string | null; pick: Pick }[],
  stride: 0.25,
  house: 3.0,
  lineup: [
    { name: "front", yaw: 0, frame: "torso" },
    { name: "45°", yaw: 45, frame: "torso" },
    { name: "side", yaw: 90, frame: "torso" },
    { name: "back", yaw: 180, frame: "torso" },
    { name: "body 45°", yaw: 45, frame: "body" },
    { name: "body back", yaw: 200, frame: "body" },
    { name: "house 45°", yaw: 45, frame: "house" },
    { name: "house 225°", yaw: 225, frame: "house" },
  ],
  legsLineup: [
    { name: "front", yaw: 0, frame: "legs" },
    { name: "45°", yaw: 45, frame: "legs" },
    { name: "side", yaw: 90, frame: "legs" },
    { name: "back", yaw: 180, frame: "legs" },
    { name: "desk 45°", yaw: 45, frame: "legs", pose: "desk" },
    { name: "body 45°", yaw: 45, frame: "body" },
    { name: "house 45°", yaw: 45, frame: "house" },
    { name: "house 225°", yaw: 225, frame: "house" },
  ] as { name: string; yaw: number; frame: string; pose?: string }[],
  headLineup: [
    { name: "front", yaw: 0, frame: "head" },
    { name: "45°", yaw: 45, frame: "head" },
    { name: "side", yaw: 90, frame: "head" },
    { name: "back", yaw: 180, frame: "head" },
    { name: "torso 45°", yaw: 45, frame: "torso" },
    { name: "desk 45°", yaw: 45, frame: "body", pose: "desk" },
    { name: "house 45°", yaw: 45, frame: "house" },
    { name: "house 225°", yaw: 225, frame: "house" },
  ] as { name: string; yaw: number; frame: string; pose?: string }[],
  bodyLineup: [
    { name: "front", yaw: 0, frame: "body" },
    { name: "45°", yaw: 45, frame: "body" },
    { name: "side", yaw: 90, frame: "body" },
    { name: "back", yaw: 180, frame: "body" },
    { name: "torso 45°", yaw: 45, frame: "torso" },
    { name: "desk 45°", yaw: 45, frame: "body", pose: "desk" },
    { name: "house 45°", yaw: 45, frame: "house" },
    { name: "house 225°", yaw: 225, frame: "house" },
  ] as { name: string; yaw: number; frame: string; pose?: string }[],
  fps: 30,
  gutter: 96,
  title: 34,
  label: 18,
  low: new THREE.Vector3(1, -0.32, 1).normalize(),
  lowYaw: 180,
};

const DEG = Math.PI / 180;

function score(p: Pose, pick: Exclude<Pick, number>): number {
  const j = p.joints;
  if (pick === "down") return j.hips[0] + j.spine[0] + j.chest[0] + j.neck[0] + j.head[0];
  return -Math.min(j["upperArm.L"][0], j["upperArm.R"][0]);
}

function sample(id: string, pick: Pick, body: "male" | "female"): Pose {
  const m = move(id);
  const inPlace = m.item === null || m.item === IN_PLACE;
  const s = inPlace ? null : copiesOf(m.item as string)[0];
  const start = s ? (m.startAt ? m.startAt(s) : { x: s.stand.x, y: s.stand.y, heading: s.look }) : { x: 0, y: 0, heading: 0 };
  const actor = new Actor({ start, body });
  actor.push({ type: "animation_start", start: 0, animation: m.id, item: s ? s.id : null });
  if (typeof pick === "number") return actor.at(pick).pose;
  let best: Pose | null = null;
  let top = -Infinity;
  for (let t = m.enter; t <= m.enter + m.loop; t += 1 / SHEET.fps) {
    const af = actor.at(t);
    if (af.phase !== "loop") continue;
    const v = score(af.pose, pick);
    if (v > top) {
      top = v;
      best = af.pose;
    }
  }
  return best ?? idlePose(0);
}

function poseOf(p: { move: string | null; pick: Pick }, body: "male" | "female"): Pose {
  if (p.pick === "walk") return walkPose(STRIDE * SHEET.stride, 1);
  if (!p.move) return idlePose(0);
  return sample(p.move, p.pick, body);
}

function lineup(q: URLSearchParams, rows: { title: string; body: "male" | "female"; look: Partial<Look> }[]): void {
  const cell = Number(q.get("cell") ?? SHEET.cell);
  const cellCanvas = document.getElementById("cell") as HTMLCanvasElement;
  cellCanvas.style.width = `${cell}px`;
  cellCanvas.style.height = `${cell}px`;
  const stage = buildStage(cellCanvas, "high");
  stage.renderer.setPixelRatio(1);
  stage.resize();
  const gutter = 190;
  const cols = q.get("frames") === "legs" ? SHEET.legsLineup : q.get("frames") === "body" ? SHEET.bodyLineup : q.get("frames") === "head" ? SHEET.headLineup : SHEET.lineup;
  const sheet = document.getElementById("sheet") as HTMLCanvasElement;
  sheet.width = gutter + cols.length * cell;
  sheet.height = SHEET.title + SHEET.label + rows.length * cell;
  const g = sheet.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = RENDER.backdrop[1];
  g.fillRect(0, 0, sheet.width, sheet.height);
  g.fillStyle = "#e6e8f0";
  g.font = "bold 18px system-ui, sans-serif";
  g.fillText(q.get("title") ?? "lineup", 10, 24);
  g.font = "13px system-ui, sans-serif";
  cols.forEach((v, i) => g.fillText(v.name, gutter + i * cell + 8, SHEET.title + 13));
  const at = new THREE.Vector3();
  const span = new THREE.Box3();
  rows.forEach((row, r) => {
    const dressed = { ...SERVED[row.body], ...row.look } as Look;
    const rig = buildRig({ body: row.body, outfit: outfitOf(dressed, row.body) });
    stage.scene.add(rig.root);
    g.fillStyle = "#e6e8f0";
    g.fillText(row.title, 10, SHEET.title + SHEET.label + r * cell + cell / 2);
    cols.forEach((v: { yaw: number; frame: string; pose?: string }, c) => {
      rig.root.rotation.set(0, Math.PI / 4 + v.yaw * DEG, 0);
      const named = SHEET.poses.find((p) => p.name === v.pose);
      applyPose(rig, named ? poseOf(named, row.body) : idlePose(0));
      rig.root.updateMatrixWorld(true);
      if (v.frame === "legs") {
        at.set(0, SHEET.drop, 0).applyMatrix4(rig.joints.hips.matrixWorld);
        stage.frame(at, SHEET.legs, ISO_DIRECTION, 5);
      } else if (v.frame === "torso") {
        at.set(0, SHEET.lift, 0).applyMatrix4(rig.joints.chest.matrixWorld);
        stage.frame(at, SHEET.torso, ISO_DIRECTION, 5);
      } else if (v.frame === "head") {
        at.set(0, SHEET.crown, 0).applyMatrix4(rig.joints.head.matrixWorld);
        stage.frame(at, SHEET.head, ISO_DIRECTION, 5);
      } else {
        span.setFromObject(rig.root).getCenter(at);
        stage.frame(at, v.frame === "house" ? SHEET.house : SHEET.body, ISO_DIRECTION, 6);
      }
      stage.renderer.render(stage.scene, stage.camera);
      g.fillStyle = r % 2 ? "#1b1f33" : "#20253b";
      g.fillRect(gutter + c * cell, SHEET.title + SHEET.label + r * cell, cell, cell);
      g.drawImage(stage.renderer.domElement, gutter + c * cell, SHEET.title + SHEET.label + r * cell, cell, cell);
    });
    stage.scene.remove(rig.root);
  });
  document.title = "ready";
}

function main(): void {
  const q = new URLSearchParams(location.search);
  if (q.get("lineup")) return lineup(q, JSON.parse(q.get("lineup")!));
  const body = bodyFor(q.get("body") ?? "female");
  const dressed = { ...SERVED[body], ...(q.get("look") ? (JSON.parse(q.get("look")!) as Partial<Look>) : {}) } as Look;
  const outfit = outfitOf(dressed, body);
  const build = BUILDS.find((b) => b === (q.get("build") ?? dressed.build)) ?? ("medium" as Build);
  const torso = q.get("frame") === "torso";
  const legs = q.get("frame") === "legs";
  const title = q.get("title") ?? body;
  const only = q.get("poses")?.split(",") ?? null;
  const cell = Number(q.get("cell") ?? SHEET.cell);
  const at_ = (q.get("at")?.split(",") ?? []).map((a) => {
    const [move, t] = a.split("@");
    return { name: a, move, pick: Number(t) as Pick };
  });
  const poses = [...SHEET.poses.filter((p) => !only || only.includes(p.name)), ...at_];
  const cellCanvas = document.getElementById("cell") as HTMLCanvasElement;
  cellCanvas.style.width = `${cell}px`;
  cellCanvas.style.height = `${cell}px`;
  const stage = buildStage(cellCanvas, "high");
  stage.renderer.setPixelRatio(1);
  stage.resize();
  const rig = buildRig({ body, outfit, build });
  stage.scene.add(rig.root);
  const views = [...SHEET.yaws.map((y) => ({ name: `yaw ${y}°`, yaw: y, dir: ISO_DIRECTION })), { name: "low", yaw: SHEET.lowYaw, dir: SHEET.low }];
  const sheet = document.getElementById("sheet") as HTMLCanvasElement;
  sheet.width = SHEET.gutter + views.length * cell;
  sheet.height = SHEET.title + SHEET.label + poses.length * cell;
  const g = sheet.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = RENDER.backdrop[1];
  g.fillRect(0, 0, sheet.width, sheet.height);
  g.fillStyle = "#e6e8f0";
  g.font = "bold 18px system-ui, sans-serif";
  g.fillText(title, 10, 24);
  g.font = "13px system-ui, sans-serif";
  views.forEach((v, i) => g.fillText(v.name, SHEET.gutter + i * cell + 8, SHEET.title + 13));
  const at = new THREE.Vector3();
  const span = new THREE.Box3();
  poses.forEach((p, r) => {
    const pose = poseOf(p, body);
    g.fillStyle = "#e6e8f0";
    g.fillText(p.name, 10, SHEET.title + SHEET.label + r * cell + cell / 2);
    views.forEach((v, c) => {
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, Math.PI / 4 + v.yaw * DEG, 0);
      applyPose(rig, pose);
      rig.root.updateMatrixWorld(true);
      if (legs) {
        at.set(0, SHEET.drop, 0).applyMatrix4(rig.joints.hips.matrixWorld);
        stage.frame(at, Number(q.get("size") ?? SHEET.legs), v.dir, 5);
      } else if (torso) {
        at.set(0, SHEET.lift, 0).applyMatrix4(rig.joints.chest.matrixWorld);
        stage.frame(at, Number(q.get("size") ?? SHEET.torso), v.dir, 5);
      } else {
        span.setFromObject(rig.root).getCenter(at);
        stage.frame(at, Number(q.get("size") ?? SHEET.body), v.dir, 6);
      }
      stage.renderer.render(stage.scene, stage.camera);
      g.fillStyle = r % 2 ? "#1b1f33" : "#20253b";
      g.fillRect(SHEET.gutter + c * cell, SHEET.title + SHEET.label + r * cell, cell, cell);
      g.drawImage(stage.renderer.domElement, SHEET.gutter + c * cell, SHEET.title + SHEET.label + r * cell, cell, cell);
    });
  });
  document.title = "ready";
}

void loadMoves().then(main);
