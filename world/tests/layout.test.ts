import { describe, expect, it } from "vitest";
import { pathLength } from "../src/anim/planner";
import { distanceToBox, house, inside, roomBox, type Box } from "../src/house";
import { ACTOR_RADIUS, blockers, doors, entrance, route, routes, start, typewriter, typewriters, walls, windows } from "../src/layout";

const atolye = roomBox("atolye");
const allBoxes: { name: string; box: Box }[] = [
  ...house.items.map((i) => ({ name: i.id, box: i.box })),
  ...house.obstacles.map((o, k) => ({ name: `${o.name}#${k}`, box: o.box })),
  ...house.walls.map((w, k) => ({ name: `wall#${k}`, box: w.box })),
];

describe("ev-yerlesimi.json", () => {
  it("is in metres with the expected grid and radius", () => {
    expect(house.unit).toBe("metre");
    expect(house.actor_radius).toBe(0.3);
    expect(house.grid).toBe(0.1);
    expect(house.wall_cut_height).toBe(0.35);
  });

  it("has four typewriters in the Atölye along the top wall", () => {
    const tws = house.items.filter((i) => i.room === "atolye" && i.item === "typewriter");
    expect(tws).toHaveLength(4);
    expect(typewriters.map((t) => t.id)).toEqual(tws.map((t) => t.id));
    for (const t of tws) expect(t.box[1]).toBeLessThan(atolye[1] + 1);
  });

  it("keeps every typewriter stand and pose inside the Atölye and clear of every box", () => {
    for (const t of house.items.filter((i) => i.room === "atolye" && i.item === "typewriter")) {
      for (const p of [t.stand, t.pose]) {
        expect(inside(p[0], p[1], atolye)).toBe(true);
        for (const b of allBoxes) {
          const d = distanceToBox(p[0], p[1], b.box);
          expect(d, `${t.id} ${p} vs ${b.name}`).toBeGreaterThanOrEqual(house.actor_radius - 1e-9);
        }
      }
    }
  });
});

describe("Atölye built from the layout", () => {
  it("draws only the top outer wall at full height", () => {
    const full = walls.filter((w) => w.height === "full");
    expect(full.length).toBeGreaterThan(0);
    for (const w of full) expect(w.outer).toBe("top");
    expect(walls.some((w) => w.box[0] >= atolye[2] - 1e-6 && w.height === "cut")).toBe(true);
  });

  it("uses the Atölye doors and the top window", () => {
    expect(doors.map((d) => d.side).sort()).toEqual(["bottom", "left"]);
    expect(windows).toEqual([{ side: "top", from: 32.34, to: 40.44 }]);
  });

  it("walks from the room door to the nearest typewriter stand", () => {
    expect(entrance.side).toBe("bottom");
    expect(route[0]).toEqual(start);
    expect(start.x).toBeCloseTo((39.54 + 40.94) / 2, 9);
    expect(route[route.length - 1]).toEqual(typewriter.stand);
    for (const t of typewriters) expect(pathLength(routes[t.id])).toBeGreaterThanOrEqual(pathLength(route) - 1e-9);
  });

  it("keeps the whole walk at least actor_radius away from walls, items and decor", () => {
    for (let k = 1; k < route.length; k++) {
      const a = route[k - 1];
      const b = route[k];
      const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02);
      for (let s = 0; s <= n; s++) {
        const x = a.x + ((b.x - a.x) * s) / n;
        const y = a.y + ((b.y - a.y) * s) / n;
        for (const box of blockers) expect(distanceToBox(x, y, box)).toBeGreaterThanOrEqual(ACTOR_RADIUS - 1e-9);
      }
    }
  });
});
