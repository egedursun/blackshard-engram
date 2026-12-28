import { describe, expect, it } from "vitest";
import { DOOR_SIDE, house, houseBounds, overlaps, type Box } from "../src/house";
import { corridorRects, courtRects, floorRects, floorTiles, sunkenBoxes, wallPieces, WALL_T } from "../src/scene/building";

const CORRIDOR = 2.84;
const WALK = 1.8;
const NOOK = 1.5;
const BARE = 3.0;
const AISLE = 2.0;
const HOUSE_RATIO = 1.15;
const ROOM_RATIO = 2.0;
const DOOR_OUT = 1.0;
const DOOR_IN = 0.8;
const EPS = 1e-6;

type Area = { id: string; box: Box; walled: boolean };

const rooms: Area[] = Object.entries(house.rooms).map(([id, r]) => ({ id, box: [r.x, r.y, r.x + r.w, r.y + r.h], walled: true }));
const spaces: Area[] = Object.entries(house.spaces).map(([id, r]) => ({ id, box: [r.x, r.y, r.x + r.w, r.y + r.h], walled: false }));
const areas = [...rooms, ...spaces];
const things: { id: string; box: Box }[] = [...house.items.map((i) => ({ id: i.id, box: i.box })), ...house.obstacles.map((o) => ({ id: o.name, box: o.box }))];
const walls = house.walls.map((w) => w.box);
const outer = houseBounds();
const inner: Box = [outer[0] + WALL_T, outer[1] + WALL_T, outer[2] - WALL_T, outer[3] - WALL_T];

const shell = (a: Area): Box => (a.walled ? [a.box[0] - WALL_T, a.box[1] - WALL_T, a.box[2] + WALL_T, a.box[3] + WALL_T] : a.box);
const strict = (a: Box, b: Box) => a[0] < b[2] - EPS && a[2] > b[0] + EPS && a[1] < b[3] - EPS && a[3] > b[1] + EPS;
const ratio = (b: Box) => Math.max(b[2] - b[0], b[3] - b[1]) / Math.min(b[2] - b[0], b[3] - b[1]);

function largestRun(lo: number, hi: number, cuts: [number, number][]): number {
  let best = 0;
  let at = lo;
  for (const [a, b] of cuts.filter(([a, b]) => b > lo && a < hi).sort((p, q) => p[0] - q[0])) {
    best = Math.max(best, a - at);
    at = Math.max(at, b);
  }
  return Math.max(best, hi - at);
}

function rows(): { y: number; members: Area[] }[] {
  const ys = [...new Set(areas.map((a) => a.box[1]))].sort((a, b) => a - b);
  return ys.map((y) => ({ y, members: areas.filter((a) => a.box[1] === y).sort((p, q) => p.box[0] - q.box[0]) }));
}

function largestEmptySquare(b: Box): number {
  const step = 0.1;
  const n = Math.round((b[2] - b[0]) / step);
  const m = Math.round((b[3] - b[1]) / step);
  const filled = Array.from({ length: m }, () => new Array<boolean>(n).fill(false));
  for (const t of [...things.map((x) => x.box), ...walls]) {
    if (!strict(t, b)) continue;
    const i0 = Math.max(0, Math.floor((t[0] - b[0]) / step));
    const i1 = Math.min(n, Math.ceil((t[2] - b[0]) / step));
    const j0 = Math.max(0, Math.floor((t[1] - b[1]) / step));
    const j1 = Math.min(m, Math.ceil((t[3] - b[1]) / step));
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) filled[j][i] = true;
  }
  let best = 0;
  let prev = new Array<number>(n + 1).fill(0);
  for (let j = 0; j < m; j++) {
    const cur = new Array<number>(n + 1).fill(0);
    for (let i = 0; i < n; i++) {
      if (filled[j][i]) continue;
      cur[i + 1] = Math.min(prev[i + 1], cur[i], prev[i]) + 1;
      best = Math.max(best, cur[i + 1]);
    }
    prev = cur;
  }
  return best * step;
}

describe("house plan: a corridor between every two rooms", () => {
  it("keeps the house and every room near square, within the approved plan's proportions", () => {
    expect(ratio(inner)).toBeLessThanOrEqual(HOUSE_RATIO);
    for (const a of areas) expect(ratio(a.box), a.id).toBeLessThanOrEqual(ROOM_RATIO);
  });

  it("never lets two rooms or open spaces touch or overlap, and leaves a full corridor between facing walls", () => {
    for (const [k, a] of areas.entries())
      for (const b of areas.slice(k + 1)) {
        const [p, q] = [shell(a), shell(b)];
        expect(p[0] < q[2] + EPS && p[2] > q[0] - EPS && p[1] < q[3] + EPS && p[3] > q[1] - EPS, `${a.id} touches ${b.id}`).toBe(false);
        const sideBySide = p[1] < q[3] && q[1] < p[3];
        const stacked = p[0] < q[2] && q[0] < p[2];
        const gap = sideBySide ? Math.max(q[0] - p[2], p[0] - q[2]) : stacked ? Math.max(q[1] - p[3], p[1] - q[3]) : Infinity;
        expect(gap, `${a.id} | ${b.id}`).toBeGreaterThanOrEqual(CORRIDOR - EPS);
      }
  });

  it("opens every room through at least one door onto a corridor, with clear floor on both sides of it", () => {
    for (const r of rooms) {
      const doors = house.doors.filter((d) => d.room === r.id);
      expect(doors.length, r.id).toBeGreaterThan(0);
      for (const d of doors) {
        const side = DOOR_SIDE[d.side];
        const b = r.box;
        const zones: Record<string, [Box, Box]> = {
          top: [[d.a, b[1] - WALL_T - DOOR_OUT, d.b, b[1] - WALL_T], [d.a, b[1], d.b, b[1] + DOOR_IN]],
          bottom: [[d.a, b[3] + WALL_T, d.b, b[3] + WALL_T + DOOR_OUT], [d.a, b[3] - DOOR_IN, d.b, b[3]]],
          left: [[b[0] - WALL_T - DOOR_OUT, d.a, b[0] - WALL_T, d.b], [b[0], d.a, b[0] + DOOR_IN, d.b]],
          right: [[b[2] + WALL_T, d.a, b[2] + WALL_T + DOOR_OUT, d.b], [b[2] - DOOR_IN, d.a, b[2], d.b]],
        };
        const [out, inside] = zones[side];
        const label = `${r.id} ${side} ${d.a}-${d.b}`;
        expect(corridorRects().some((c) => strict(c, out)), label).toBe(true);
        for (const a of areas) expect(strict(shell(a), out), `${label} opens into ${a.id}`).toBe(false);
        for (const zone of [out, inside]) {
          expect(things.filter((t) => strict(t.box, zone)).map((t) => t.id), label).toEqual([]);
          expect(walls.filter((w) => strict(w, zone)), label).toEqual([]);
        }
      }
    }
  });

  it("joins every corridor piece and open space into one network", () => {
    const pieces = [...corridorRects(), ...courtRects()];
    const seen = new Set([0]);
    const todo = [0];
    while (todo.length) {
      const k = todo.pop()!;
      pieces.forEach((p, j) => {
        if (seen.has(j)) return;
        const touch = overlaps(pieces[k], p, EPS) && (Math.min(pieces[k][2], p[2]) - Math.max(pieces[k][0], p[0]) > 1 || Math.min(pieces[k][3], p[3]) - Math.max(pieces[k][1], p[1]) > 1);
        if (touch) {
          seen.add(j);
          todo.push(j);
        }
      });
    }
    expect(seen.size).toBe(pieces.length);
  });

  it("keeps at least 1.8 m of clear walking width along every corridor, away from the window nooks at its dead ends", () => {
    const narrow: string[] = [];
    const band = (lo: number, hi: number, along: [number, number], horizontal: boolean, label: string) => {
      for (let u = along[0] + 0.05; u < along[1]; u += 0.1) {
        const deadEnd = horizontal ? u - inner[0] < NOOK || inner[2] - u < NOOK : u - inner[1] < NOOK || inner[3] - u < NOOK;
        if (deadEnd) continue;
        const cuts = things
          .map((t) => t.box)
          .filter((b) => (horizontal ? b[0] < u && u < b[2] : b[1] < u && u < b[3]))
          .map((b): [number, number] => (horizontal ? [b[1], b[3]] : [b[0], b[2]]));
        const run = largestRun(lo, hi, cuts);
        if (run < WALK - EPS) narrow.push(`${label} at ${u.toFixed(2)}: ${run.toFixed(2)} m`);
      }
    };
    const list = rows();
    list.slice(0, -1).forEach((row, k) => {
      const top = Math.max(...row.members.map((a) => shell(a)[3]));
      const bottom = Math.min(...list[k + 1].members.map((a) => shell(a)[1]));
      band(top, bottom, [inner[0], inner[2]], true, `corridor below row ${k + 1}`);
    });
    for (const row of list)
      row.members.slice(0, -1).forEach((a, k) => {
        const b = row.members[k + 1];
        band(shell(a)[2], shell(b)[0], [a.box[1], a.box[3]], false, `corridor ${a.id}|${b.id}`);
      });
    expect(narrow).toEqual([]);
  });

  it("keeps every room's own furniture inside its walls", () => {
    for (const i of house.items) {
      const r = house.rooms[i.room];
      if (!r) {
        expect(i.room, i.id).toBe("koridor");
        continue;
      }
      const inRoom = i.box[0] >= r.x - EPS && i.box[2] <= r.x + r.w + EPS && i.box[1] >= r.y - EPS && i.box[3] <= r.y + r.h + EPS;
      expect(inRoom, i.id).toBe(true);
    }
  });

  it("furnishes the bowling alley with no bare floor wider than 3 x 3 m and keeps the game lane's approach clear but for its ball return", () => {
    const r = house.rooms.bowling;
    expect(largestEmptySquare([r.x, r.y, r.x + r.w, r.y + r.h])).toBeLessThanOrEqual(BARE + EPS);
    const lane = house.items.find((i) => i.item === "bowling_lane")!;
    const approach: Box = [lane.box[0], lane.box[3] + 0.12, lane.box[2], r.y + r.h];
    expect(things.filter((t) => strict(t.box, approach)).map((t) => t.id)).toEqual(["top donus"]);
    expect(lane.stand[1]).toBeGreaterThan(lane.box[3]);
  });

  it("furnishes the archery range with no bare floor wider than 3 x 3 m, targets 9 m from a clear shooting line and a clear front at the bow rack", () => {
    const r = house.rooms.okculuk;
    expect(largestEmptySquare([r.x, r.y, r.x + r.w, r.y + r.h])).toBeLessThanOrEqual(BARE + EPS);
    const targets = house.items.filter((i) => i.item === "archery_target");
    expect(targets.length).toBeGreaterThanOrEqual(2);
    const line = Math.min(...house.obstacles.filter((o) => o.name === "ok sehpasi").map((o) => o.box[0])) - 0.3;
    for (const t of targets) expect(line - t.box[2]).toBeGreaterThan(8.6);
    const clear: Box = [line - 0.1, Math.min(...targets.map((t) => t.box[1])), line + 0.25, r.y + r.h];
    expect(things.filter((t) => strict(t.box, clear)).map((t) => t.id)).toEqual([]);
    const rack = house.items.find((i) => i.item === "bow_rack")!;
    const front: Box = [rack.box[0], rack.box[3], rack.box[2], rack.box[3] + 0.8];
    expect(things.filter((t) => strict(t.box, front)).map((t) => t.id)).toEqual([]);
  });

  it("furnishes the hobby room with no bare floor wider than 3 x 3 m and keeps its 2 m door-to-door aisle clear", () => {
    const r = house.rooms.hobi;
    expect(largestEmptySquare([r.x, r.y, r.x + r.w, r.y + r.h])).toBeLessThanOrEqual(BARE + EPS);
    const doors = house.doors.filter((d) => d.room === "hobi");
    expect(doors.map((d) => d.side).sort()).toEqual(["alt", "üst"]);
    const mid = (doors[0].a + doors[0].b) / 2;
    const aisle: Box = [mid - AISLE / 2, r.y, mid + AISLE / 2, r.y + r.h];
    expect(things.filter((t) => strict(t.box, aisle)).map((t) => t.id)).toEqual([]);
    for (const i of house.items.filter((x) => x.room === "hobi")) expect(i.stand[0] < aisle[0] || i.stand[0] > aisle[2], i.id).toBe(true);
  });

  it("furnishes the music room with no bare floor wider than 3 x 3 m around its rug", () => {
    const r = house.rooms.muzik;
    expect(largestEmptySquare([r.x, r.y, r.x + r.w, r.y + r.h])).toBeLessThanOrEqual(BARE + EPS);
  });

  it("furnishes the life support room with no bare floor wider than 3 x 3 m, every machine against a wall or the centre and a door onto the corridor", () => {
    const r = house.rooms.makine;
    expect(largestEmptySquare([r.x, r.y, r.x + r.w, r.y + r.h])).toBeLessThanOrEqual(BARE + EPS);
    expect(house.doors.filter((d) => d.room === "makine").map((d) => d.side)).toEqual(["üst"]);
    expect(house.items.filter((i) => i.room === "makine").map((i) => i.item).sort()).toEqual(["battery_bank", "control_console", "oxygen_scrubber", "power_panel", "water_recycler"]);
  });

  it("furnishes the spa center with no bare floor wider than 3 x 3 m, a use point for every spa pastime, seating, decor on its walls and a clear way in from its door", () => {
    const r = house.rooms.spa;
    const box: Box = [r.x, r.y, r.x + r.w, r.y + r.h];
    expect(r.w / r.h).toBeCloseTo(1, 6);
    expect(largestEmptySquare(box)).toBeLessThanOrEqual(BARE + EPS);
    expect(house.doors.filter((d) => d.room === "spa").map((d) => d.side)).toEqual(["üst"]);
    expect(house.items.filter((i) => i.room === "spa").map((i) => i.item).sort()).toEqual(["changing_cabin", "jacuzzi", "massage_chair", "massage_table", "pool_lounger", "pool_lounger", "pool_lounger", "sauna", "steam_room", "swimming_pool"]);
    const inside = house.obstacles.filter((o) => o.box[0] >= box[0] - EPS && o.box[2] <= box[2] + EPS && o.box[1] >= box[1] - EPS && o.box[3] <= box[3] + EPS).map((o) => o.name);
    for (const name of ["havlu rafi", "tas su duvari", "tas saksi adasi", "dus kolonu", "sezlong sehpasi", "bornoz banki", "masaj arabasi", "havlu isitici", "bambu saksisi", "mozaik panel", "spa lambasi"]) expect(inside, name).toContain(name);
    const door = house.doors.find((d) => d.room === "spa")!;
    const entry: Box = [door.a, r.y, door.b, r.y + DOOR_IN];
    expect(things.filter((t) => strict(t.box, entry)).map((t) => t.id)).toEqual([]);
    expect(house.items.find((i) => i.item === "massage_table")?.alt, "the robot's side of the table").toBeTruthy();
  });

  it("cuts the floor tiles under the pool and nowhere else in the spa", () => {
    const pool = house.items.find((i) => i.item === "swimming_pool")!;
    expect(sunkenBoxes()).toEqual([pool.box]);
    const spa = floorRects().filter((f) => f.box[0] === house.rooms.spa.x && f.box[1] === house.rooms.spa.y);
    expect(spa).toHaveLength(1);
    const tiles = floorTiles(spa[0]);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.filter((t) => t.x0 >= pool.box[0] - EPS && t.x1 <= pool.box[2] + EPS && t.y0 >= pool.box[1] - EPS && t.y1 <= pool.box[3] + EPS)).toEqual([]);
    const area = tiles.reduce((a, t) => a + (t.x1 - t.x0) * (t.y1 - t.y0), 0);
    const room = house.rooms.spa.w * house.rooms.spa.h;
    const hole = (pool.box[2] - pool.box[0]) * (pool.box[3] - pool.box[1]);
    expect(area).toBeCloseTo(room - hole, 6);
  });

  it("furnishes the dance studio with no bare floor wider than 3 x 3 m, the mirror along its full-height wall, a door onto the corridor and every use point it dances at", () => {
    const r = house.rooms.dans;
    expect(r.w / r.h).toBeGreaterThan(0.85);
    expect(largestEmptySquare([r.x, r.y, r.x + r.w, r.y + r.h])).toBeLessThanOrEqual(BARE + EPS);
    expect(house.doors.filter((d) => d.room === "dans").map((d) => d.side)).toEqual(["alt"]);
    expect(house.items.filter((i) => i.room === "dans").map((i) => i.item).sort()).toEqual(["ballet_barre", "ballet_barre", "dance_mark", "dance_mark", "studio_bench", "studio_sound"]);
    const mirror = house.obstacles.find((o) => o.name === "ayna duvari")!;
    expect(mirror.box[2] - mirror.box[0]).toBeCloseTo(r.w, 6);
    expect(house.walls.some((w) => w.height === "full" && w.box[3] === mirror.box[1] && w.box[0] <= mirror.box[0] && w.box[2] >= mirror.box[2])).toBe(true);
  });

  it("lays the studio's parquet over its whole box, walls its west side against the corridor and lets no corridor floor reach into it", () => {
    const r = house.rooms.dans;
    const box: Box = [r.x, r.y, r.x + r.w, r.y + r.h];
    const floor = floorRects().filter((f) => f.box[0] < box[2] - EPS && f.box[2] > box[0] + EPS && f.box[1] < box[3] - EPS && f.box[3] > box[1] + EPS);
    expect(floor).toHaveLength(1);
    expect(floor[0].box).toEqual(box);
    expect(floor[0].pattern.kind).toBe("plank");
    const west = house.walls.find((w) => w.box[2] === r.x && w.box[0] < r.x && w.box[1] <= r.y && w.box[3] >= r.y + r.h);
    expect(west, "the west wall").toBeTruthy();
    expect(wallPieces().some((p) => p.box[2] === r.x && p.box[1] <= r.y + EPS && p.box[3] >= r.y + r.h - EPS)).toBe(true);
    for (const o of house.obstacles.filter((x) => ["su istasyonu", "havlu askisi", "studyo duvari"].includes(x.name))) expect(o.box[0], o.name).toBeGreaterThanOrEqual(r.x - EPS);
  });

  it("keeps the corridor lounge that stood on the studio's spot whole in the corridor beside it, planet model and all", () => {
    expect(house.items.find((i) => i.item === "planet_model")?.room).toBe("koridor");
    const r = house.rooms.dans;
    const outside = (b: Box) => b[2] <= r.x + EPS || b[0] >= r.x + r.w - EPS || b[1] >= r.y + r.h - EPS;
    for (const name of ["bar koltugu", "karsi koltuk", "lounge sehpasi"]) {
      const o = house.obstacles.filter((x) => x.name === name && x.box[0] > 56 && x.box[1] < 2);
      expect(o, name).toHaveLength(1);
      expect(outside(o[0].box), name).toBe(true);
    }
  });

  it("splits the karaoke room into a square hall and a lobby, furnishes both with no bare floor wider than 3 x 3 m and keeps the way from the door through the arch to the stage clear", () => {
    const r = house.rooms.karaoke;
    const box: Box = [r.x, r.y, r.x + r.w, r.y + r.h];
    const inner = walls.filter((w) => w[0] >= box[0] - EPS && w[2] <= box[2] + EPS && w[1] > box[1] + 1 && w[3] < box[3] - 1);
    expect(inner).toHaveLength(2);
    const [y0, y1] = [inner[0][1], inner[0][3]];
    expect(inner.every((w) => w[1] === y0 && w[3] === y1)).toBe(true);
    const arch = Math.max(...inner.map((w) => w[0])) - Math.min(...inner.map((w) => w[2]));
    expect(arch).toBeGreaterThanOrEqual(1.6);
    const lobby: Box = [box[0], box[1], box[2], y0];
    const hall: Box = [box[0], y1, box[2], box[3]];
    expect(ratio(hall)).toBeLessThanOrEqual(1.1);
    for (const b of [lobby, hall]) expect(largestEmptySquare(b)).toBeLessThanOrEqual(BARE + EPS);
    expect(house.doors.filter((d) => d.room === "karaoke").map((d) => d.side)).toEqual(["sol"]);
    const stage = house.items.find((i) => i.item === "karaoke_stage")!;
    expect(stage.box[1] >= hall[1] && stage.box[3] <= hall[3]).toBe(true);
    const front: Box = [stage.box[2], stage.stand[1] - 0.6, stage.stand[0] + 0.3, stage.stand[1] + 0.6];
    expect(things.filter((t) => strict(t.box, front)).map((t) => t.id)).toEqual([]);
    const gap: Box = [Math.min(...inner.map((w) => w[2])), y0 - DOOR_IN, Math.max(...inner.map((w) => w[0])), y1 + DOOR_IN];
    expect(things.filter((t) => strict(t.box, gap)).map((t) => t.id)).toEqual([]);
    expect(house.items.filter((i) => i.room === "karaoke").map((i) => i.item).sort()).toEqual(["bar_counter", "jukebox", "karaoke_booth", "karaoke_booth", "karaoke_stage"]);
  });

  it("makes the cooking studio one near-square hall with a near-square walk-in pantry in its corner, no strip anywhere, a door onto the corridor and every use point it cooks at", () => {
    const r = house.rooms.mutfak;
    const box: Box = [r.x, r.y, r.x + r.w, r.y + r.h];
    expect(ratio(box)).toBeLessThanOrEqual(1.05);
    const inner = walls.filter((w) => strict(w, box));
    expect(inner).toHaveLength(3);
    const nook: Box = [r.x, r.y, Math.min(...inner.filter((w) => w[3] - w[1] > w[2] - w[0]).map((w) => w[0])), Math.min(...inner.filter((w) => w[2] - w[0] > w[3] - w[1]).map((w) => w[1]))];
    const [nw, nh] = [nook[2] - nook[0], nook[3] - nook[1]];
    expect(ratio(nook)).toBeLessThanOrEqual(1.1);
    expect(nw * nh).toBeGreaterThan(7);
    expect(nw * nh).toBeLessThan(12);
    const opening = nh - inner.filter((w) => w[0] === nook[2]).reduce((s, w) => s + Math.min(w[3], nook[3]) - Math.max(w[1], nook[1]), 0);
    expect(opening).toBeGreaterThanOrEqual(1.0);
    for (const part of [box, nook]) expect(Math.min(part[2] - part[0], part[3] - part[1]) / Math.max(part[2] - part[0], part[3] - part[1]), "no strip").toBeGreaterThan(0.9);
    for (const part of [box, nook]) expect(largestEmptySquare(part)).toBeLessThanOrEqual(BARE + EPS);
    expect(house.doors.filter((d) => d.room === "mutfak").map((d) => d.side)).toEqual(["alt"]);
    expect(house.items.filter((i) => i.room === "mutfak").map((i) => i.item).sort()).toEqual(["fryer", "studio_counter", "studio_fridge", "studio_oven", "studio_pantry", "studio_sink", "studio_stove", "studio_table"]);
    for (const kind of ["studio_fridge", "studio_pantry"]) {
      const i = house.items.find((x) => x.item === kind)!;
      expect(i.box[2] <= nook[2] && i.box[3] <= nook[3], kind).toBe(true);
    }
    const line = house.items.filter((i) => ["studio_sink", "studio_counter", "studio_stove", "fryer"].includes(i.item));
    for (const i of line) expect(i.stand[1], `${i.item} is worked from its north side`).toBeLessThan(i.box[1]);
  });

  it("keeps the garden lounge that stood on the cooking studio's spot whole, in the corridor beside the studio", () => {
    const r = house.rooms.mutfak;
    const out = (b: Box) => b[2] <= r.x + EPS || b[1] >= r.y + r.h - EPS;
    const near = (b: Box) => b[0] > 57 && b[1] > 34 && b[3] < 48;
    const kept: Record<string, number> = { "bar koltugu": 2, "karsi koltuk": 2, "lounge sehpasi": 2, lamba: 4, "keman inciri": 4, "cicek kasasi": 4, "zeytin agaci": 2, "cicek saksisi": 2 };
    for (const [name, n] of Object.entries(kept)) {
      const list = house.obstacles.filter((o) => o.name === name && near(o.box) && out(o.box));
      expect(list, name).toHaveLength(n);
    }
  });

  it("furnishes the indoor garden with no bare floor wider than 3 x 3 m and has no reserved spot left", () => {
    expect(spaces.filter((s) => house.spaces[s.id].kind === "court")).toHaveLength(1);
    expect(spaces.filter((s) => house.spaces[s.id].kind === "reserved")).toHaveLength(0);
    for (const s of spaces) expect(largestEmptySquare(s.box), s.id).toBeLessThanOrEqual(BARE + EPS);
  });
});
