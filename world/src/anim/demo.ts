import type { BodyType } from "../character/outfit";
import type { Demo } from "../view";
import { animScript, type Script } from "./scripts";
import { sceneScript } from "./scenes";

export function demoScript(d: Demo, body: BodyType = "male"): Script {
  if (d.scene) return sceneScript(d.scene, d.bay, body);
  return animScript({ id: d.anim!, copy: d.copy, item: d.item, stop: d.stop, cut: d.cut, at: d.at, robot: d.robot, partner: d.partner, body, seats: d.seats, book: d.book, track: d.track, dish: d.dish, under: d.under, tool: d.tool, setDown: d.setDown, board: d.board });
}
