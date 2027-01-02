// What the eyes keep in view while the body does something at an item (DUNYAYA-GIRIS.md: the hands do the engram's
// move, and the person sees them do it): the props in the hands (the remote, the cue, the watering can, the brush,
// the pad) and what the move is about (the TV's screen, the canvas, the pour point, the aim line), the way a person
// frames them. The look the head gives is kept where it fits; it turns and tilts just enough to take every such point
// into the frame, and only when they cannot fit together (the screen ahead and the remote in the lap) does the view
// widen a little, as eyes take in more without moving. Plain maths on angles, so the tests can drive it.

export const FRAMING = {
  // The share of the frame's half-height and half-width a point may sit out to (the rest is a margin).
  margin: 0.72,
  // The widest the view gets (degrees, vertical).
  fovMax: 90,
  // Props nearer the eyes than this are at the face and not framed (a cup at the lips, a fork or a toothbrush at the
  // mouth, a bottle tipped up to drink).
  near: 0.4,
};

export type Angles = { yaw: number; pitch: number };

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/// The angles from the eyes at `eye` to `p` (the rig's heading convention: yaw 0 looks along +z).
export function anglesTo(eye: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }): Angles & { d: number } {
  const dx = p.x - eye.x;
  const dy = p.y - eye.y;
  const dz = p.z - eye.z;
  const across = Math.hypot(dx, dz);
  return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, across), d: Math.hypot(across, dy) };
}

/// The look (and the vertical field of view, degrees) that keeps the view's own centre and every point in frame,
/// moved as little as it can from `view`.
export function framed(view: Angles, points: readonly Angles[], fov: number, aspect: number): Angles & { fov: number } {
  if (!points.length) return { ...view, fov };
  const m = FRAMING.margin;
  const v = ((fov * Math.PI) / 180 / 2) * m;
  const h = Math.atan(Math.tan((fov * Math.PI) / 180 / 2) * aspect) * m;
  const fit = (centre: number, list: number[], half: number): { at: number; need: number } => {
    const lo = Math.min(centre, ...list);
    const hi = Math.max(centre, ...list);
    if (hi - lo <= 2 * half) return { at: Math.min(Math.max(centre, hi - half), lo + half), need: half };
    return { at: (lo + hi) / 2, need: (hi - lo) / 2 };
  };
  const p = fit(view.pitch, points.map((q) => q.pitch), v);
  const y = fit(0, points.map((q) => wrap(q.yaw - view.yaw)), h);
  // Wider only where the points cannot fit in the frame as it is.
  const fromV = p.need > v ? (2 * p.need * 180) / Math.PI / m : fov;
  const fromH = y.need > h ? (2 * Math.atan(Math.tan(y.need / m) / Math.max(0.2, aspect)) * 180) / Math.PI : fov;
  return { yaw: wrap(view.yaw + y.at), pitch: p.at, fov: Math.min(FRAMING.fovMax, Math.max(fov, fromV, fromH)) };
}
