import { house, roomBox, type Box } from "../house";
import type { BodyType } from "../character/outfit";
import type { Flight } from "../fx/capsule";
import { Actor } from "./actor";
import type { Seats } from "./kits/types";
import { IN_PLACE } from "./ekb";
import { hasMove, move } from "./moves";
import type { MoveDef, Spot } from "./kits/types";
import { copyId, spot } from "./spots";

export const IN_PLACE_SPOT = { x: roomBox("robot")[0] + 6.48, y: roomBox("robot")[1] + 4.5, heading: Math.PI / 4 };
export const IN_PLACE_FRAME = 1.3;

export const DEMO = {
  pad: 0.55,
  top: 2.1,
  loops: 3,
};

export type Cast = { name: string; actor: Actor };

export type Script = { cast: Cast[]; flights: Flight[]; focus: Box; top: number; length: number; label: string };

export function itemFor(m: MoveDef, copy: number, item: string | null): string | null {
  if (item) return item;
  if (m.item === null || m.item === IN_PLACE) return null;
  return copyId(m.item, copy);
}

export function focusOf(points: { x: number; y: number }[], box: Box | null, pad = DEMO.pad): Box {
  let b: Box = box ? [...box] : [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) b = [Math.min(b[0], p.x), Math.min(b[1], p.y), Math.max(b[2], p.x), Math.max(b[3], p.y)];
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
}

export type AnimDemo = { id: string; copy?: number; item?: string | null; stop?: number | null; cut?: boolean; at?: string | null; robot?: boolean; partner?: boolean; body?: BodyType; seats?: Seats | null; book?: string | null; track?: string | null; dish?: string | null };

export function animScript(d: AnimDemo): Script {
  const m = move(d.id);
  const itemId = itemFor(m, d.copy ?? 0, d.item ?? null);
  const s: Spot | null = itemId ? spot(itemId) : null;
  const anchor = s ?? (d.at ? spot(d.at) : null);
  const start = s && m.startAt ? m.startAt(s) : s ? { x: s.stand.x, y: s.stand.y, heading: s.look } : anchor ? { x: anchor.stand.x, y: anchor.stand.y, heading: anchor.look } : IN_PLACE_SPOT;
  const actor = new Actor({ start, robot: m.group === "robot" || !!d.robot, body: d.body });
  actor.push({ type: "animation_start", start: 0, animation: m.id, item: itemId ?? anchor?.id ?? null, seats: d.seats ?? null, book: d.book ? { title: d.book, genre: d.book } : null, track: d.track ?? null, dish: d.dish ?? null });
  if (d.stop !== undefined && d.stop !== null) actor.push({ type: "animation_stop", at: d.stop, animation: m.id, cut: !!d.cut });
  const extra = (m.stops ?? []).map((k) => spot(copyId(k.replace(/\.alt$/, ""), 0)));
  const points = anchor ? [anchor.stand, anchor.pose, ...(anchor.alt ? [anchor.alt.stand, anchor.alt.pose] : []), ...extra.flatMap((e) => [e.stand, e.pose])] : [start];
  const focus = anchor ? focusOf(points, anchor.box) : focusOf([start], null, IN_PLACE_FRAME);
  const length = d.stop != null ? d.stop + m.exit + 0.5 : m.enter + m.loop * DEMO.loops + m.exit;
  const cast: Cast[] = [{ name: "agent", actor }];
  const audience = AUDIENCE[m.id];
  if (d.partner && audience)
    house.items
      .filter((i) => i.item === audience.item)
      .forEach((i, k) => {
        const seat = spot(i.id);
        const robot = new Actor({ start: { x: seat.stand.x, y: seat.stand.y, heading: seat.look }, robot: true });
        robot.push({ type: "animation_start", start: audience.after + k * 1.2, animation: audience.move, item: i.id });
        if (d.stop !== undefined && d.stop !== null) robot.push({ type: "animation_stop", at: d.stop, animation: audience.move, cut: !!d.cut });
        cast.push({ name: `robot${k}`, actor: robot });
      });
  const other = partnerOf(m.id);
  if (d.partner && other && s) {
    const pm = move(other);
    const robot = new Actor({ start: pm.startAt ? pm.startAt(s) : { x: s.stand.x, y: s.stand.y, heading: s.look }, robot: true });
    robot.push({ type: "animation_start", start: 0, animation: pm.id, item: itemId });
    if (d.stop !== undefined && d.stop !== null) robot.push({ type: "animation_stop", at: d.stop, animation: pm.id, cut: !!d.cut });
    cast.push({ name: "robot", actor: robot });
  }
  return { cast, flights: [], focus, top: DEMO.top, length, label: m.id };
}

export const AUDIENCE: Record<string, { move: string; item: string; after: number }> = { karaoke: { move: "karaoke.robot", item: "karaoke_booth", after: 1.5 } };

export function partnerOf(id: string): string | null {
  if (id === "massage") return "massage.robot";
  const m = /^(.+)\.duel$/.exec(id);
  return m && hasMove(`${m[1]}.robot`) ? `${m[1]}.robot` : null;
}
