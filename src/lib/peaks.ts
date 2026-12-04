export function peaksFromSamples(samples: Float32Array, bins: number): number[] {
  if (samples.length === 0 || bins <= 0) return new Array(Math.max(0, bins)).fill(0);
  const perBin = Math.ceil(samples.length / bins);
  const out: number[] = [];
  for (let b = 0; b < bins; b++) {
    const start = b * perBin;
    const end = Math.min(samples.length, start + perBin);
    let peak = 0;
    for (let i = start; i < end; i++) {
      const v = Math.abs(samples[i]);
      if (v > peak) peak = v;
    }
    out.push(peak);
  }
  const max = out.reduce((m, v) => Math.max(m, v), 0);
  return max > 0 ? out.map((v) => v / max) : out;
}
