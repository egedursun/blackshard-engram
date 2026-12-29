import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { Player } from "../../sfx/director";
import { ROBOT, STEPS } from "../../sfx/rules";
import { KITCHEN_SOUNDS } from "../../anim/kits/kafe/kitchen";

// The café robots' sounds, from the house sound set: a robot step for every stride they walk, a servo whine when
// they turn, the soft set-down when an order is taken from or put back on the pass or cleared from a table, and
// the kitchen's work (anim/kits/kafe/kitchen.ts kitchenMoments: machine, tap, kettle, blender, sizzle, pours).
// The guest-side sounds (chair, the order set on the table, cutlery, chewing, sips) are sfx/kafe.ts.
export const KAFE_ROBOT_SOUND = {
  stride: 0.55,
  turn: 0.9,
  servoGap: 0.8,
  set: { sound: "cup-set", gain: 0.18 },
  clear: { meal: "cutlery-2", drink: "glass-set", gain: 0.2 },
  anchor: "kafe-robot:",
};

export type RobotHeard = { id: string; x: number; y: number; heading: number; sounds: { sound: string; gain: number }[] };

export function kafeRobotSounds(): string[] {
  const K = KAFE_ROBOT_SOUND;
  return [...new Set([...STEPS.robot, ...ROBOT.servos, K.set.sound, K.clear.meal, K.clear.drink, ...KITCHEN_SOUNDS])];
}

type Track = { x: number; y: number; heading: number; walked: number; turned: number; step: number; servoAt: number };

export class KafeSound {
  private readonly player: Player;
  private readonly tracks = new Map<string, Track>();

  // `extra`: the sounds a place's own robots add to the café set (the bartender's ritual sounds).
  constructor(
    private readonly engine: AudioEngine,
    bank: SoundBank,
    extra: string[] = [],
  ) {
    this.player = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), Math.random);
    for (const id of new Set([...kafeRobotSounds(), ...extra])) void bank.load(id);
  }

  update(robots: RobotHeard[], time: number): void {
    const K = KAFE_ROBOT_SOUND;
    this.player.tick(time);
    for (const r of robots) {
      const at = { x: r.x, z: r.y };
      this.engine.place(`${K.anchor}${r.id}`, r.x, r.y);
      const t = this.tracks.get(r.id);
      if (!t) {
        this.tracks.set(r.id, { x: r.x, y: r.y, heading: r.heading, walked: 0, turned: 0, step: 0, servoAt: 0 });
        continue;
      }
      t.walked += Math.hypot(r.x - t.x, r.y - t.y);
      const d = Math.atan2(Math.sin(r.heading - t.heading), Math.cos(r.heading - t.heading));
      t.turned += Math.abs(d);
      t.x = r.x;
      t.y = r.y;
      t.heading = r.heading;
      if (t.walked >= K.stride) {
        t.walked -= K.stride;
        this.player.once(STEPS.robot[t.step++ % STEPS.robot.length], at, STEPS.robotGain);
      }
      if (t.turned >= K.turn && time >= t.servoAt) {
        t.turned = 0;
        t.servoAt = time + K.servoGap;
        this.player.once(ROBOT.servos[Math.floor(Math.random() * ROBOT.servos.length)], at, ROBOT.servoGain);
      }
      if (Math.abs(d) < 1e-3) t.turned = Math.max(0, t.turned - 0.05);
      for (const s of r.sounds) this.player.once(s.sound, at, s.gain);
    }
  }
}
