import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house, houseBounds, inside, roomBox, type Box } from "../src/house";
import { KITCHEN_FIXTURES } from "../src/items/salon";
import { buildBuilding, doorInfos } from "../src/scene/building";

const center = (b: Box): [number, number] => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

function roomAt(x: number, y: number): string {
  for (const id of Object.keys(house.rooms)) if (inside(x, y, roomBox(id))) return id;
  return "koridor";
}

function kindsIn(room: string): string[] {
  const items = house.items.filter((i) => i.room === room);
  for (const i of items) expect(roomAt(...center(i.box)), i.id).toBe(room);
  return [...new Set(items.map((i) => i.item))].sort();
}

function decorIn(room: string): string[] {
  return [...new Set(house.obstacles.filter((o) => roomAt(...center(o.box)) === room).map((o) => o.name))].sort();
}

function copies(kind: string): number {
  return house.items.filter((i) => i.item === kind).length;
}

describe("rooms and their items (spec 16.1)", () => {
  it("puts the four cognitive items of each work room in that room, four copies each", () => {
    const rooms: Record<string, string[]> = {
      kutuphane: ["hologram", "light_table", "orb_bench", "orb_cabinet"],
      inceleme: ["editing_desk", "magnet_board", "mail_tube", "microfilm"],
      komuta: ["hacker_station", "kanban", "plasma_core", "switch_panel"],
      atolye: ["drawing_table", "synthesizer", "typewriter", "whiteboard"],
      lab: ["dna_helix", "scan_cabin"],
      gorusme: ["obsidian_table"],
    };
    for (const [room, kinds] of Object.entries(rooms)) {
      expect(kindsIn(room), room).toEqual(kinds);
      for (const k of kinds) expect(copies(k), k).toBe(4);
    }
  });

  it("furnishes the salon, the bedroom and the bathroom with their items and decor", () => {
    expect(kindsIn("salon")).toEqual([
      "armchair",
      "bookshelf",
      "coffee_machine",
      "coffee_table",
      "dining_table",
      "fridge",
      "glass_wall",
      "kitchen_island",
      "kitchen_sink",
      "music_player",
      "pantry",
      "plant_wall",
      "sofa",
      "swivel_chair",
      "synthesizer_food",
      "trash_bin",
      "tv",
    ]);
    expect(decorIn("salon")).toEqual(expect.arrayContaining(["lamba", "saksi", "tezgah"]));
    expect(KITCHEN_FIXTURES.map((f) => f.kind).sort()).toEqual(["hob", "sink"]);
    for (const f of KITCHEN_FIXTURES) expect(roomAt(...f.at), f.kind).toBe("salon");
    expect(kindsIn("yatak")).toEqual(["aquarium", "bed", "cryo_pod", "hanging_chair", "ironing_board", "mirror", "telescope", "vanity", "wardrobe", "wine_corner"]);
    expect(decorIn("yatak")).toEqual(expect.arrayContaining(["komodin", "puf", "saksi"]));
    expect(kindsIn("banyo")).toEqual(["laundry_basket", "shower", "toilet", "washbasin", "washing_machine"]);
    expect(decorIn("banyo")).toEqual(expect.arrayContaining(["havlu", "kuvet", "saksi"]));
    for (const k of [...kindsIn("salon"), ...kindsIn("yatak"), ...kindsIn("banyo")]) expect(copies(k), k).toBe(1);
  });

  it("gives the gym its five exercise items with the dumbbells beside the bench", () => {
    expect(kindsIn("spor")).toEqual(["jump_rope", "pull_up_bar", "punch_bag", "treadmill", "weight_bench"]);
    expect(decorIn("spor")).toEqual(expect.arrayContaining(["dambil", "havlu", "saksi"]));
  });

  it("puts the robot station, ten docks, the status board, the capsule tubes and the maintenance bench in the robot room", () => {
    expect(kindsIn("robot")).toEqual(["robot_bay", "robot_station"]);
    expect([copies("robot_station"), copies("robot_bay")]).toEqual([1, 10]);
    expect(decorIn("robot")).toEqual(expect.arrayContaining(["bakim", "durum panosu", "kapsul borulari"]));
  });

  it("keeps the corridor pastime items outside every room", () => {
    expect(kindsIn("koridor")).toEqual([
      "bench",
      "chess_table",
      "cleaning_closet",
      "console",
      "gallery",
      "garden_bench",
      "mop_dock",
      "planet_model",
      "planter",
      "sculpture",
      "showcase",
      "trash_chute",
      "water_wall",
      "window_seat",
    ]);
    const outside = house.items.filter((i) => roomAt(...center(i.box)) === "koridor");
    expect(outside.every((i) => i.room === "koridor")).toBe(true);
  });
});

describe("house layout (spec 16.2)", () => {
  it("is a single storey of about 68 x 62 metres", () => {
    for (const r of Object.values(house.rooms)) expect(Object.keys(r).sort()).toEqual(["h", "w", "x", "y"]);
    const rooms = Object.keys(house.rooms).map(roomBox);
    const inner = [Math.min(...rooms.map((b) => b[0])), Math.min(...rooms.map((b) => b[1])), Math.max(...rooms.map((b) => b[2])), Math.max(...rooms.map((b) => b[3]))];
    expect(Math.abs(inner[2] - inner[0] - 68.4)).toBeLessThan(0.5);
    expect(Math.abs(inner[3] - inner[1] - 61.64)).toBeLessThan(0.5);
    const outer = houseBounds();
    expect(Math.abs(outer[2] - outer[0] - 68.72)).toBeLessThan(0.5);
    expect(Math.abs(outer[3] - outer[1] - 61.96)).toBeLessThan(0.5);
  });

  it("places every room at the spec's coordinates and size", () => {
    const spec: Record<string, [number, number, number, number]> = {
      salon: [0, 12.16, 10, 9],
      yatak: [0, 24.32, 8.9, 7],
      banyo: [12.06, 24.32, 4.2, 7],
      spor: [19.42, 24.32, 6, 7],
      kutuphane: [0, 0, 12, 9],
      komuta: [15.17, 0, 14, 9],
      atolye: [32.34, 0, 14, 9],
      robot: [13.22, 12.16, 14.6, 9],
      inceleme: [31.04, 12.16, 14, 9],
      gorusme: [28.58, 24.32, 14, 7],
      lab: [45.74, 24.32, 12, 7],
      muzik: [48.2, 12.16, 7.5, 9],
      teras: [60.9, 24.32, 7.5, 7],
      bar: [49.5, 0, 7.5, 9],
      oyun: [43.4, 34.48, 12, 12],
      sinema: [28.24, 34.48, 12, 12],
      hobi: [13.08, 34.48, 12, 12],
      bowling: [0, 49.64, 12, 12],
      okculuk: [15.16, 49.64, 12, 12],
      sera: [30.32, 49.64, 12, 12],
      spa: [45.48, 49.64, 12, 12],
      makine: [58.86, 12.16, 9.54, 9],
      dans: [60.16, 0, 8.24, 9],
      karaoke: [60.64, 49.64, 7.76, 12],
      mutfak: [58.56, 34.48, 9.84, 9.84],
    };
    expect(Object.keys(house.rooms).sort()).toEqual(Object.keys(spec).sort());
    for (const [id, [x, y, w, h]] of Object.entries(spec)) expect(house.rooms[id], id).toEqual({ x, y, w, h });
  });

  it("sets the library, command and workshop side by side in the top row with shortcut doors between them", () => {
    const top = ["kutuphane", "komuta", "atolye"];
    for (const id of top) expect(house.rooms[id].y, id).toBe(0);
    const lowest = Math.max(...top.map((id) => house.rooms[id].y + house.rooms[id].h));
    const east = house.rooms.bar;
    expect(east.y, "bar").toBe(0);
    expect(east.x, "bar").toBeGreaterThanOrEqual(house.rooms.atolye.x + house.rooms.atolye.w);
    expect(house.rooms.dans.y, "dans").toBe(0);
    expect(house.rooms.dans.x, "dans").toBeGreaterThanOrEqual(east.x + east.w);
    for (const [id, r] of Object.entries(house.rooms)) if (![...top, "bar", "dans"].includes(id)) expect(r.y, id).toBeGreaterThan(lowest);
    const xs = top.map((id) => house.rooms[id].x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    const door = (room: string, side: string) => house.doors.find((d) => d.room === room && d.side === side);
    for (const [left, right] of [
      ["kutuphane", "komuta"],
      ["komuta", "atolye"],
    ]) {
      const out = door(left, "sağ");
      const into = door(right, "sol");
      expect(out, `${left} → ${right}`).toBeDefined();
      expect(into, `${right} ← ${left}`).toBeDefined();
      expect([into!.a, into!.b]).toEqual([out!.a, out!.b]);
      const gap: Box = [house.rooms[left].x + house.rooms[left].w, out!.a, house.rooms[right].x, out!.b];
      expect(roomAt(...center(gap))).toBe("koridor");
    }
  });

  it("groups the living rooms on the left of every row they share", () => {
    const living = ["salon", "yatak", "banyo", "spor"];
    const box = (id: string) => roomBox(id);
    for (const id of living) {
      const b = box(id);
      for (const other of Object.keys(house.rooms).filter((o) => !living.includes(o))) {
        const o = box(other);
        const sameRow = b[1] < o[3] && o[1] < b[3];
        if (sameRow) expect(b[2], `${id} left of ${other}`).toBeLessThanOrEqual(o[0]);
      }
    }
    expect(Math.min(...living.map((id) => box(id)[0]))).toBe(0);
  });

  it("marks every wall full or cut, full only for the top and left outer walls", () => {
    expect(house.walls.length).toBeGreaterThan(0);
    for (const [k, w] of house.walls.entries()) {
      expect(["full", "cut"], `wall ${k}`).toContain(w.height);
      expect(w.height === "full", `wall ${k} ${w.outer}`).toBe(w.outer === "top" || w.outer === "left");
    }
  });

  it("never moves, raises or lowers a wall as the character walks through the house", () => {
    const b = buildBuilding();
    const walls = (): THREE.Mesh[] => b.group.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && ["wall", "wall.top", "glass"].includes(o.name));
    const shot = () =>
      walls().map((m) => {
        const pos = m.geometry.getAttribute("position").array as ArrayLike<number>;
        let sum = 0;
        for (let i = 0; i < pos.length; i++) sum += pos[i] * ((i % 7) + 1);
        const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => [x.visible, x.opacity, x.transparent]);
        return [m.name, m.visible, m.position.toArray(), m.scale.toArray(), m.quaternion.toArray(), pos.length, sum, mats];
      });
    const before = shot();
    expect(before.length).toBeGreaterThan(0);
    const doors = doorInfos();
    const path = [...doors.map((d) => d.center), ...Object.keys(house.rooms).map((id) => ({ x: center(roomBox(id))[0], y: center(roomBox(id))[1] }))];
    let opened = 0;
    path.forEach((p, k) => {
      b.update(k, 1, [p]);
      opened += b.doorOpen().filter((o) => o > 0).length;
      expect(shot(), `at ${p.x}, ${p.y}`).toEqual(before);
    });
    expect(opened).toBeGreaterThan(0);
  });
});
