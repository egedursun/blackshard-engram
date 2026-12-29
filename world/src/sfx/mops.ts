import type { Heard } from "../items/mops/layer";
import { inReach, type Loop, type Player } from "./director";
import { MOPS } from "./rules";

export const MOP_ANCHOR = "mop:";

export class MopSounds {
  private readonly hums = new Map<number, Loop>();
  private readonly strokes = new Map<number, number>();

  constructor(private readonly player: Player) {}

  frame(heard: Heard[], now: number, quiet = false, duck = 1): void {
    const level = quiet ? MOPS.hum.quiet : 1;
    const listener = this.player.engine.listenerAt();
    const here = new Set<number>();
    for (const h of heard) {
      here.add(h.robot);
      const anchor = `${MOP_ANCHOR}${h.robot}`;
      const at = { x: h.x, z: h.y };
      this.player.engine.place(anchor, h.x, h.y);
      const hum = this.hums.get(h.robot);
      const near = inReach(listener, { at, reach: MOPS.hum.reach }, hum !== undefined);
      if (h.moving && near && !hum) this.hums.set(h.robot, this.player.follow(MOPS.hum.sound, anchor, MOPS.hum.gain * level, MOPS.hum.fade, duck, MOPS.hum.reach, MOPS.hum.rate, MOPS.category));
      else if ((!h.moving || !near) && hum) {
        hum.stop(MOPS.hum.fade);
        this.hums.delete(h.robot);
      }
      if (!near) continue;
      const edge = h.edge === "dock" ? MOPS.chime : h.edge === "undock" ? MOPS.undock : h.edge === "scan" ? MOPS.scan : null;
      if (edge) this.player.once(edge.sounds[0], at, edge.gain * level * duck, undefined, undefined, MOPS.hum.reach, MOPS.category);
      if (h.kind === "mop" && h.moving) {
        const due = this.strokes.get(h.robot) ?? now;
        if (now >= due) {
          this.player.once(MOPS.stroke.sounds[0], at, MOPS.stroke.gain * level * duck, undefined, undefined, MOPS.hum.reach, MOPS.category);
          const [lo, hi] = MOPS.stroke.gap;
          this.strokes.set(h.robot, now + lo + this.player.random() * (hi - lo));
        }
      }
    }
    for (const [robot, loop] of this.hums)
      if (!here.has(robot)) {
        loop.stop(MOPS.hum.fade);
        this.hums.delete(robot);
      }
  }

  dispose(): void {
    for (const l of this.hums.values()) l.stop(0);
    this.hums.clear();
  }
}
