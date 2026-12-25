import { house, inside, roomBox } from "../house";
import type { Point } from "./mix";

const boxes = Object.keys(house.rooms).map((id) => ({ id, box: roomBox(id) }));

export function roomOf(p: Point): string | null {
  return boxes.find((r) => inside(p.x, p.z, r.box))?.id ?? null;
}
