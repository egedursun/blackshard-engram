import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { Player, inReach, type Loop } from "../../sfx/director";
import { DOORS } from "../../sfx/rules";
import type { Box } from "../../house";

// The gallery's sounds, all from the house's set (no new sound): the reflection pool's quiet water (the house water
// wall's fountain loop, low), the hall's hush (the house's quiet room tone) while the listener is in or by the hall,
// and the house doors' slide as each glass door opens and closes. Footsteps on its stone and oak are the screen's
// footstep layer; the moves' own moments (sitting down on a bench or a seat, the slow steps round a sculpture) are
// sfx/rules.ts MOVE_CUES and STEPS.
export const GALERI_SOUND = {
  pool: { sound: "fountain-loop", gain: 0.1, reach: 8 },
  hush: { sound: "tone-quiet", gain: 0.12, reach: 9 },
  fade: 1.5,
  door: { gain: DOORS.gain * 0.8 },
};

type Ranged = { sound: string; at: { x: number; z: number }; gain: number; reach: number; loop: Loop | null };

export function galeriSounds(): string[] {
  return [GALERI_SOUND.pool.sound, GALERI_SOUND.hush.sound, DOORS.open, DOORS.close];
}

export class GaleriSound {
  private readonly player: Player;
  private readonly ranged: Ranged[];
  private was: number[] = [];
  private dir: number[] = [];

  constructor(
    engine: AudioEngine,
    bank: SoundBank,
    data: { walls: { box: Box }[]; features: { kind: string; box: Box }[] },
    private readonly doors: { center: { x: number; y: number } }[],
  ) {
    this.player = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), Math.random);
    for (const id of galeriSounds()) void bank.load(id);
    const centre = (b: Box) => ({ x: (b[0] + b[2]) / 2, z: (b[1] + b[3]) / 2 });
    const pool = data.features.find((f) => f.kind === "pool")?.box;
    const hall = data.walls.reduce<Box | null>((a, w) => (a ? [Math.min(a[0], w.box[0]), Math.min(a[1], w.box[1]), Math.max(a[2], w.box[2]), Math.max(a[3], w.box[3])] : w.box), null);
    const S = GALERI_SOUND;
    this.ranged = [...(pool ? [{ ...S.pool, at: centre(pool), loop: null }] : []), ...(hall ? [{ ...S.hush, at: centre(hall), loop: null }] : [])];
  }

  update(time: number, open: number[]): void {
    this.player.tick(time);
    const listener = this.player.engine.listenerAt();
    for (const r of this.ranged) {
      const near = inReach(listener, r, r.loop !== null);
      if (near && !r.loop) r.loop = this.player.loop(r.sound, r.at, r.gain, GALERI_SOUND.fade, 1, r.reach);
      else if (!near && r.loop) {
        r.loop.stop(GALERI_SOUND.fade);
        r.loop = null;
      }
    }
    open.forEach((v, k) => {
      const was = this.was[k];
      this.was[k] = v;
      if (was === undefined) return;
      const dir = v - was > DOORS.rising ? 1 : was - v > DOORS.rising ? -1 : 0;
      if (dir === 0 || dir === this.dir[k]) return;
      this.dir[k] = dir;
      const c = this.doors[k]?.center;
      if (c) this.player.once(dir > 0 ? DOORS.open : DOORS.close, { x: c.x, z: c.y }, GALERI_SOUND.door.gain);
    });
  }
}
