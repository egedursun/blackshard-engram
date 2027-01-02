import type { DartView } from "../../../protocol";
import { loopCue, playCue, preloadCues, type LoopHandle } from "../skill3d/sound";

export const AIM_CUES = {
  dart: { id: "dart-thunk", gain: 0.9 },
  dartMiss: { id: "dart-thunk", gain: 0.55, rate: 0.85 },
  throw: { id: "arrow-whoosh", gain: 0.3, rate: 1.5 },
  bull: { id: "typewriter-bell", gain: 0.32 },
  nock: { id: "arrow-nock", gain: 0.5 },
  draw: { id: "bow-draw", gain: 0.55 },
  clicker: { id: "nail-clip", gain: 0.3, rate: 1.25 },
  loose: { id: "bow-release", gain: 0.8 },
  whoosh: { id: "arrow-whoosh", gain: 0.45 },
  hit: { id: "arrow-hit", gain: 0.6 },
  air: { id: "outdoor-air", gain: 0.25 },
  birds: { id: "birds-day", gain: 0.12 },
  rim: { id: "pingpong-hit", gain: 0.42, rate: 1.35 },
  bounce: { id: "pingpong-bounce", gain: 0.7 },
  floor: { id: "pingpong-bounce", gain: 0.42, rate: 0.82 },
  splash: { id: "water-step", gain: 0.5, rate: 1.55 },
  sip: { id: "sip", gain: 0.55 },
  cupSet: { id: "glass-set", gain: 0.32, rate: 1.25 },
} as const;

export const AIR_GAIN = { min: 0.12, max: 0.5, at: 6 };

export const BULL_RINGS = ["bull", "outer_bull"];

export function preloadDarts(): void {
  preloadCues([AIM_CUES.dart.id, AIM_CUES.throw.id, AIM_CUES.bull.id]);
}

export function preloadArchery(): void {
  preloadCues([AIM_CUES.nock.id, AIM_CUES.draw.id, AIM_CUES.clicker.id, AIM_CUES.loose.id, AIM_CUES.whoosh.id, AIM_CUES.hit.id, AIM_CUES.air.id, AIM_CUES.birds.id]);
}

export function preloadPong(): void {
  preloadCues([AIM_CUES.throw.id, AIM_CUES.rim.id, AIM_CUES.bounce.id, AIM_CUES.splash.id, AIM_CUES.sip.id, AIM_CUES.cupSet.id]);
}

export function cueDart(d: DartView): void {
  const c = d.ring === "miss" ? AIM_CUES.dartMiss : AIM_CUES.dart;
  playCue(c.id, { gain: c.gain, rate: "rate" in c ? c.rate : 1 });
  if (BULL_RINGS.includes(d.ring)) playCue(AIM_CUES.bull.id, { gain: AIM_CUES.bull.gain });
}

export function cue(name: keyof typeof AIM_CUES, o: { gain?: number; pan?: number } = {}): void {
  const c = AIM_CUES[name];
  playCue(c.id, { gain: o.gain ?? c.gain, rate: "rate" in c ? c.rate : 1, pan: o.pan });
}

export function ambience(): { set(wind: number): void; stop(): void } {
  const air: LoopHandle | null = loopCue(AIM_CUES.air.id, { gain: AIM_CUES.air.gain });
  const birds: LoopHandle | null = loopCue(AIM_CUES.birds.id, { gain: AIM_CUES.birds.gain });
  return {
    set(wind) {
      air?.set(AIR_GAIN.min + (AIR_GAIN.max - AIR_GAIN.min) * Math.min(1, wind / AIR_GAIN.at));
    },
    stop() {
      air?.stop();
      birds?.stop();
    },
  };
}
