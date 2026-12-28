export const STAGE_WALK_MMS = 2000;

export const PACED_SPEEDS = [500, 2000, 4800];

export type WalkSpec = { easeMm: number; minMs: number; grainMs: number };

export function walkMs(spec: WalkSpec, walkMms: number | null | undefined): number {
  const v = Math.max(1, Math.round(walkMms ?? STAGE_WALK_MMS));
  return Math.max(spec.minMs, Math.ceil((spec.easeMm * 1000) / (v * spec.grainMs)) * spec.grainMs);
}

export function paceOf(walkMms: number | null | undefined): number {
  return Math.max(1, Math.round(walkMms ?? STAGE_WALK_MMS));
}
