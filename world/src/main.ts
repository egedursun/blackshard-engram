import * as THREE from "three";
import { evaluate } from "./anim/sequence";
import { applyPose, poseFor } from "./character/pose";
import { buildRig } from "./character/rig";
import { buildTypewriter } from "./items/typewriter";
import { forwardOf, rightOf, room, typewriter, typewriters } from "./layout";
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
const copies = typewriters.map((t) => ({ item: t, view: buildTypewriter(t, t.id === typewriter.id) }));
for (const c of copies) {
  stage.scene.add(c.view.group, c.view.chair);
  if (c.item.id !== typewriter.id) {
    c.view.update(null);
    if (opts.view === "side") c.view.group.visible = c.view.chair.visible = false;
  }
}
const active = copies.find((c) => c.item.id === typewriter.id)!.view;
const rig = buildRig();
stage.scene.add(rig.root);

const hud = document.getElementById("hud");
if (hud) hud.hidden = !opts.hud;

const roomCenter = new THREE.Vector3(room.x + room.w / 2 - 0.6, 1.0, room.y + room.d / 2 - 0.6);
const fwd = forwardOf(typewriter.pose_look);
const right = rightOf(typewriter.pose_look);
const deskTarget = new THREE.Vector3(typewriter.pose.x + 0.1, 0.75, typewriter.pose.y - 0.05);
const closeTarget = new THREE.Vector3(typewriter.pose.x + fwd.x * 0.36 + 0.02, 0.84, typewriter.pose.y + fwd.y * 0.36);
const seatTarget = new THREE.Vector3(typewriter.pose.x + fwd.x * 0.2, 0.75, typewriter.pose.y + fwd.y * 0.2);
const parkedItem = typewriters
  .filter((t) => t.id !== typewriter.id)
  .reduce((a, b) => (Math.hypot(b.pose.x - typewriter.pose.x, b.pose.y - typewriter.pose.y) < Math.hypot(a.pose.x - typewriter.pose.x, a.pose.y - typewriter.pose.y) ? b : a));
const parkedTarget = new THREE.Vector3(parkedItem.pose.x + 0.25, 0.6, parkedItem.pose.y - 0.35);
const behindDir = new THREE.Vector3(-fwd.x, 0.42, -fwd.y).normalize();
const sideDir = new THREE.Vector3(right.x, 0.12, right.y).normalize();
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
  active.update(state);
  roomScene.update(opts.reducedMotion ? 0 : time);

  if (opts.view === "close") stage.frame(closeTarget, CLOSE_VIEW_HEIGHT);
  else if (opts.view === "behind") stage.frame(seatTarget, CLOSE_VIEW_HEIGHT, behindDir, 2.4);
  else if (opts.view === "side") stage.frame(seatTarget, CLOSE_VIEW_HEIGHT, sideDir, 1.15);
  else if (opts.view === "follow") stage.frame(charPos.set(state.x, 0.85, state.y), CLOSE_VIEW_HEIGHT);
  else if (opts.view === "desk") stage.frame(deskTarget, DESK_VIEW_HEIGHT);
  else if (opts.view === "parked") stage.frame(parkedTarget, CLOSE_VIEW_HEIGHT + 0.4);
  else if (opts.reducedMotion) stage.frame(roomCenter, ROOM_VIEW_HEIGHT);
  else {
    charPos.set(state.x, 0.6, state.y);
    target.copy(roomCenter).lerp(charPos, 0.1);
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
