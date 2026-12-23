import * as THREE from "three";
import type { ActorFrame } from "../anim/actor";
import { worldJoint } from "../anim/frame";
import { smooth } from "../anim/sequence";
import type { Vec3 } from "../character/pose";
import { fade, fxMat } from "./glow";
import { CUES } from "../scene/theme";
import { C } from "../items/kit";

export const CAPSULE = {
  arc: 0.55,
  arcPerMeter: 0.12,
  open: 0.7,
  hover: 0.38,
  spin: 9,
  blue: "#4aa8ff",
  green: CUES.done,
  speed: 6,
  minFlight: 0.6,
};

export type Flight = { color: "blue" | "green"; from: string; to: string; start: number; duration: number; tube?: Vec3 | null };

export type FlightState = { visible: boolean; p: THREE.Vector3; open: number; spin: number; arrived: boolean };

export function flightSeconds(a: Vec3, b: Vec3): number {
  return Math.max(CAPSULE.minFlight, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / CAPSULE.speed);
}

function headOf(frames: Map<string, ActorFrame>, name: string): THREE.Vector3 | null {
  const f = frames.get(name);
  return f ? worldJoint(f, "head", [0, 0.2, 0]) : null;
}

function handOf(frames: Map<string, ActorFrame>, name: string): THREE.Vector3 | null {
  const f = frames.get(name);
  return f ? worldJoint(f, "hand.R", [0, -0.07, 0.02]) : null;
}

export function flightAt(f: Flight, frames: Map<string, ActorFrame>, t: number): FlightState {
  const dt = t - f.start;
  const hidden: FlightState = { visible: false, p: new THREE.Vector3(), open: 0, spin: 0, arrived: false };
  if (dt < 0 || dt > f.duration + CAPSULE.open) return hidden;
  const sender = f.color === "green" ? handOf(frames, f.from) : f.tube ? new THREE.Vector3(...f.tube) : handOf(frames, f.from);
  const head = headOf(frames, f.to);
  if (!sender || !head) return hidden;
  const target = f.color === "blue" && f.tube ? handOf(frames, f.to) ?? head : f.tube && f.color === "green" ? new THREE.Vector3(...f.tube) : head.clone().add(new THREE.Vector3(0, CAPSULE.hover, 0));
  if (dt >= f.duration) {
    const k = (dt - f.duration) / CAPSULE.open;
    return { visible: true, p: target, open: smooth(k), spin: dt * CAPSULE.spin, arrived: true };
  }
  const k = smooth(dt / f.duration);
  const p = sender.clone().lerp(target, k);
  const dist = sender.distanceTo(target);
  p.y += Math.sin(k * Math.PI) * (CAPSULE.arc + dist * CAPSULE.arcPerMeter);
  return { visible: true, p, open: 0, spin: dt * CAPSULE.spin * 0.4, arrived: false };
}

type Pod = { group: THREE.Group; left: THREE.Mesh; right: THREE.Mesh; flash: THREE.Mesh };

function pod(color: string): Pod {
  const group = new THREE.Group();
  group.name = "fx.capsule";
  const shell = fxMat(color, 1.3);
  const band = new THREE.MeshStandardMaterial({ color: C.chrome, metalness: 0.8, roughness: 0.25 });
  const half = new THREE.CapsuleGeometry(0.04, 0.035, 6, 14);
  const left = new THREE.Mesh(half, shell);
  left.rotation.z = Math.PI / 2;
  left.position.x = -0.03;
  const right = new THREE.Mesh(half, shell);
  right.rotation.z = Math.PI / 2;
  right.position.x = 0.03;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.007, 10, 24), band);
  ring.rotation.y = Math.PI / 2;
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), fxMat(color, 2.4, 0.6));
  flash.name = "fx.capsule.flash";
  group.add(left, right, ring, flash);
  for (const m of [left, right, ring, flash]) m.castShadow = false;
  return { group, left, right, flash };
}

export function capsuleLayer(): { group: THREE.Group; update(list: Flight[], frames: Map<string, ActorFrame>, t: number): void } {
  const group = new THREE.Group();
  group.name = "capsules";
  const pods: Pod[] = [];
  return {
    group,
    update(list, frames, t) {
      list.forEach((f, i) => {
        if (!pods[i]) {
          pods[i] = pod(f.color === "blue" ? CAPSULE.blue : CAPSULE.green);
          group.add(pods[i].group);
        }
        const s = flightAt(f, frames, t);
        const p = pods[i];
        p.group.visible = s.visible;
        if (!s.visible) return;
        p.group.position.copy(s.p);
        p.group.rotation.set(0, s.spin, 0.2);
        p.left.position.x = -0.03 - 0.09 * s.open;
        p.right.position.x = 0.03 + 0.09 * s.open;
        p.flash.scale.setScalar(0.2 + 1.4 * s.open);
        fade(p.flash, s.arrived ? Math.sin(s.open * Math.PI) : 0);
        fade(p.left, 1 - smooth((s.open - 0.5) / 0.5));
        fade(p.right, 1 - smooth((s.open - 0.5) / 0.5));
      });
      for (let i = list.length; i < pods.length; i++) pods[i].group.visible = false;
    },
  };
}
