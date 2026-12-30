import type { Skeleton } from "../anim/ik";

// A venue robot as drawn this frame (VenueLayer.roots): its root, and its solved rig for the pose and sole checks.
export type DrawnRoot = { id: string; x: number; y: number; heading?: number; rootY?: number; skeleton?: Skeleton; planted?: boolean };

// The drawn root of a solved frame.
export function drawnRoot(id: string, s: { x: number; y: number; heading: number; rootY: number; skeleton: Skeleton }, planted = false): DrawnRoot {
  return { id, x: s.x, y: s.y, heading: s.heading, rootY: s.rootY, skeleton: s.skeleton, planted };
}
