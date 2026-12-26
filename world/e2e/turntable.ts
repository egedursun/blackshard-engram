import * as THREE from "three";
import { Actor } from "../src/anim/actor";
import { IN_PLACE } from "../src/anim/ekb";
import { fitBody, fitFor } from "../src/anim/fit";
import { clonePose } from "../src/anim/frame";
import { move } from "../src/anim/kits";
import { loadMoves } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { applyPose, idlePose, type Pose } from "../src/character/pose";
import { buildRig } from "../src/character/rig";
import {
  BUILDS,
  OUTFITS,
  PROPORTIONS,
  SERVED,
  bodyFor,
  outfitOf,
  type Build,
  type HairStyle,
} from "../src/character/outfit";
import type { Look } from "../src/protocol";
import { ISO_DIRECTION, buildStage } from "../src/scene/stage";
import { RENDER } from "../src/scene/theme";

export const TURNTABLE = {
  cell: 220,
  label: 18,
  gutter: 96,
  title: 34,
  frame: 0.6,
  body: 2.1,
  torso: 1.0,
  fps: 30,
  yaws: [0, 45, 90, 135, 180, 225, 270, 315],
  top: new THREE.Vector3(0.06, 1, 0.06).normalize(),
  low: new THREE.Vector3(1, -0.32, 1).normalize(),
  lowYaw: 180,
  poses: [
    { name: "stand", move: null, pick: "rest" },
    { name: "sit", move: "lounge", pick: "down" },
    { name: "read", move: "read", pick: "down" },
    { name: "bow", move: "brush", pick: "down" },
    { name: "desk", move: "artifact_create.typewriter", pick: "down" },
    { name: "drink", move: "wine", pick: "up" },
  ] as { name: string; move: string | null; pick: "rest" | "down" | "up" }[],
};

const DEG = Math.PI / 180;

function tilt(p: Pose): number {
  const j = p.joints;
  return j.hips[0] + j.spine[0] + j.chest[0] + j.neck[0] + j.head[0];
}

function sample(
  id: string,
  pick: "down" | "up" | number,
  body: "male" | "female",
  build: Build,
): Pose {
  const m = move(id);
  const inPlace = m.item === null || m.item === IN_PLACE;
  const s = inPlace ? null : copiesOf(m.item as string)[0];
  const start = s
    ? m.startAt
      ? m.startAt(s)
      : { x: s.stand.x, y: s.stand.y, heading: s.look }
    : { x: 0, y: 0, heading: 0 };
  const actor = new Actor({ start, body, build });
  actor.push({
    type: "animation_start",
    start: 0,
    animation: m.id,
    item: s ? s.id : null,
  });
  if (typeof pick === "number") return actor.at(m.enter + pick).pose;
  let best: Pose | null = null;
  let score = -Infinity;
  for (let t = m.enter; t <= m.enter + m.loop; t += 1 / TURNTABLE.fps) {
    const af = actor.at(t);
    if (af.phase !== "loop") continue;
    const v =
      pick === "down"
        ? tilt(af.pose)
        : -(af.pose.joints.neck[0] + af.pose.joints.head[0]);
    if (v > score) {
      score = v;
      best = af.pose;
    }
  }
  return best ?? idlePose(0);
}

function main(): void {
  const q = new URLSearchParams(location.search);
  const body = bodyFor(q.get("body") ?? "female");
  const dressed = q.get("look")
    ? ({
        ...SERVED[body],
        ...(JSON.parse(q.get("look")!) as Partial<Look>),
      } as Look)
    : null;
  const base = dressed ? outfitOf(dressed, body) : OUTFITS[body];
  const style = (q.get("style") ?? base.hair.style) as HairStyle;
  const build =
    BUILDS.find((b) => b === (q.get("build") ?? dressed?.build)) ??
    ("medium" as Build);
  const whole = q.get("frame") === "body";
  const tag = q.get("tag") ?? "";
  const title = q.get("title") ?? `${style} hair on the ${body} head`;
  const only = q.get("poses")?.split(",") ?? null;
  const extra = (q.get("extra") ? JSON.parse(q.get("extra")!) : []) as {
    name: string;
    move: string;
    pick: "down" | "up" | number;
  }[];
  const T = {
    ...TURNTABLE,
    cell: Number(q.get("cell") ?? TURNTABLE.cell),
    poses: [...TURNTABLE.poses, ...extra].filter(
      (p) => !only || only.includes(p.name),
    ),
  };
  const cellCanvas = document.getElementById("cell") as HTMLCanvasElement;
  cellCanvas.style.width = `${T.cell}px`;
  cellCanvas.style.height = `${T.cell}px`;
  const stage = buildStage(cellCanvas, "high");
  stage.renderer.setPixelRatio(1);
  stage.resize();
  const outfit = { ...base, hair: { ...base.hair, style } };
  const rig = buildRig({ body, outfit, build });
  stage.scene.add(rig.root);
  const views = [
    ...T.yaws.map((y) => ({ name: `${y}°`, yaw: y, dir: ISO_DIRECTION })),
    { name: "top", yaw: 0, dir: T.top },
    { name: "low", yaw: T.lowYaw, dir: T.low },
  ];
  const sheet = document.getElementById("sheet") as HTMLCanvasElement;
  sheet.width = T.gutter + views.length * T.cell;
  sheet.height = T.title + T.label + T.poses.length * T.cell;
  const g = sheet.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = RENDER.backdrop[1];
  g.fillRect(0, 0, sheet.width, sheet.height);
  g.fillStyle = "#e6e8f0";
  g.font = "bold 18px system-ui, sans-serif";
  g.fillText(`${title}${tag ? ` · ${tag}` : ""}`, 10, 24);
  g.font = "13px system-ui, sans-serif";
  views.forEach((v, i) =>
    g.fillText(
      v.name === "top" || v.name === "low" ? v.name : `yaw ${v.name}`,
      T.gutter + i * T.cell + 8,
      T.title + 13,
    ),
  );
  const H = PROPORTIONS[body].head;
  const head = new THREE.Vector3();
  const span = new THREE.Box3();
  T.poses.forEach((p, r) => {
    const fit = fitFor(body, build);
    const rest = clonePose(idlePose(0));
    if (fit) fitBody(rest, fit, {});
    const pose = p.move
      ? sample(p.move, p.pick as "down" | "up" | number, body, build)
      : rest;
    g.fillStyle = "#e6e8f0";
    g.fillText(p.name, 10, T.title + T.label + r * T.cell + T.cell / 2);
    views.forEach((v, c) => {
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, Math.PI / 4 + v.yaw * DEG, 0);
      applyPose(rig, pose);
      rig.root.updateMatrixWorld(true);
      head.set(0, H.y, H.z).applyMatrix4(rig.joints.head.matrixWorld);
      if (q.get("frame") === "torso") {
        head.set(0, 0, 0).applyMatrix4(rig.joints.spine.matrixWorld);
        stage.frame(head, Number(q.get("size") ?? T.torso), v.dir, 6);
      } else if (whole) {
        span.setFromObject(rig.root).getCenter(head);
        stage.frame(head, Number(q.get("size") ?? T.body), v.dir, 6);
      } else stage.frame(head, T.frame, v.dir, 4);
      stage.renderer.render(stage.scene, stage.camera);
      g.fillStyle = r % 2 ? "#1b1f33" : "#20253b";
      g.fillRect(
        T.gutter + c * T.cell,
        T.title + T.label + r * T.cell,
        T.cell,
        T.cell,
      );
      g.drawImage(
        stage.renderer.domElement,
        T.gutter + c * T.cell,
        T.title + T.label + r * T.cell,
        T.cell,
        T.cell,
      );
    });
  });
  document.title = "ready";
}

void loadMoves().then(main);
