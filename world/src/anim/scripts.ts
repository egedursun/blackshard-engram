import { house, roomBox, type Box } from "../house";
import type { BodyType } from "../character/outfit";
import type { Flight } from "../fx/capsule";
import { Actor } from "./actor";
import type { Seats } from "./kits/types";
import type { BoardView } from "../protocol/BoardView";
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

export type AnimDemo = { id: string; copy?: number; item?: string | null; stop?: number | null; cut?: boolean; at?: string | null; robot?: boolean; partner?: boolean; body?: BodyType; seats?: Seats | null; book?: string | null; track?: string | null; dish?: string | null; under?: string | null; tool?: string | null; setDown?: boolean; board?: string | null };

// A board for a board game's demo: the opening position of chess or draughts, or a few Go stones.
function demoBoard(game: string): BoardView {
  const n = game === "go" ? 81 : 64;
  const cells: string[] = Array.from({ length: n }, () => "");
  if (game === "go") [20, 24, 40, 56, 60, 30].forEach((c, i) => (cells[c] = i % 2 ? "w" : "b"));
  else if (game === "dama") for (let c = 8; c < 24; c++) ((cells[c] = "w"), (cells[c + 32] = "b"));
  else {
    const back = ["r", "n", "b", "q", "k", "b", "n", "r"];
    back.forEach((p, i) => ((cells[i] = `w${p}`), (cells[56 + i] = `b${p}`)));
    for (let i = 0; i < 8; i++) ((cells[8 + i] = "wp"), (cells[48 + i] = "bp"));
  }
  return { game, color: "white", cells, mine: [], theirs: [], moved: null, ply: 0 };
}

/// The tablet over a paused play (kits/tablet.ts), as the server holds it outside: the play, then the tablet.
function tabletScript(d: AnimDemo): Script {
  const base = move(d.under!);
  const itemId = itemFor(base, d.copy ?? 0, d.item ?? null);
  const s: Spot | null = itemId ? spot(itemId) : null;
  const start = s && base.startAt ? base.startAt(s) : s ? { x: s.stand.x, y: s.stand.y, heading: s.look } : IN_PLACE_SPOT;
  const actor = new Actor({ start, body: d.body });
  actor.push({ type: "animation_start", start: 0, animation: base.id, item: itemId, dish: d.dish ?? null, book: d.book ? { title: d.book, genre: d.book } : null });
  const served = /^(kafe_|restoran_|barsokak_)/.test(base.id);
  const hold = base.enter + base.loop * (served ? 1 : 0.37);
  const swim = base.id === "exercise.plaj_swim" && s ? { seconds: swimSeconds(s, hold - base.enter) } : null;
  const standing = /^(exercise\.park_run|park_walk)$/.test(base.id);
  actor.push({ type: "animation_start", start: hold, animation: "tablet", item: itemId, tablet: { tool: d.tool ?? null, waiting: null, since: hold, base: { animation: base.id, start: 0, item: itemId }, holdFrom: hold, setDown: !!d.setDown, standing, swim } });
  const points = s ? [s.stand, s.pose] : [start];
  return { cast: [{ name: "agent", actor }], flights: [], focus: s ? focusOf(points, s.box) : focusOf([start], null, IN_PLACE_FRAME), top: DEMO.top, length: hold + 60, label: `tablet over ${base.id}` };
}

export function animScript(d: AnimDemo): Script {
  if (d.id === "tablet" && d.under) return tabletScript(d);
  const m = move(d.id);
  const itemId = itemFor(m, d.copy ?? 0, d.item ?? null);
  const s: Spot | null = itemId ? spot(itemId) : null;
  const anchor = s ?? (d.at ? spot(d.at) : null);
  const start = s && m.startAt ? m.startAt(s) : s ? { x: s.stand.x, y: s.stand.y, heading: s.look } : anchor ? { x: anchor.stand.x, y: anchor.stand.y, heading: anchor.look } : IN_PLACE_SPOT;
  const actor = new Actor({ start, robot: m.group === "robot" || !!d.robot, body: d.body });
  const board = d.board ? { view: demoBoard(d.board), at: null } : null;
  actor.push({ type: "animation_start", start: 0, animation: m.id, item: itemId ?? anchor?.id ?? null, seats: d.seats ?? null, book: d.book ? { title: d.book, genre: d.book } : null, track: d.track ?? null, dish: d.dish ?? null, board, ...(d.id === "tablet" ? { tablet: { tool: d.tool ?? null, waiting: null, since: 0, base: null, holdFrom: null } } : {}) });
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

// The seconds a held swim takes to the lane's nearest edge (kits/tablet/swim.ts), looked up lazily: the demo runs
// after the moves have loaded.
function swimSeconds(lane: Spot, loopT: number): number {
  const edges = (move("exercise.plaj_swim").edges?.() ?? null)?.lanes[lane.id];
  const row = edges?.[Math.floor(Math.max(0, loopT) / 0.5)];
  return row ? row[3] : 0;
}
