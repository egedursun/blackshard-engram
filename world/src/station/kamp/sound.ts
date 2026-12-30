import type { AudioEngine } from "../../audio/engine";
import type { Point } from "../../audio/mix";
import type { SoundBank } from "../../sfx/bank";
import { Player } from "../../sfx/director";
import type { Loop } from "../../sfx/director";
import type { FireShown } from "./fire";

// The campfire's sound: a crackling wood fire (the CC0 loop `fire-crackle`, assets/sfx.json) placed at the pit, there
// while the fire burns and following it, loud with the flames, softer as it dies down to embers, gone when it is out.
export const CAMP_FIRE_SOUND = { sound: "fire-crackle", gain: 0.32, ember: 0.25, reach: 14, fade: 1.2, follow: 0.6, off: 0.02 };

export class CampFireSound {
  private readonly player: Player;
  private loop: Loop | null = null;

  constructor(
    engine: AudioEngine,
    bank: SoundBank,
    private readonly at: Point,
  ) {
    this.player = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), Math.random);
    void bank.load(CAMP_FIRE_SOUND.sound);
  }

  // How loud the fire is: its flames, and a little for the embers after.
  static level(shown: FireShown): number {
    return Math.min(1, Math.max(shown.flame, shown.ember * CAMP_FIRE_SOUND.ember));
  }

  update(shown: FireShown, time: number): void {
    const S = CAMP_FIRE_SOUND;
    this.player.tick(time);
    const k = CampFireSound.level(shown);
    if (k <= S.off) {
      this.loop?.stop(S.fade);
      this.loop = null;
      return;
    }
    if (!this.loop) this.loop = this.player.loop(S.sound, this.at, S.gain, S.fade, k, S.reach);
    else this.loop.duckTo(k, S.follow);
  }
}
