import * as THREE from "three";
import type { ActorFrame } from "../anim/actor";
import { worldJoint } from "../anim/frame";
import { smooth } from "../anim/sequence";
import type { Vec3 } from "../character/pose";
import { fade, fxMat } from "./glow";
import { BRAND, CUES } from "../scene/theme";

export const CAPSULE = {
  arc: 0.32,
  arcPerMeter: 0.07,
  open: 0.7,
  hover: 0.16,
  spin: 9,
  blue: BRAND.cyan,
  green: CUES.done,
  radius: 0.055,
  minPx: 20,
  trail: 16,
  trailStep: 0.011,
  flight: 1.2,
  perMeter: 0.05,
  maxFlight: 1.6,
  via: 0.55,
};

export type Flight = { color: "blue" | "green"; from: string; to: string; start: number; duration: number; tube?: Vec3 | null };

export type FlightState = { visible: boolean; p: THREE.Vector3; open: number; spin: number; arrived: boolean };

export function flightSeconds(a: Vec3, b: Vec3): number {
  return Math.min(CAPSULE.maxFlight, CAPSULE.flight + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * CAPSULE.perMeter);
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
  const hand = handOf(frames, f.from);
  const head = headOf(frames, f.to);
  if (!hand || !head) return hidden;
  const tube = f.tube ? new THREE.Vector3(...f.tube) : null;
  const sender = f.color === "blue" && tube ? tube : hand;
  const target = head.clone().add(new THREE.Vector3(0, CAPSULE.hover, 0));
  if (dt >= f.duration) {
    const k = (dt - f.duration) / CAPSULE.open;
    return { visible: true, p: target, open: smooth(k), spin: dt * CAPSULE.spin, arrived: true };
  }
  const k = smooth(dt / f.duration);
  if (f.color === "green" && tube) {
    const mid = CAPSULE.via;
    const leg = k < mid ? arcPoint(hand, tube, k / mid) : arcPoint(tube, target, (k - mid) / (1 - mid));
    return { visible: true, p: leg, open: 0, spin: dt * CAPSULE.spin * 0.4, arrived: false };
  }
  return { visible: true, p: arcPoint(sender, target, k), open: 0, spin: dt * CAPSULE.spin * 0.4, arrived: false };
}

function arcPoint(a: THREE.Vector3, b: THREE.Vector3, k: number): THREE.Vector3 {
  const p = a.clone().lerp(b, k);
  p.y += Math.sin(k * Math.PI) * (CAPSULE.arc + a.distanceTo(b) * CAPSULE.arcPerMeter);
  return p;
}

type Pod = { group: THREE.Group; body: THREE.Group; left: THREE.Mesh; right: THREE.Mesh; band: THREE.Mesh; flash: THREE.Mesh; trail: THREE.Mesh[]; color: string };

export function warmCapsule(color: string): THREE.Group {
  const p = pod(color);
  p.group.traverse((o) => (o.visible = true));
  return p.group;
}

function pod(color: string): Pod {
  const group = new THREE.Group();
  group.name = "fx.capsule";
  const body = new THREE.Group();
  body.name = "fx.capsule.body";
  const shell = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 0.65, roughness: 0.3, metalness: 0 });
  const band = new THREE.MeshStandardMaterial({ color: BRAND.background, roughness: 0.4, metalness: 0.2 });
  const half = new THREE.CapsuleGeometry(CAPSULE.radius, CAPSULE.radius * 0.9, 6, 16);
  const left = new THREE.Mesh(half, shell);
  left.rotation.z = Math.PI / 2;
  left.name = "fx.capsule.shell";
  const right = new THREE.Mesh(half, shell);
  right.rotation.z = Math.PI / 2;
  right.name = "fx.capsule.shell";
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(CAPSULE.radius * 1.06, CAPSULE.radius * 1.06, CAPSULE.radius * 0.5, 20), band);
  ring.rotation.z = Math.PI / 2;
  ring.name = "fx.capsule.band";
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), fxMat(color, 2.4, 0.6));
  flash.name = "fx.capsule.flash";
  body.add(left, right, ring, flash);
  group.add(body);
  const dot = new THREE.CircleGeometry(CAPSULE.radius, 16);
  const trail = Array.from({ length: CAPSULE.trail }, (_, i) => {
    const m = new THREE.Mesh(dot, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, opacity: 0.7 * (1 - i / CAPSULE.trail) }));
    m.name = "fx.capsule.trail";
    m.userData.baseOpacity = m.material.opacity;
    m.renderOrder = 3;
    group.add(m);
    return m;
  });
  group.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
  return { group, body, left, right, band: ring, flash, trail, color };
}

export function capsuleSize(perPx: number): number {
  return Math.max(1, (CAPSULE.minPx * perPx) / (CAPSULE.radius * 4.4));
}

export function capsuleLayer(): { group: THREE.Group; update(list: Flight[], frames: Map<string, ActorFrame>, t: number): void; frame(view: { quaternion: THREE.Quaternion; perPx: number }): void } {
  const group = new THREE.Group();
  group.name = "capsules";
  const pods: Pod[] = [];
  let size = 1;
  const facing = new THREE.Quaternion();
  const scaled = () => {
    for (const p of pods) {
      p.body.scale.setScalar(size);
      p.trail.forEach((m, i) => {
        m.quaternion.copy(facing);
        m.scale.setScalar(size * (1 - (i / CAPSULE.trail) * 0.6));
      });
    }
  };
  return {
    group,
    update(list, frames, t) {
      list.forEach((f, i) => {
        const color = f.color === "blue" ? CAPSULE.blue : CAPSULE.green;
        if (!pods[i] || pods[i].color !== color) {
          if (pods[i]) group.remove(pods[i].group);
          pods[i] = pod(color);
          group.add(pods[i].group);
        }
        const s = flightAt(f, frames, t);
        const p = pods[i];
        p.group.visible = s.visible;
        if (!s.visible) return;
        p.body.position.copy(s.p);
        p.body.rotation.set(0, s.spin, 0.2);
        p.left.position.x = -CAPSULE.radius * 0.95 - 0.09 * s.open;
        p.right.position.x = CAPSULE.radius * 0.95 + 0.09 * s.open;
        p.flash.scale.setScalar(0.2 + 1.4 * s.open);
        fade(p.flash, s.arrived ? Math.sin(s.open * Math.PI) : 0);
        fade(p.left, 1 - smooth((s.open - 0.5) / 0.5));
        fade(p.right, 1 - smooth((s.open - 0.5) / 0.5));
        fade(p.band, 1 - smooth(s.open / 0.35));
        p.trail.forEach((m, k) => {
          const back = flightAt(f, frames, t - (k + 1) * CAPSULE.trailStep);
          const on = back.visible && !back.arrived && !s.arrived;
          m.visible = on;
          if (on) {
            m.position.copy(back.p);
            (m.material as THREE.MeshBasicMaterial).opacity = (m.userData.baseOpacity as number) * (1 - smooth((s.open - 0.1) / 0.4));
          }
        });
      });
      for (let i = list.length; i < pods.length; i++) pods[i].group.visible = false;
      scaled();
    },
    frame(view) {
      size = capsuleSize(view.perPx);
      facing.copy(view.quaternion);
      scaled();
    },
  };
}
