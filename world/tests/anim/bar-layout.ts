import type { HouseDoor, HouseItem, HouseObstacle, HouseWall } from "../../src/house";

export const BAR_ROOM = { x: 45.9, y: 0, w: 7.5, h: 9 };

export const BAR_DOOR: HouseDoor = { room: "bar", side: "alt", a: 48.95, b: 50.35 };

export const BAR_WALLS: HouseWall[] = [
  { box: [45.74, -0.16, 53.56, 0], outer: "top", height: "full" },
  { box: [53.4, -0.16, 53.56, 9.16], outer: "right", height: "cut" },
  { box: [45.74, 9, 48.95, 9.16], outer: null, height: "cut" },
  { box: [50.35, 9, 53.56, 9.16], outer: null, height: "cut" },
];

export const BAR_ITEMS: HouseItem[] = [
  {
    id: "bar_counter_1",
    item: "bar_counter",
    room: "bar",
    name: "bar tezgahı",
    box: [47.65, 1.66, 51.65, 2.26],
    stand: [48.55, 1.36],
    look: [48.55, 1.96],
    pose: [48.55, 1.36],
    pose_look: [48.55, 1.96],
    alt: { stand: [47.85, 3.35], pose: [48.25, 2.72], look: [48.25, 1.0] },
  },
];

export const BAR_DECOR: HouseObstacle[] = [
  { name: "bar rafi", box: [47.25, 0.16, 52.05, 0.61] },
  ...[48.25, 48.95, 49.65, 50.35, 51.05].map((x) => ({ name: "bar taburesi", box: [x - 0.22, 2.5, x + 0.22, 2.94] as [number, number, number, number] })),
];
