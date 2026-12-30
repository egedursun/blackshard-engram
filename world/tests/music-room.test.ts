import { describe, expect, it } from "vitest";
import { house, type Box } from "../src/house";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LATE_ROOMS, isLateRoom } from "../src/items/late";
import { angleGap, obstacleYaw, yawOf } from "../src/items/place";
import * as room from "../src/items/music-room";
import { ROOM_FACTS } from "../src/panel/rooms-data";
import { LAZY } from "../vite.config";

const R = house.rooms.muzik;
const inRoom = (b: Box) => b[0] >= R.x && b[2] <= R.x + R.w && b[1] >= R.y && b[3] <= R.y + R.h;
const mid = (b: Box) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

describe("the music room's furnishing", () => {
  it("turns every music stand's desk to the player of the instrument beside it", () => {
    const stands = house.obstacles.filter((o) => o.name === "nota sehpasi");
    expect(stands).toHaveLength(3);
    const players = house.items.filter((i) => i.room === "muzik" && ["violin", "flute", "guitar"].includes(i.item));
    for (const s of stands) {
      const [cx, cy] = mid(s.box);
      const near = players.reduce((a, b) => (Math.hypot(a.pose[0] - cx, a.pose[1] - cy) <= Math.hypot(b.pose[0] - cx, b.pose[1] - cy) ? a : b));
      expect(Math.hypot(near.pose[0] - cx, near.pose[1] - cy), near.id).toBeLessThan(1.2);
      expect(angleGap(obstacleYaw(s, "pose"), yawOf(near.pose[0] - cx, near.pose[1] - cy)), near.id).toBeLessThan(1e-6);
    }
    expect(new Set(stands.map((s) => players.find((p) => Math.hypot(p.pose[0] - mid(s.box)[0], p.pose[1] - mid(s.box)[1]) < 1.2)?.item))).toEqual(new Set(["violin", "flute", "guitar"]));
  });

  it("seats the listening chair facing the record shelf and keeps the shelf's front clear", () => {
    const [shelf] = house.items.filter((i) => i.item === "record_shelf");
    const [chair] = house.items.filter((i) => i.item === "listening_chair");
    expect(inRoom(shelf.box) && inRoom(chair.box)).toBe(true);
    const look = yawOf(chair.pose_look[0] - chair.pose[0], chair.pose_look[1] - chair.pose[1]);
    const [sx, sy] = mid(shelf.box);
    expect(angleGap(look, yawOf(sx - chair.pose[0], sy - chair.pose[1]))).toBeLessThan(0.5);
    const front: Box = [shelf.box[0] - 0.8, shelf.box[1], shelf.box[0], shelf.box[3]];
    const strict = (a: Box, b: Box) => a[0] < b[2] - 1e-6 && a[2] > b[0] + 1e-6 && a[1] < b[3] - 1e-6 && a[3] > b[1] + 1e-6;
    expect([...house.items, ...house.obstacles].filter((t) => strict(t.box, front)).map((t) => ("id" in t ? t.id : t.name))).toEqual([]);
  });

  it("lines only the two far walls the camera sees with the acoustic panels and posters", () => {
    const walls = house.obstacles.filter((o) => o.name === "akustik duvar");
    expect(walls.length).toBe(3);
    for (const w of walls) expect(w.box[0] <= R.x + 0.15 || w.box[1] <= R.y + 0.15, w.name).toBe(true);
  });

  it("loads its new pieces with the music room after startup, never in the startup registry", async () => {
    expect(isLateRoom("muzik")).toBe(true);
    const late = await LATE_ROOMS.muzik();
    for (const k of Object.keys(room.ITEMS)) expect(late.ITEMS[k], k).toBeDefined();
    for (const k of Object.keys(room.DECOR)) expect(late.DECOR[k], k).toBeDefined();
    expect(readFileSync(join(__dirname, "..", "src", "items", "catalog.ts"), "utf8")).not.toMatch(/from "\.\/music(-room)?"/);
    expect(LAZY.some((r) => r.test("/w/src/items/music-room.ts"))).toBe(true);
  });

  it("lists music among the music room's pastimes now that it has a record shelf", () => {
    const facts = ROOM_FACTS.find((r) => r.key === "muzik")!;
    expect(facts.pastimes).toEqual(expect.arrayContaining(["listen_music", "guitar", "violin", "piano", "harp", "flute"]));
  });
});
