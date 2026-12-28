import type { AudioEngine, Source } from "../../audio/engine";
import type { DroneWorkKind } from "../../protocol/DroneWorkKind";
import type { SoundBank } from "../../sfx/bank";
import { soundById, trimOf } from "../../sfx/catalogue";
import { halt, Player, type Later } from "../../sfx/director";
import { SFX } from "../../sfx/rules";
import { DRONES, type Pose } from "./flight";

export const DRONE_SOUND = {
  buzz: { sound: "drone-buzz", gain: 0.3, reach: 14, fade: 0.6, rate: [0.94, 1.08] as [number, number] },
  dock: { sound: "robot-dock", gain: 0.32 },
  undock: { sound: "robot-undock", gain: 0.26 },
  mist: { sound: "spray-bottle", gain: 0.34, every: 1.4 },
  scan: { sound: "console-beep-1", gain: 0.22 },
  hologram: { sound: "hologram-hum", gain: 0.26, fade: 0.5 },
  anchor: "drone:",
};

export const WORK_SOUNDS: Record<DroneWorkKind, string | "SILENT"> = {
  mist: DRONE_SOUND.mist.sound,
  scan: DRONE_SOUND.scan.sound,
  hologram: DRONE_SOUND.hologram.sound,
  wave: "SILENT",
};

export function droneSounds(): string[] {
  return [DRONE_SOUND.buzz.sound, DRONE_SOUND.dock.sound, DRONE_SOUND.undock.sound, ...Object.values(WORK_SOUNDS).filter((s) => s !== "SILENT")];
}

class Buzz {
  private source: Source | null = null;
  private node: AudioBufferSourceNode | null = null;
  private stopped = false;

  constructor(
    private readonly engine: AudioEngine,
    bank: SoundBank,
    private readonly anchor: string,
  ) {
    const b = bank.ready(DRONE_SOUND.buzz.sound);
    if (b) this.begin(b);
    else void bank.load(DRONE_SOUND.buzz.sound).then((x) => x && !this.stopped && this.begin(x));
  }

  private begin(buffer: AudioBuffer): void {
    const ctx = this.engine.context();
    const meta = soundById(DRONE_SOUND.buzz.sound);
    if (!ctx || !meta) return;
    const source = this.engine.source(meta.category, { anchor: this.anchor, reach: DRONE_SOUND.buzz.reach });
    const input = source.input();
    if (!input) {
      source.dispose();
      return;
    }
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    node.loopStart = 0;
    node.loopEnd = Math.min(buffer.duration, meta.loop_seconds ?? meta.seconds);
    node.connect(input);
    this.engine.resume();
    node.start(0, Math.random() * node.loopEnd);
    source.setScale(0, 0);
    source.setScale(DRONE_SOUND.buzz.gain * trimOf(DRONE_SOUND.buzz.sound), DRONE_SOUND.buzz.fade);
    source.whenRebuilt(() => {
      if (this.stopped || this.source !== source) return;
      halt(node);
      source.dispose();
      this.source = null;
      this.node = null;
      this.begin(buffer);
    });
    this.source = source;
    this.node = node;
  }

  pace(speed: number): void {
    const ctx = this.engine.context();
    if (!this.node || !ctx) return;
    const [lo, hi] = DRONE_SOUND.buzz.rate;
    this.node.playbackRate.setTargetAtTime(lo + (hi - lo) * Math.min(1, speed / 0.9), ctx.currentTime, 0.2);
  }

  stop(later: Later): void {
    if (this.stopped) return;
    this.stopped = true;
    const { source, node } = this;
    if (!source) return;
    source.setScale(0, DRONE_SOUND.buzz.fade);
    later(() => {
      if (node) halt(node);
      source.dispose();
    }, (DRONE_SOUND.buzz.fade + SFX.restartGap) * 1000);
  }
}

type Track = { buzz: Buzz | null; docked: boolean; work: string | null; mistAt: number; hum: { stop(s?: number): void } | null; primed: boolean };

export class DroneSound {
  private readonly player: Player;
  private readonly tracks: Track[];

  constructor(
    private readonly engine: AudioEngine,
    private readonly bank: SoundBank,
    private readonly later: Later = (run, ms) => void setTimeout(run, ms),
  ) {
    this.player = new Player(engine, bank, later, Math.random);
    this.tracks = DRONES.docks.map(() => ({ buzz: null, docked: true, work: null, mistAt: 0, hum: null, primed: false }));
    for (const id of droneSounds()) void bank.load(id);
  }

  update(poses: Pose[], serverMs: number): void {
    const now = serverMs / 1000;
    this.player.tick(now);
    poses.forEach((p, k) => {
      const t = this.tracks[k];
      if (!t) return;
      const anchor = `${DRONE_SOUND.anchor}${k}`;
      this.engine.place(anchor, p.x, p.z);
      const at = { x: p.x, z: p.z };
      if (!t.primed) {
        t.primed = true;
        t.docked = p.docked;
      }
      if (p.docked !== t.docked) {
        if (p.docked) this.player.once(DRONE_SOUND.dock.sound, at, DRONE_SOUND.dock.gain);
        else this.player.once(DRONE_SOUND.undock.sound, at, DRONE_SOUND.undock.gain);
        t.docked = p.docked;
      }
      if (!p.docked && !t.buzz) t.buzz = new Buzz(this.engine, this.bank, anchor);
      if (p.docked && t.buzz) {
        t.buzz.stop(this.later);
        t.buzz = null;
      }
      t.buzz?.pace(p.speed);
      const key = p.work ? `${p.work.kind}:${p.work.start}` : null;
      if (key !== t.work) {
        t.hum?.stop(DRONE_SOUND.hologram.fade);
        t.hum = null;
        if (p.work?.kind === "scan") this.player.once(DRONE_SOUND.scan.sound, at, DRONE_SOUND.scan.gain);
        if (p.work?.kind === "hologram") {
          const aim = { x: p.work.aim[0], z: p.work.aim[1] };
          t.hum = this.player.loop(DRONE_SOUND.hologram.sound, aim, DRONE_SOUND.hologram.gain, DRONE_SOUND.hologram.fade);
        }
        t.mistAt = now;
        t.work = key;
      }
      if (p.work?.kind === "mist" && now >= t.mistAt) {
        this.player.once(DRONE_SOUND.mist.sound, at, DRONE_SOUND.mist.gain);
        t.mistAt = now + DRONE_SOUND.mist.every;
      }
    });
  }

  dispose(): void {
    for (const t of this.tracks) {
      t.buzz?.stop(this.later);
      t.buzz = null;
      t.hum?.stop(0);
      t.hum = null;
    }
  }
}
