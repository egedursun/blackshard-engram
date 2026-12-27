import * as THREE from "three";
import { BOW_PHYSICS as P } from "./rules";

export type Air = { cross: number; head: number };

export function speedOf(draw: number): number {
  const d = Math.max(P.drawMin, Math.min(1, Math.max(0, draw)));
  return (P.speed * (d - P.brace)) / (1 - P.brace);
}

function drag(speed: number, head: number): number {
  const k = 1 + head / speed;
  return P.drag * k * k;
}

export function flightIn(speed: number, head: number): number {
  const k = drag(speed, head);
  return (Math.exp(k * P.distance) - 1) / (k * speed);
}

function dropM(speed: number, head: number): number {
  const t = flightIn(speed, head);
  return 0.5 * P.gravity * t * t;
}

export function lowCm(speed: number): number {
  return (dropM(speed, 0) - dropM(P.speed, 0)) * 100;
}

export function pushCm(speed: number, air: Air): [number, number] {
  const t = flightIn(speed, air.head);
  return [air.cross * (t - P.distance / speed) * 100, -(dropM(speed, air.head) - dropM(speed, 0)) * 100];
}

export function airOf(speed: number, from: number): Air {
  const a = (from * Math.PI) / 180;
  return { cross: -speed * Math.sin(a), head: speed * Math.cos(a) };
}

export type Plan = { from: THREE.Vector3; still: THREE.Vector3; to: THREE.Vector3; time: number; speed: number; head: number };

export function makePlan(): Plan {
  return { from: new THREE.Vector3(), still: new THREE.Vector3(), to: new THREE.Vector3(), time: flightIn(P.speed, 0), speed: P.speed, head: 0 };
}

function along(p: Plan, t: number): number {
  const c = drag(p.speed, p.head) * p.speed;
  return Math.log(1 + c * t) / Math.log(1 + c * p.time);
}

export function pointAt(out: THREE.Vector3, p: Plan, t: number): THREE.Vector3 {
  const T = p.time;
  const c = Math.max(0, Math.min(T, t));
  const u = along(p, c);
  const lag = T - P.distance / p.speed;
  const side = lag > 1e-9 ? (c - (P.distance * u) / p.speed) / lag : u;
  const k = c / T;
  const fall = k * k;
  out.x = p.from.x + (p.still.x - p.from.x) * u + (p.to.x - p.still.x) * side;
  out.z = p.from.z + (p.still.z - p.from.z) * u + (p.to.z - p.still.z) * fall;
  out.y = p.from.y + (p.still.y - p.from.y) * k + 0.5 * P.gravity * c * (T - c) + (p.to.y - p.still.y) * fall;
  return out;
}

const ahead = new THREE.Vector3();
const behind = new THREE.Vector3();

export function headingAt(out: THREE.Vector3, p: Plan, t: number): THREE.Vector3 {
  const h = Math.min(0.004, p.time / 200);
  const a = Math.max(0, t - h);
  const b = Math.min(p.time, t + h);
  pointAt(ahead, p, b);
  pointAt(behind, p, a);
  return out.copy(ahead).sub(behind).normalize();
}

export function apexOf(p: Plan): number {
  return (P.gravity * p.time * p.time) / 8;
}

export function clonePlan(p: Plan): Plan {
  return { from: p.from.clone(), still: p.still.clone(), to: p.to.clone(), time: p.time, speed: p.speed, head: p.head };
}

export function predict(aim: [number, number], power: number, air: Air): { speed: number; time: number; still: [number, number]; to: [number, number]; head: number } {
  const speed = speedOf(power);
  const low = lowCm(speed);
  const push = pushCm(speed, air);
  return { speed, time: flightIn(speed, air.head), still: [aim[0], aim[1] - low], to: [aim[0] + push[0], aim[1] - low + push[1]], head: air.head };
}
