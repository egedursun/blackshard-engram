import { animScript, type Script } from "./scripts";

export function sceneScript(name: string, _bay: number): Script {
  return animScript({ id: name });
}
