import type { Box } from "../house";

// The first-person body's motion as plain maths (owner/first-person.ts drives it): which key does what, how the
// velocity eases to what the keys ask, how the wheel turns into a look, and how the body slides along what it bumps.
// Kept free of the scene so the tests can drive it at any frame rate.

export type Action = "fwd" | "back" | "left" | "right" | "turnL" | "turnR" | "up" | "down";

// By the key's place on the keyboard (`KeyboardEvent.code`), so W A S D sit under the same fingers on a Turkish Q,
// a Turkish F or any other layout. A synthetic or odd event without a code falls back to the printed letter.
export const ACTION_CODES: Record<string, Action> = { KeyW: "fwd", KeyS: "back", KeyA: "left", KeyD: "right", KeyQ: "turnL", KeyE: "turnR", KeyR: "up", KeyC: "down" };
const ACTION_KEYS: Record<string, Action> = { w: "fwd", s: "back", a: "left", d: "right", q: "turnL", e: "turnR", r: "up", c: "down" };

export function actionOf(e: Pick<KeyboardEvent, "code" | "key">): Action | null {
  if (e.code && e.code !== "Unidentified") return ACTION_CODES[e.code] ?? null;
  return ACTION_KEYS[(e.key ?? "").toLowerCase()] ?? null;
}

export function isShift(e: Pick<KeyboardEvent, "code" | "key">): boolean {
  return e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift";
}

// A panel dialog, alert, open menu or lightbox (the panel's MODALS, panel/controller.ts): keys there are its own.
export const MODAL_SELECTOR = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [data-lightbox]';

/// One step of `v` toward `goal` at rate `k` (per second) over `dt`, exactly (the same at any frame rate for a
/// steady goal): the new value and the distance covered on the way (its integral over the step).
export function approach(v: number, goal: number, k: number, dt: number): { v: number; d: number } {
  if (dt <= 0) return { v, d: 0 };
  const e = Math.exp(-k * dt);
  return { v: goal + (v - goal) * e, d: goal * dt + ((v - goal) * (1 - e)) / k };
}

// Pixels per wheel line and page (WheelEvent.deltaMode 1 and 2), so a mouse notch reads about the same in every
// engine (a notch is about 100 px, or 3 lines), and the most one event may move (a fast-spun or accelerated wheel).
export const WHEEL = { line: 100 / 3, page: 800, max: 120 };

export function wheelPixels(e: Pick<WheelEvent, "deltaY" | "deltaMode">): number {
  const px = e.deltaY * (e.deltaMode === 1 ? WHEEL.line : e.deltaMode === 2 ? WHEEL.page : 1);
  return Number.isFinite(px) ? Math.max(-WHEEL.max, Math.min(WHEEL.max, px)) : 0;
}

export type Body = { x: number; y: number };

// One thing the body cannot come nearer to than `r` (its centre to the box), and what it is (owner/solids.ts).
export type Blocker = { box: Box; r: number; kind: "wall" | "item" | "decor" };

export type Solid = {
  // What stops the body near it (walls at the full body radius, furniture a little nearer: owner/solids.ts), and what
  // only nudges it aside while it stands in it (small decor).
  hard: readonly Blocker[];
  soft: readonly Blocker[];
  // Whether a centre may stand here at all (the house's site or the station's floor).
  inBounds(x: number, y: number): boolean;
  // The other bodies, and the nearest their centre and this one may come.
  others: readonly Body[];
  reach: number;
};

// The longest a single move step may be (metres): well under the smallest stopping radius, so nothing thinner than
// the body can be stepped over, whatever the speed or the frame's length.
export const SUBSTEP = 0.08;
const ITER = 4;
const EPS = 1e-9;

/// The nearest point of `b` to (x, y) and the way out of it: the unit normal from the box to the point and the
/// distance (negative, with the shortest way out, when the point is inside).
function boxNormal(x: number, y: number, b: Box): { d: number; nx: number; ny: number } {
  const cx = Math.max(b[0], Math.min(b[2], x));
  const cy = Math.max(b[1], Math.min(b[3], y));
  const dx = x - cx;
  const dy = y - cy;
  const d = Math.hypot(dx, dy);
  if (d > EPS) return { d, nx: dx / d, ny: dy / d };
  const exits = [
    { e: x - b[0], nx: -1, ny: 0 },
    { e: b[2] - x, nx: 1, ny: 0 },
    { e: y - b[1], nx: 0, ny: -1 },
    { e: b[3] - y, nx: 0, ny: 1 },
  ].sort((p, q) => p.e - q.e)[0];
  return { d: -exits.e, nx: exits.nx, ny: exits.ny };
}

function distanceTo(x: number, y: number, b: Box): number {
  return boxNormal(x, y, b).d;
}

/// Pushes `p` out until no blocker is nearer than `floorBox[i]` and no body nearer than `floorBody[j]`; false when
/// it could not (a corner too tight to resolve).
function settle(p: Body, s: Solid, floorBox: readonly number[], floorBody: readonly number[]): boolean {
  for (let it = 0; it < ITER; it++) {
    let clean = true;
    s.others.forEach((o, j) => {
      const dx = p.x - o.x;
      const dy = p.y - o.y;
      const d = Math.hypot(dx, dy);
      const want = floorBody[j];
      if (d >= want - EPS || d < EPS) return;
      clean = false;
      p.x += (dx / d) * (want - d);
      p.y += (dy / d) * (want - d);
    });
    s.hard.forEach((h, i) => {
      const n = boxNormal(p.x, p.y, h.box);
      const want = floorBox[i];
      if (n.d >= want - EPS) return;
      clean = false;
      p.x += n.nx * (want - n.d);
      p.y += n.ny * (want - n.d);
    });
    if (clean) return true;
  }
  return s.hard.every((h, i) => distanceTo(p.x, p.y, h.box) >= floorBox[i] - 1e-6) && s.others.every((o, j) => Math.hypot(p.x - o.x, p.y - o.y) >= floorBody[j] - 1e-6);
}

/// How near each blocker and body may come from here: its full radius (or reach), or where it already is when it
/// is already nearer (a body walked into this one, the station's blockers loaded around it): a move never goes
/// deeper, and `ease` takes it out.
function floors(p: Body, s: Solid): { box: number[]; body: number[] } {
  return {
    box: s.hard.map((h) => Math.min(h.r, distanceTo(p.x, p.y, h.box))),
    body: s.others.map((o) => Math.min(s.reach, Math.hypot(p.x - o.x, p.y - o.y))),
  };
}

/// The outward normals of what `p` touches (within a millimetre of how near it may come).
function touching(p: Body, s: Solid, f: { box: number[]; body: number[] }): { nx: number; ny: number }[] {
  const out: { nx: number; ny: number }[] = [];
  s.hard.forEach((h, i) => {
    const n = boxNormal(p.x, p.y, h.box);
    if (n.d <= f.box[i] + 1e-3) out.push({ nx: n.nx, ny: n.ny });
  });
  s.others.forEach((o, j) => {
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const d = Math.hypot(dx, dy);
    if (d > EPS && d <= f.body[j] + 1e-3) out.push({ nx: dx / d, ny: dy / d });
  });
  return out;
}

/// Moves `from` by (dx, dy), sliding along every wall, piece of furniture and body it meets instead of stopping: in
/// steps of at most SUBSTEP, each pushed back out along the surface's normal (so a glancing bump keeps the along-wall
/// part of the move, and a rounded corner or a door jamb turns the body into the opening). A step that would leave
/// the walkable floor keeps only its part along the edge.
export function slide(from: Body, dx: number, dy: number, s: Solid): Body {
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return { x: from.x, y: from.y };
  const n = Math.max(1, Math.ceil(len / SUBSTEP));
  const sx = dx / n;
  const sy = dy / n;
  const p = { x: from.x, y: from.y };
  for (let i = 0; i < n; i++) {
    const f = floors(p, s);
    // Against what it already touches, the step keeps only its part along the surface (so a slide is never faster
    // than the step, round a corner included); the settle below only mends the curve.
    let [ax, ay] = [sx, sy];
    for (let pass = 0; pass < 2; pass++)
      for (const c of touching(p, s, f)) {
        const into = ax * c.nx + ay * c.ny;
        if (into < 0) {
          ax -= into * c.nx;
          ay -= into * c.ny;
        }
      }
    const tries: [number, number][] = [
      [ax, ay],
      [sx, sy],
      [sx, 0],
      [0, sy],
    ];
    let moved = false;
    for (const [tx, ty] of tries) {
      if (tx === 0 && ty === 0) continue;
      const q = { x: p.x + tx, y: p.y + ty };
      if (!settle(q, s, f.box, f.body) || !s.inBounds(q.x, q.y)) continue;
      // A move longer than the step itself would be a jolt (or a jump through something): not taken.
      if (Math.hypot(q.x - p.x, q.y - p.y) > Math.hypot(sx, sy) * 1.05 + 1e-6) continue;
      p.x = q.x;
      p.y = q.y;
      moved = true;
      break;
    }
    if (!moved) break;
  }
  return p;
}

/// Eases the body out of anything nearer than it may be: a body that walked into it, a blocker that appeared around
/// it, a small piece of decor it walked into. At most `rate` metres per second, so it is nudged aside rather than
/// snapped, and never into a wall (the nudge itself slides). Decor the body walks into (`heading`, the way it moves)
/// nudges it around, to the side only (never back against the way it goes, never on ahead): a plant pot in the way
/// is passed, not a wall.
export function ease(from: Body, s: Solid, rate: number, dt: number, heading: Body | null = null): Body {
  const max = rate * dt;
  let px = 0;
  let py = 0;
  for (const o of s.others) {
    const dx = from.x - o.x;
    const dy = from.y - o.y;
    const d = Math.hypot(dx, dy);
    if (d >= s.reach) continue;
    const [ux, uy] = d > EPS ? [dx / d, dy / d] : [1, 0];
    px += ux * (s.reach - d);
    py += uy * (s.reach - d);
  }
  for (const h of s.hard) {
    const n = boxNormal(from.x, from.y, h.box);
    if (n.d >= h.r) continue;
    px += n.nx * (h.r - n.d);
    py += n.ny * (h.r - n.d);
  }
  const hl = heading ? Math.hypot(heading.x, heading.y) : 0;
  for (const h of s.soft) {
    const n = boxNormal(from.x, from.y, h.box);
    if (n.d >= h.r) continue;
    let nx = n.nx;
    let ny = n.ny;
    if (hl > EPS) {
      const hx = heading!.x / hl;
      const hy = heading!.y / hl;
      const along = nx * hx + ny * hy;
      {
        // Only the part across the way it goes (never back against it, never a push ahead that would outrun the
        // walk); head on, the side its centre already leans to (or the left).
        nx -= along * hx;
        ny -= along * hy;
        let m = Math.hypot(nx, ny);
        if (m < 0.2) {
          const cx = (h.box[0] + h.box[2]) / 2;
          const cy = (h.box[1] + h.box[3]) / 2;
          const side = (from.x - cx) * -hy + (from.y - cy) * hx >= 0 ? 1 : -1;
          nx = -hy * side;
          ny = hx * side;
          m = 1;
        }
        nx /= m;
        ny /= m;
      }
    }
    px += nx * (h.r - Math.max(0, n.d));
    py += ny * (h.r - Math.max(0, n.d));
  }
  const need = Math.hypot(px, py);
  if (need < 1e-6) return { x: from.x, y: from.y };
  const k = Math.min(1, max / need);
  return slide(from, px * k, py * k, s);
}

/// Whether a centre here touches nothing: in bounds, no blocker (hard or soft) nearer than its radius and no body
/// nearer than reach.
export function clear(p: Body, s: Solid): boolean {
  return s.inBounds(p.x, p.y) && [...s.hard, ...s.soft].every((h) => distanceTo(p.x, p.y, h.box) >= h.r - 1e-6) && s.others.every((o) => Math.hypot(p.x - o.x, p.y - o.y) >= s.reach - 1e-6);
}

/// The blockers that could touch a body at `p` moving up to `span` metres this frame.
export function near(list: readonly Blocker[], p: Body, span: number): Blocker[] {
  const out: Blocker[] = [];
  for (const h of list) {
    const m = span + h.r;
    if (h.box[0] - m <= p.x && p.x <= h.box[2] + m && h.box[1] - m <= p.y && p.y <= h.box[3] + m) out.push(h);
  }
  return out;
}
