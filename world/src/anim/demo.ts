import type { Demo } from "../view";
import { animScript, type Script } from "./scripts";
import { sceneScript } from "./scenes";

export function demoScript(d: Demo): Script {
  if (d.scene) return sceneScript(d.scene, d.bay);
  return animScript({ id: d.anim!, copy: d.copy, item: d.item, stop: d.stop, cut: d.cut, at: d.at, robot: d.robot });
}
