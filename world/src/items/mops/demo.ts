import { isFree } from "../../anim/planner";
import { house } from "../../house";
import { houseGrid } from "../../nav";
import type { MopLeg, MopsView, Point } from "../../protocol";
import type { MopsDemo } from "../../live/mops";
import { mopDocks } from "./plan";

export const MOP_DEMO = { lane: 0.6, step: 0.1, speed: 0.6, scanMs: 2_400, rows: 3 };

function lanes(room: string): Point[] {
  const r = house.rooms[room];
  if (!r) return [];
  const g = houseGrid();
  const midY = r.y + r.h / 2;
  for (let k = 0; k < 40; k++) {
    const y = midY + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.1;
    const xs: number[] = [];
    for (let x = r.x + 0.4; x < r.x + r.w - 0.4; x += MOP_DEMO.step) if (isFree(g, { x, y })) xs.push(x);
    let best: [number, number] | null = null;
    let run: [number, number] | null = null;
    for (const x of xs) {
      run = run && x - run[1] < MOP_DEMO.step * 1.5 ? [run[0], x] : [x, x];
      if (!best || run[1] - run[0] > best[1] - best[0]) best = [run[0], run[1]];
    }
    if (best && best[1] - best[0] > 2.4) {
      const rows: Point[] = [];
      for (let n = 0; n < MOP_DEMO.rows; n++) {
        const yy = y + n * MOP_DEMO.lane;
        const ok = (x: number) => isFree(g, { x, y: yy });
        if (n > 0 && !(ok(best[0]) && ok(best[1]) && ok((best[0] + best[1]) / 2))) break;
        rows.push(n % 2 ? { x: best[1], y: yy } : { x: best[0], y: yy }, n % 2 ? { x: best[0], y: yy } : { x: best[1], y: yy });
      }
      return rows;
    }
  }
  return [];
}

function len(path: Point[]): number {
  let s = 0;
  for (let k = 1; k < path.length; k++) s += Math.hypot(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y);
  return s;
}

export function demoMops(d: MopsDemo): MopsView {
  const docks = [...mopDocks().values()];
  const robots = docks.map((dock, index) => ({ index, dock: dock.id, ready_at: index % 2 ? d.at + 60_000 : 0, legs: [] as MopLeg[] }));
  const room = d.room && house.rooms[d.room] ? d.room : null;
  if (room && robots.length && d.kind !== "docks") {
    const path = lanes(room);
    if (path.length >= 2) {
      const ms = (len(path) / MOP_DEMO.speed) * 1000;
      if (d.kind === "scan") {
        const centre = { x: house.rooms[room].x + house.rooms[room].w / 2, y: path[0].y };
        robots[0].legs = [{ kind: "scan", path: [centre], start: d.at - MOP_DEMO.scanMs * 0.45, duration_ms: MOP_DEMO.scanMs, room }];
      } else robots[0].legs = [{ kind: "mop", path, start: d.at - ms * 0.8, duration_ms: ms, room }];
    }
  }
  return { robots, frozen_at: null, quiet: false };
}
