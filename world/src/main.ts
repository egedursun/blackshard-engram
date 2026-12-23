import * as THREE from "three";
import { evaluate } from "./anim/sequence";
import { applyPose, poseFor } from "./character/pose";
import { buildRig } from "./character/rig";
import { buildTypewriter } from "./items/typewriter";
import { room, typewriter } from "./layout";
import { buildRoom } from "./scene/room";
import { CLOSE_VIEW_HEIGHT, DESK_VIEW_HEIGHT, ROOM_VIEW_HEIGHT, buildStage } from "./scene/stage";
import { parseView } from "./view";
import { label } from "./hud";

declare global {
  interface Window {
    __world?: { ready: boolean; time: number; phase: string; frames: number };
  }
}

const canvas = document.getElementById("world") as HTMLCanvasElement;
const media = window.matchMedia("(prefers-reduced-motion: reduce)");
const opts = parseView(window.location.search, media.matches);
const stage = buildStage(canvas);
const roomScene = buildRoom();
stage.scene.add(roomScene.group);
const item = buildTypewriter(typewriter);
stage.scene.add(item.group);
const rig = buildRig();
stage.scene.add(rig.root);

const hud = document.getElementById("hud");
if (hud) hud.hidden = !opts.hud;

const roomCenter = new THREE.Vector3(room.w / 2 - 0.35, 1.0, room.d / 2 - 0.35);
const deskTarget = new THREE.Vector3(typewriter.pose.x + 0.1, 0.75, typewriter.pose.y - 0.05);
const closeTarget = new THREE.Vector3(typewriter.pose.x + 0.02, 0.84, typewriter.pose.y - 0.36);
const target = new THREE.Vector3();
const charPos = new THREE.Vector3();

window.addEventListener("resize", () => stage.resize());
stage.resize();

const startedAt = performance.now();
let frames = 0;

function render(): void {
  const time = opts.frozenAt ?? (performance.now() - startedAt) / 1000;
  const state = evaluate(time, { reducedMotion: opts.reducedMotion });
  rig.root.position.set(state.x, 0, state.y);
  rig.root.rotation.y = state.heading;
  applyPose(rig, poseFor(state));
  rig.setOpacity(state.opacity);
  item.update(state);
  roomScene.update(opts.reducedMotion ? 0 : time);

  if (opts.view === "close") {
    stage.frame(closeTarget, CLOSE_VIEW_HEIGHT);
  } else if (opts.view === "follow") {
    stage.frame(charPos.set(state.x, 0.85, state.y), CLOSE_VIEW_HEIGHT);
  } else if (opts.view === "desk") {
    stage.frame(deskTarget, DESK_VIEW_HEIGHT);
  } else if (opts.reducedMotion) {
    stage.frame(roomCenter, ROOM_VIEW_HEIGHT);
  } else {
    charPos.set(state.x, 0.6, state.y);
    target.copy(roomCenter).lerp(charPos, 0.12);
    stage.frame(target, ROOM_VIEW_HEIGHT);
  }
  if (hud) hud.textContent = label(state);
  stage.renderer.render(stage.scene, stage.camera);
  frames++;
  window.__world = { ready: true, time, phase: state.phase, frames };
  if (opts.frozenAt === null) requestAnimationFrame(render);
}

if (opts.frozenAt === null) requestAnimationFrame(render);
else {
  render();
  window.addEventListener("resize", render);
}
