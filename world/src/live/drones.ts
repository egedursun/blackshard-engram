import type { DronesView, ServerEnvelope } from "../protocol";

export function dronesIn(env: ServerEnvelope): DronesView | null {
  const e = env.event;
  if (e.type === "snapshot") return e.drones ?? null;
  if (e.type !== "drones") return null;
  return { drones: e.drones };
}
