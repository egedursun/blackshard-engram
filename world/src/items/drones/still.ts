import type { DroneFlight } from "../../protocol/DroneFlight";
import type { DroneMission } from "../../protocol/DroneMission";
import type { DroneWorkKind } from "../../protocol/DroneWorkKind";
import type { DronesView } from "../../protocol/DronesView";
import { DRONES, docked, type P3 } from "./flight";

export const STILL = { end: 1e13, at: 1000, greetNear: 1.1, face: 1.6 };

export const SCENES = ["dock", "mist", "scan", "holo", "greet"] as const;

export type Scene = (typeof SCENES)[number];

function nearest(at: [number, number]): number {
  let best = 0;
  DRONES.docks.forEach((d, k) => {
    const b = DRONES.docks[best];
    if (Math.hypot(d[0] - at[0], d[1] - at[1]) < Math.hypot(b[0] - at[0], b[1] - at[1])) best = k;
  });
  return best;
}

function hover(mission: DroneMission, kind: DroneWorkKind, room: string, target: string, at: P3, aim: P3): DroneFlight {
  return { mission, room, target, points: [at, at], times: [0, STILL.end], works: [{ kind, start: 0, end: STILL.end, aim }] };
}

function atItem(id: string, mission: DroneMission): { k: number; flight: DroneFlight } | null {
  const stop = DRONES.stops.find((s) => s.item === id);
  if (!stop) return null;
  return { k: nearest([stop.at[0], stop.at[1]]), flight: hover(mission, stop.work, stop.room, id, stop.at, stop.aim) };
}

export function dronesParam(search: string): DronesView | null {
  const q = new URLSearchParams(search);
  const scene = q.get("drones") as Scene | null;
  if (!scene || !SCENES.includes(scene)) return null;
  const view = docked();
  view.drones.forEach((d) => (d.docked_at = STILL.at - DRONES.charge_ms / 2));
  let picked: { k: number; flight: DroneFlight } | null = null;
  if (scene === "mist") picked = atItem(q.get("item") ?? "plant_bed_3", "mist");
  else if (scene === "scan") picked = atItem(q.get("item") ?? "aquarium_1", "check");
  else if (scene === "holo") picked = atItem(q.get("item") ?? "control_console_1", "inspect");
  else if (scene === "greet") {
    const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(q.get("actor") ?? "");
    if (m) {
      const e: [number, number] = [Number(m[1]), Number(m[2])];
      const h = -Math.PI / 4;
      const at: P3 = [e[0] + Math.cos(h) * STILL.greetNear, e[1] + Math.sin(h) * STILL.greetNear, DRONES.greet_z];
      picked = { k: nearest(e), flight: hover("greet", "wave", "", "agent", at, [e[0], e[1], STILL.face]) };
    }
  }
  if (picked) view.drones[picked.k].flight = picked.flight;
  return view;
}
