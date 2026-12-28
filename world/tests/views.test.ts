import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DOOR_SIDE, house, houseBounds, inside, overlaps, type Box } from "../src/house";
import { placed, placements } from "../src/items/catalog";
import { CUT_STRIP_W, CUT_WALL_HEIGHT, FULL_WALL_HEIGHT, WALL_T, wallPieces } from "../src/scene/building";
import { ISO } from "../src/scene/camera";
import { VIEWS, feedPlane, feedProjection, poolQuads, skylightPlans, viewBox, viewMeshes, viewPlans } from "../src/scene/views";
import { clashes, facesOf } from "./coplanar";
import { worldBox } from "./models";

const EPS = 1e-6;
const PIER = 0.2;
const plans = viewPlans();
const skylights = skylightPlans();
const bounds = houseBounds();

function windowRooms(): Set<string> {
  const out = new Set<string>();
  for (const w of house.windows) {
    const mid = (w.a + w.b) / 2;
    for (const [id, r] of Object.entries(house.rooms)) {
      const box = [r.x, r.y, r.x + r.w, r.y + r.h];
      const along = w.side === "top" || w.side === "bottom";
      const edge = w.side === "top" ? box[1] - WALL_T : w.side === "bottom" ? box[3] + WALL_T : w.side === "left" ? box[0] - WALL_T : box[2] + WALL_T;
      const outer = w.side === "top" ? bounds[1] : w.side === "bottom" ? bounds[3] : w.side === "left" ? bounds[0] : bounds[2];
      const [lo, hi] = along ? [box[0], box[2]] : [box[1], box[3]];
      if (Math.abs(edge - outer) < 0.05 && mid > lo && mid < hi) out.add(id);
    }
  }
  return out;
}

function sillStrip(p: (typeof plans)[number]): Box {
  return viewBox(p, p.wa - VIEWS.sill.wing, p.wb + VIEWS.sill.wing, p.face, p.face + VIEWS.sill.reach);
}

describe("view panels and skylights", () => {
  it("gives every room a window to space, a view panel or a skylight, and a panel or skylight only to a room with no window", () => {
    const windows = windowRooms();
    const panels = new Set([...plans.map((p) => p.room), ...skylights.map((s) => s.room)]);
    const blind = Object.keys(house.rooms).filter((id) => !windows.has(id) && !panels.has(id));
    expect(blind).toEqual([]);
    expect([...panels].filter((id) => windows.has(id))).toEqual([]);
    expect(Object.keys(house.rooms).filter((id) => !windows.has(id)).sort()).toEqual(["banyo", "gorusme", "hobi", "inceleme", "lab", "muzik", "oyun", "robot", "sera", "sinema", "spor"]);
  });

  it("raises every panel out of its own room's cut wall on the side the camera faces, clear of doors and corners", () => {
    for (const p of plans) {
      const r = house.rooms[p.room];
      const wall = house.walls.find((w) => {
        const b = w.box;
        const along = b[2] - b[0] > b[3] - b[1];
        if (along !== p.along || w.height !== "cut") return false;
        const line = p.along ? b[3] : b[2];
        const [lo, hi] = p.along ? [b[0], b[2]] : [b[1], b[3]];
        return Math.abs(line - p.face) < EPS && p.a >= lo - EPS && p.b <= hi + EPS;
      });
      expect(wall, p.id).toBeDefined();
      const [lo, hi] = p.along ? [r.x, r.x + r.w] : [r.y, r.y + r.h];
      expect(p.wa - p.a, p.id).toBeGreaterThanOrEqual(PIER);
      expect(p.b - p.wb, p.id).toBeGreaterThanOrEqual(PIER);
      expect(p.wa > lo && p.wb < hi, p.id).toBe(true);
      expect(p.sill, p.id).toBeGreaterThan(CUT_WALL_HEIGHT);
      expect(p.head, p.id).toBeLessThanOrEqual(p.top - VIEWS.frame);
      expect(p.top, p.id).toBeLessThanOrEqual(FULL_WALL_HEIGHT);
      const doors = house.doors.filter((d) => {
        const dr = house.rooms[d.room];
        const side = DOOR_SIDE[d.side];
        const line = side === "top" ? dr.y : side === "bottom" ? dr.y + dr.h : side === "left" ? dr.x : dr.x + dr.w;
        const along = side === "top" || side === "bottom";
        return along === p.along && Math.abs(line - p.face) < WALL_T + EPS && d.a < p.b && d.b > p.a;
      });
      expect(doors.map((d) => `${d.room} ${d.side}`), p.id).toEqual([]);
    }
  });

  it("keeps every piece of furniture and every use point clear of a panel's sill and glass", () => {
    const bad: string[] = [];
    const under: string[] = [];
    const near = placements();
    for (const p of plans) {
      const strip = sillStrip(p);
      for (const i of house.items)
        for (const [name, at] of [["stand", i.stand], ["pose", i.pose], ...(i.alt ? [["alt", i.alt.stand] as const] : [])] as const)
          if (inside(at[0], at[1], strip)) bad.push(`${p.id}: ${i.id} ${name}`);
      for (const pl of near) {
        if (!overlaps(pl.box, strip, -EPS)) continue;
        const top = worldBox(placed(pl)).max.y;
        under.push(pl.kind);
        if (top > p.sill - VIEWS.sill.drop - EPS) bad.push(`${p.id}: ${pl.id} reaches ${top.toFixed(2)} m under a sill at ${p.sill} m`);
      }
    }
    expect(bad).toEqual([]);
    expect([...new Set(under)].sort()).toEqual(["akustik duvar", "arcade_cabinet", "game_console", "oyun duvari", "pinball_machine", "saksi"]);
  });

  it("lights bare floor under every skylight, inside its own room", () => {
    for (const s of skylights) {
      const r = house.rooms[s.room];
      const [x0, z0, x1, z1] = s.box;
      expect(x0 >= r.x && z0 >= r.y && x1 <= r.x + r.w && z1 <= r.y + r.h, s.id).toBe(true);
      expect(house.items.filter((i) => overlaps(i.box, s.box, -EPS)).map((i) => i.id), s.id).toEqual([]);
      expect(house.items.filter((i) => inside(i.stand[0], i.stand[1], s.box) || inside(i.pose[0], i.pose[1], s.box)).map((i) => i.id), s.id).toEqual([]);
      expect(s.panes.length, s.id).toBeGreaterThanOrEqual(4);
    }
  });

  it("builds no two faces on one plane, against the cut wall each panel stands on", () => {
    const walls = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: "#eeeeee" });
    const cutMat = new THREE.MeshStandardMaterial({ color: "#dddddd" });
    const stripMat = new THREE.MeshStandardMaterial({ color: "#22d3ee" });
    for (const w of wallPieces()) {
      if (w.height !== "cut" || w.kind !== "wall") continue;
      const along = w.box[2] - w.box[0] > w.box[3] - w.box[1];
      if (!plans.some((p) => p.along === along && overlaps(w.box, viewBox(p, p.a, p.b, p.back, p.face), 0.01))) continue;
      const solid = new THREE.Mesh(new THREE.BoxGeometry(w.box[2] - w.box[0], w.y1 - w.y0, w.box[3] - w.box[1]), wallMat);
      solid.position.set((w.box[0] + w.box[2]) / 2, (w.y0 + w.y1) / 2, (w.box[1] + w.box[3]) / 2);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(w.box[2] - w.box[0], w.box[3] - w.box[1]).rotateX(-Math.PI / 2), cutMat);
      top.position.set((w.box[0] + w.box[2]) / 2, w.y1 + 0.0015, (w.box[1] + w.box[3]) / 2);
      const len = along ? w.box[2] - w.box[0] : w.box[3] - w.box[1];
      const line = new THREE.Mesh((along ? new THREE.PlaneGeometry(len - 0.08, CUT_STRIP_W) : new THREE.PlaneGeometry(CUT_STRIP_W, len - 0.08)).rotateX(-Math.PI / 2), stripMat);
      line.position.set((w.box[0] + w.box[2]) / 2, w.y1 + 0.003, (w.box[1] + w.box[3]) / 2);
      walls.add(solid, top, line);
    }
    expect(walls.children.length).toBeGreaterThan(0);
    const bad = plans.flatMap((p) => clashes(facesOf([viewMeshes(p), walls])).map((c) => `${p.id}: ${c.a} | ${c.b}`));
    expect(bad).toEqual([]);
  });

  it("shows each panel a piece of the same live sky the outer windows show, mirrored on a west-facing wall", () => {
    const F = VIEWS.feed;
    for (const p of plans) {
      expect(p.feed[0], p.id).toBeGreaterThanOrEqual(F.x - EPS);
      expect(p.feed[1], p.id).toBeLessThanOrEqual(F.x + F.w + EPS);
      expect(p.sill, p.id).toBeGreaterThanOrEqual(F.y);
      expect(p.head, p.id).toBeLessThanOrEqual(F.y + F.h);
    }
    const plane = feedPlane();
    expect(plane).toBeLessThan(bounds[1]);
    const m = feedProjection(plane);
    const ndc = (v: THREE.Vector3) => v.clone().applyMatrix4(m);
    expect(ndc(new THREE.Vector3(F.x, F.y, plane)).toArray().map((x) => +x.toFixed(6))).toEqual([-1, -1, -1]);
    expect(ndc(new THREE.Vector3(F.x + F.w, F.y + F.h, plane)).toArray().slice(0, 2).map((x) => +x.toFixed(6))).toEqual([1, 1]);
    const at = new THREE.Vector3(F.x + 3, F.y + 1, plane);
    const far = at.clone().addScaledVector(ISO, -40);
    expect(ndc(far).x).toBeCloseTo(ndc(at).x, 6);
    expect(ndc(far).y).toBeCloseTo(ndc(at).y, 6);
    expect(ndc(far).z).toBeGreaterThan(ndc(at).z);
    const komuta = house.windows.find((w) => w.side === "top" && w.a > 15 && w.b < 25)!;
    expect(F.x + F.w / 2).toBeCloseTo((komuta.a + komuta.b) / 2, 6);
  });

  it("lays a pool of cool light under every pane, further out under a high band window", () => {
    const quads = poolQuads(plans);
    expect(quads.length).toBe(plans.reduce((n, p) => n + p.panes.length, 0));
    for (const q of quads) for (const c of q.corners) expect(c.y).toBe(VIEWS.light.y);
    const band = plans.find((p) => p.band)!;
    const low = plans.find((p) => !p.band)!;
    expect(VIEWS.light.high[0]).toBeGreaterThan(VIEWS.light.low[0]);
    expect(band.sill).toBeGreaterThan(low.head - 0.2);
  });

  it("names glass in the engram's here facts only for the glass-domed terrace and the glass it uses, so it names no panel or skylight", () => {
    const here = readFileSync(join(__dirname, "../server/src/text/here.rs"), "utf8");
    const rooms = here.slice(here.indexOf("pub const ROOMS"), here.indexOf("pub const ITEMS"));
    expect(rooms).not.toMatch(/pencere|window|manzara|panel|skylight|tavan/i);
    const named = here
      .split("\n")
      .filter((l) => /pencere|window|\bcam(dan|ları)?\b|glass wall|glass-domed/i.test(l))
      .map((l) => /^\s*(?:place)?\("(\w+)",/.exec(l)?.[1] ?? l.trim());
    expect([...new Set(named)].sort()).toEqual(["glass_wall", "stargaze", "teras", "window_seat", "windows"]);
    expect(windowRooms().has("teras")).toBe(true);
  });
});
