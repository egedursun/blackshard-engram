// How far each tent's door flap is ghosted (by tent id, 0..1). The tent's fx sets it as it ghosts the tent's shell
// (anim/kits/kamp/tent.ts), and the flaps read it (station/kamp/flaps.ts), so a flap on a ghosted front gable fades
// with it. Kept apart from both so neither pulls the other's modules in.
const GHOSTS = new Map<string, number>();

export function tentGhost(id: string, k: number): void {
  GHOSTS.set(id, k);
}

export function ghostOfTent(id: string): number {
  return GHOSTS.get(id) ?? 0;
}
