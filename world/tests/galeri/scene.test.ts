import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { placed } from "../../src/items/catalog";
import { passThroughDoors } from "../../src/scene/doorway";
import { stationPlacements } from "../../src/station";
import { GALLERY_ATLAS, GALLERY_HANG, buildDrawings, frameSize, type Hung } from "../../src/station/galeri/drawings";
import { galeriData, galeriScene } from "../../src/station/galeri";
import { galeriSounds, GALERI_SOUND } from "../../src/station/galeri/sound";
import { station } from "../../src/station/layout";
import { soundById } from "../../src/sfx/catalogue";
import { clashes, facesOf } from "../coplanar";
import { useStation } from "../station-setup";

useStation();

const venue = station.venues.find((v) => v.id === "galeri")!;
const data = galeriData(venue);

// A stand-in for the 2D canvas: records what is drawn where, at the size it was given.
function fakeCanvas() {
  const calls: { op: string; args: unknown[] }[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_, op: string) => (op === "canvas" ? undefined : (...args: unknown[]) => calls.push({ op, args })),
      set: () => true,
    },
  );
  const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
  return { canvas, calls };
}

const DRAWINGS: Hung[] = [
  { id: "d1", title: "Dusk", width: 768, height: 512 },
  { id: "d2", title: "Face", width: 512, height: 704 },
  { id: "d3", title: "Sea", width: 512, height: 512 },
  { id: "d4", title: "City", width: 640, height: 512 },
  { id: "d5", title: "Garden", width: 512, height: 640 },
  { id: "d6", title: "Extra", width: 512, height: 512 },
];

function wall(list: () => Promise<Hung[]>) {
  const { canvas, calls } = fakeCanvas();
  let asked = 0;
  const loaded: string[] = [];
  const d = buildDrawings(data.features, {
    list: () => {
      asked++;
      return list();
    },
    image: async (id) => {
      loaded.push(id);
      return { width: 2048, height: 2048 } as unknown as HTMLImageElement;
    },
    canvas: () => canvas,
    lang: "en",
  });
  return { d, calls, canvas, asked: () => asked, loaded };
}

const pictures = (g: THREE.Group) => g.children.find((c) => c.name === "galeri.drawings.pictures") as THREE.Mesh;
const quads = (g: THREE.Group) => ((pictures(g).geometry.index?.count ?? 0) / 6) | 0;

describe("the engram's drawings on the gallery wall", () => {
  it("asks for nothing until the station's first frame, or the wall coming on screen, and then every two minutes", async () => {
    const w = wall(async () => DRAWINGS.slice(0, 2));
    expect(w.asked()).toBe(0);
    w.d.update(0);
    await w.d.wake();
    expect(w.asked()).toBe(1);
    w.d.update(GALLERY_ATLAS.poll - 1);
    expect(w.asked()).toBe(1);
    w.d.update(1);
    await w.d.wake();
    expect(w.asked()).toBe(2);
    const v = wall(async () => []);
    v.d.moving(() => false);
    expect(v.asked()).toBe(0);
    v.d.moving(() => true);
    expect(v.asked()).toBe(1);
  });

  it("hangs the newest drawings framed, one per slot in BlackShard's order, at their own proportions", async () => {
    const w = wall(async () => DRAWINGS.slice(0, 3));
    await w.d.wake();
    expect(w.d.state()).toBe("hung");
    const frames = w.d.frames();
    expect(frames.map((f) => [f.id, f.slot])).toEqual([
      ["d1", 0],
      ["d2", 1],
      ["d3", 2],
    ]);
    const slots = data.features.filter((f) => f.kind === "slot").sort((a, b) => a.at! - b.at!);
    frames.forEach((f, k) => {
      const s = slots[k];
      const want = frameSize({ w: s.w!, h: s.h! }, DRAWINGS[k].width, DRAWINGS[k].height);
      expect(f.x1 - f.x0).toBeCloseTo(want.w, 6);
      expect(f.y1 - f.y0).toBeCloseTo(want.h, 6);
      expect((f.x0 + f.x1) / 2).toBeCloseTo((s.box[0] + s.box[2]) / 2, 6);
      expect(f.x0).toBeGreaterThanOrEqual(s.box[0] - 1e-9);
      expect(f.x1).toBeLessThanOrEqual(s.box[2] + 1e-9);
    });
    // A square drawing hangs square; a very wide or tall one is framed no thinner than GALLERY_HANG.min and cropped.
    expect(frames[2].x1 - frames[2].x0).toBeCloseTo(frames[2].y1 - frames[2].y0, 6);
    expect((frames[0].y1 - frames[0].y0) / (frames[0].x1 - frames[0].x0)).toBeCloseTo(GALLERY_HANG.min, 6);
    expect(quads(w.d.group)).toBe(3);
    expect(w.loaded).toEqual(["d1", "d2", "d3"]);
  });

  it("asks the screen for a frame each time it lays the wall out, so a still or an idle screen shows it", async () => {
    const w = wall(async () => DRAWINGS.slice(0, 1));
    let frames = 0;
    w.d.redraw(() => frames++);
    await w.d.wake();
    expect(frames).toBe(1);
  });

  it("hangs at most its five slots, however many drawings there are", async () => {
    const w = wall(async () => DRAWINGS);
    await w.d.wake();
    expect(w.d.frames().length).toBe(GALLERY_ATLAS.slots);
    expect(w.loaded).toEqual(["d1", "d2", "d3", "d4", "d5"]);
  });

  it("decodes each drawing down into one size-capped atlas, cropped to its window, never at full size", async () => {
    const w = wall(async () => DRAWINGS.slice(0, 5));
    await w.d.wake();
    expect(w.canvas.width).toBe(GALLERY_ATLAS.cols * GALLERY_ATLAS.cell);
    expect(w.canvas.height).toBe(GALLERY_ATLAS.rows * GALLERY_ATLAS.cell);
    expect(w.canvas.width * w.canvas.height * 4).toBeLessThanOrEqual(4 * 1024 * 1024);
    const draws = w.calls.filter((c) => c.op === "drawImage");
    expect(draws.length).toBe(5);
    for (const [k, c] of draws.entries()) {
      const [, , , sw, sh, , , dw, dh] = c.args as number[];
      expect(dw).toBe(GALLERY_ATLAS.cell);
      expect(dh).toBe(GALLERY_ATLAS.cell);
      const f = w.d.frames()[k];
      const m = (GALLERY_HANG.bar + GALLERY_HANG.mat) * 2;
      expect(sw / sh).toBeCloseTo((f.x1 - f.x0 - m) / (f.y1 - f.y0 - m), 6);
    }
  });

  it("shows a quiet card and no empty frames when there are no drawings, or BlackShard is out of reach", async () => {
    for (const list of [async () => [], async () => Promise.reject(new Error("502"))]) {
      const w = wall(list);
      await w.d.wake();
      expect(w.d.state()).toBe("none");
      expect(w.d.frames()).toEqual([]);
      expect(quads(w.d.group)).toBe(1);
      expect(pictures(w.d.group).visible).toBe(true);
      const text = w.calls.filter((c) => c.op === "fillText").map((c) => c.args[0]);
      expect(text).toContain("No works yet");
    }
  });

  it("follows the drawings as they change: new ones are hung on the next look, and the card returns when none are left", async () => {
    let now: Hung[] = [];
    const w = wall(async () => now);
    w.d.update(0);
    await w.d.wake();
    expect(w.d.state()).toBe("none");
    now = DRAWINGS.slice(0, 2);
    w.d.update(GALLERY_ATLAS.poll - 1);
    expect(w.asked()).toBe(1);
    w.d.update(1);
    await w.d.wake();
    expect(w.asked()).toBe(2);
    expect(w.d.frames().map((f) => f.id)).toEqual(["d1", "d2"]);
    now = [];
    w.d.update(GALLERY_ATLAS.poll);
    await w.d.wake();
    expect(w.d.state()).toBe("none");
    expect(quads(w.d.group)).toBe(1);
  });

  it("hangs every frame, mat and picture on its panel without a face on another's plane, and nothing floats", async () => {
    const w = wall(async () => DRAWINGS.slice(0, 5));
    await w.d.wake();
    const panels = stationPlacements().filter((p) => p.kind === "galeri_drawing").map((p) => placed(p));
    const faces = facesOf([w.d.group, ...panels], { colours: true });
    expect(clashes(faces).map((c) => `${c.a} | ${c.b}`)).toEqual([]);
    const card = wall(async () => []);
    await card.d.wake();
    expect(clashes(facesOf([card.d.group, ...panels], { colours: true })).map((c) => `${c.a} | ${c.b}`)).toEqual([]);
  });
});

describe("the hall's doors", () => {
  const doors = data.features.filter((f) => f.kind === "door");

  it("has one entrance, a sliding glass door from the east room (the gate's side) onto the terrace", () => {
    expect(doors.length).toBe(1);
    const east = data.features.filter((f) => f.kind === "floor" && f.name === "galeri salon").sort((a, b) => b.box[0] - a.box[0])[0];
    expect(doors[0].box[0]).toBeGreaterThanOrEqual(east.box[0]);
    expect(doors[0].box[2]).toBeLessThanOrEqual(east.box[2]);
  });

  it("opens the door for the engram coming near and closes it behind, and for anything that passes through doors", () => {
    const layer = galeriScene(venue, { reducedMotion: true, list: async () => [] });
    const open = () => layer.doors!().map((d) => d.open);
    expect(open()).toEqual([0]);
    for (const [k, d] of layer.doors!().entries()) {
      layer.update!(0, 1, [{ x: d.center.x, y: d.center.y - 1.0 }]);
      expect(open()[k], `door ${k} opens for the engram`).toBe(1);
      layer.update!(0, 1, [{ x: d.center.x, y: d.center.y + 5 }]);
      expect(open()[k], `door ${k} shuts behind it`).toBe(0);
      const off = passThroughDoors("galeri-test", () => [{ x: d.center.x + 0.5, y: d.center.y + 1.2 }]);
      layer.update!(0, 1, []);
      expect(open()[k], `door ${k} opens for a robot passing through`).toBe(1);
      off();
      layer.update!(0, 1, []);
      expect(open()[k]).toBe(0);
    }
  });

  it("eases a door open over a few frames without reduced motion, its leaves sliding clear of the doorway", () => {
    const layer = galeriScene(venue, { reducedMotion: false, list: async () => [] });
    const d = layer.doors!()[0];
    let was = 0;
    for (let f = 0; f < 60; f++) {
      layer.update!(f / 60, 1 / 60, [{ x: d.center.x, y: d.center.y - 1 }]);
      const v = layer.doors!()[0].open;
      expect(v).toBeGreaterThanOrEqual(was);
      expect(v - was, "never a jump").toBeLessThan(0.2);
      was = v;
    }
    expect(was).toBeGreaterThan(0.99);
    // Open, the two leaves stand beside the doorway, leaving it clear for the body.
    const mine = layer.leaves!().filter((l) => l.door === d.name);
    expect(mine.length).toBe(2);
    const gap = [Math.max(...mine.filter((l) => (l.box[0] + l.box[2]) / 2 < d.center.x).map((l) => l.box[2])), Math.min(...mine.filter((l) => (l.box[0] + l.box[2]) / 2 > d.center.x).map((l) => l.box[0]))];
    expect(gap[1] - gap[0]).toBeGreaterThan((d.box[2] - d.box[0]) * 0.9);
  });
});

describe("the gallery's sounds", () => {
  it("are house sounds only: the pool's water and the hall's hush (the doors are every venue's door sound)", () => {
    for (const s of galeriSounds()) expect(soundById(s), s).toBeTruthy();
    expect(GALERI_SOUND.pool.sound).toBe("fountain-loop");
    expect(GALERI_SOUND.hush.sound).toBe("tone-quiet");
  });
});
