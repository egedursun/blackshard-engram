import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { Player } from "../../sfx/director";
import { DOORS } from "../../sfx/rules";

// The venues' sliding doors sound like the house doors (sfx/rules.ts DOORS): the open sound as a door starts to
// open, the close sound as it starts to shut, once per change of direction, at the door.
export type DoorCue = { door: number; sound: string };

export class DoorCues {
  private was: number[] = [];
  private dir: number[] = [];

  step(open: number[]): DoorCue[] {
    const out: DoorCue[] = [];
    open.forEach((v, k) => {
      const was = this.was[k];
      this.was[k] = v;
      if (was === undefined) return;
      const dir = v - was > DOORS.rising ? 1 : was - v > DOORS.rising ? -1 : 0;
      if (dir === 0 || dir === this.dir[k]) return;
      this.dir[k] = dir;
      out.push({ door: k, sound: dir > 0 ? DOORS.open : DOORS.close });
    });
    return out;
  }
}

export class DoorSound {
  private readonly player: Player;
  private readonly cues = new DoorCues();

  constructor(engine: AudioEngine, bank: SoundBank) {
    this.player = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), Math.random);
    void bank.load(DOORS.open);
    void bank.load(DOORS.close);
  }

  update(doors: { center: { x: number; y: number }; open: number }[], time: number): void {
    this.player.tick(time);
    for (const c of this.cues.step(doors.map((d) => d.open))) {
      const d = doors[c.door];
      this.player.once(c.sound, { x: d.center.x, z: d.center.y }, DOORS.gain);
    }
  }
}
