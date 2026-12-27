import { SWAY } from "./rules";

export type SwayShape = { settle: [number, number]; steady: number; grow: number; sag?: number; sagFrom?: number; breath?: number; tremor?: number; shake?: number };

export function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export function amplitude(hold: number, shape: SwayShape): number {
  const [peak, low] = shape.settle;
  if (hold < low) return 1 + (1 - Math.min(1, hold / low)) * (peak / low) * 1.6;
  if (hold < shape.steady) return 1;
  const over = (hold - shape.steady) / shape.grow;
  return 1 + over * over;
}

export function tremorAt(hold: number, shape: SwayShape): number {
  return (shape.tremor ?? SWAY.tremorShare) + (shape.shake ?? 0) * Math.max(0, hold - shape.steady);
}

export type Sway = (t: number, hold: number) => [number, number];

export function makeSway(seed: number, base: number, cap: number, shape: SwayShape, reduced = false): Sway {
  const rnd = seeded(seed);
  const phases = SWAY.freq.map(() => [rnd() * Math.PI * 2, rnd() * Math.PI * 2]);
  const breathPhase = rnd() * Math.PI * 2;
  return (t, hold) => {
    let x = 0;
    let y = 0;
    SWAY.freq.forEach((f, i) => {
      x += SWAY.weight[i] * Math.sin(Math.PI * 2 * f * t + phases[i][0]);
      y += SWAY.weight[i] * Math.sin(Math.PI * 2 * f * 1.07 * t + phases[i][1]);
    });
    y += (shape.breath ?? SWAY.breathShare) * Math.sin(Math.PI * 2 * SWAY.breath * t + breathPhase);
    if (!reduced) {
      const shake = tremorAt(hold, shape);
      x += shake * Math.sin(Math.PI * 2 * SWAY.tremorHz * t);
      y += shake * Math.sin(Math.PI * 2 * SWAY.tremorHz * 1.13 * t + 1);
    }
    const a = Math.min(cap, base * amplitude(hold, shape));
    let sag = 0;
    if (shape.sag && shape.sagFrom !== undefined && hold > shape.sagFrom) sag = -shape.sag * (hold - shape.sagFrom) * base * 0.15;
    return [x * a, y * a + sag];
  };
}
