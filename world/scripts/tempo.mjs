import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TEMPO = {
  rate: 22050,
  window: 1024,
  hop: 256,
  topHz: 8000,
  lift: 100,
  smooth: 0.5,
  lowBpm: 50,
  highBpm: 220,
  prior: 120,
  octave: 1,
  fold: [72, 144],
  span: 0.6,
  step: 0.005,
  phases: 96,
  near: 0.07,
  peaks: 0.1,
};

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a);
    const wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k;
        const q = p + len / 2;
        const tr = re[q] * cr - im[q] * ci;
        const ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

export function onsets(samples, rate = TEMPO.rate) {
  const { window: n, hop, topHz, lift, smooth } = TEMPO;
  const bins = Math.min(n / 2, Math.round((topHz * n) / rate));
  const hann = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  const frames = Math.max(0, Math.floor((samples.length - n) / hop) + 1);
  const raw = new Float64Array(frames);
  let last = new Float64Array(bins);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < n; i++) {
      re[i] = samples[f * hop + i] * hann[i];
      im[i] = 0;
    }
    fft(re, im);
    const now = new Float64Array(bins);
    let flux = 0;
    for (let k = 1; k < bins; k++) {
      now[k] = Math.log1p(lift * Math.hypot(re[k], im[k]));
      if (f > 0) flux += Math.max(0, now[k] - last[k]);
    }
    raw[f] = flux;
    last = now;
  }
  const fps = rate / hop;
  const half = Math.max(1, Math.round((smooth * fps) / 2));
  const env = new Float64Array(frames);
  let sum = 0;
  for (let i = 0; i < Math.min(frames, half); i++) sum += raw[i];
  for (let i = 0; i < frames; i++) {
    const add = i + half;
    const drop = i - half - 1;
    if (add < frames) sum += raw[add];
    if (drop >= 0) sum -= raw[drop];
    const count = Math.min(frames - 1, add) - Math.max(0, drop + 1) + 1;
    env[i] = Math.max(0, raw[i] - sum / count);
  }
  return { env, fps, lag: n / 2 / rate };
}

function at(env, x) {
  if (x < 0 || x >= env.length - 1) return 0;
  const i = Math.floor(x);
  const k = x - i;
  return env[i] * (1 - k) + env[i + 1] * k;
}

function correlate(env, lag) {
  let s = 0;
  const i0 = Math.ceil(lag);
  for (let i = i0; i < env.length; i++) s += env[i] * at(env, i - lag);
  return s / Math.max(1, env.length - i0);
}

export function roughBpm(env, fps) {
  const { lowBpm, highBpm, prior, octave } = TEMPO;
  let best = { bpm: prior, score: -Infinity };
  for (let bpm = lowBpm; bpm <= highBpm; bpm += 0.25) {
    const lag = (60 * fps) / bpm;
    const comb = correlate(env, lag) + 0.5 * correlate(env, lag * 2) + 0.5 * correlate(env, lag / 2);
    const weight = Math.exp(-0.5 * (Math.log2(bpm / prior) / octave) ** 2);
    const score = comb * weight;
    if (score > best.score) best = { bpm, score };
  }
  return best.bpm;
}

function grid(env, fps, bpm, phase, lag) {
  const period = (60 * fps) / bpm;
  let s = 0;
  let n = 0;
  for (let x = (phase - lag) * fps; x < env.length; x += period) {
    if (x < 0) continue;
    s += at(env, x);
    n++;
  }
  return n > 0 ? s / n : 0;
}

export function fit(env, fps, lag, around) {
  const { span, step, phases } = TEMPO;
  let best = { bpm: around, beat: 0, score: -Infinity };
  for (let bpm = around * (1 - span / 100); bpm <= around * (1 + span / 100); bpm *= 1 + step / 100) {
    const period = 60 / bpm;
    for (let p = 0; p < phases; p++) {
      const beat = (p / phases) * period;
      const score = grid(env, fps, bpm, beat, lag);
      if (score > best.score) best = { bpm, beat, score };
    }
  }
  const period = 60 / best.bpm;
  const fine = period / phases;
  for (let d = -fine; d <= fine; d += fine / 8) {
    const beat = (((best.beat + d) % period) + period) % period;
    const score = grid(env, fps, best.bpm, beat, lag);
    if (score > best.score) best = { ...best, beat, score };
  }
  return best;
}

export function folded(bpm, [lo, hi] = TEMPO.fold) {
  let b = bpm;
  while (b < lo) b *= 2;
  while (b >= hi) b /= 2;
  return b;
}

export function alignment(env, fps, lag, bpm, beat) {
  const { near, peaks } = TEMPO;
  const period = 60 / bpm;
  const list = [];
  for (let i = 1; i < env.length - 1; i++) if (env[i] > env[i - 1] && env[i] >= env[i + 1] && env[i] > 0) list.push({ t: i / fps + lag, v: env[i] });
  list.sort((a, b) => b.v - a.v);
  const top = list.slice(0, Math.max(1, Math.round(list.length * peaks)));
  const half = period / 2;
  const off = (t) => {
    const d = (((t - beat) % half) + half) % half;
    return Math.min(d, half - d);
  };
  const hit = top.filter((p) => off(p.t) <= near).length / top.length;
  const chance = Math.min(1, (2 * near) / half);
  const on = grid(env, fps, bpm, beat, lag);
  const offbeat = grid(env, fps, bpm, (beat + period / 4) % period, lag);
  return { hit, chance, contrast: offbeat > 0 ? on / offbeat : Infinity };
}

export function measure(samples, rate = TEMPO.rate) {
  const { env, fps, lag } = onsets(samples, rate);
  const rough = roughBpm(env, fps);
  const best = fit(env, fps, lag, folded(rough));
  const bpm = best.bpm;
  const period = 60 / bpm;
  const beat = ((best.beat % period) + period) % period;
  return { bpm, beat, ...alignment(env, fps, lag, bpm, beat) };
}

export function decode(file, rate = TEMPO.rate) {
  const run = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"], { maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`ffmpeg failed on ${file}: ${run.stderr}`);
  const buf = run.stdout;
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
}

export function stamped(text, id, m) {
  const head = text.indexOf(`"id": "${id}"`);
  if (head < 0) throw new Error(`no track ${id} in the manifest`);
  const close = text.indexOf("\n  }", head);
  const body = text.slice(head, close).replace(/\n\s*"(bpm|beat)": [^\n]*?,?(?=\n)/g, "");
  const seconds = body.match(/\n(\s*)"seconds": [^\n]*\n/);
  if (!seconds) throw new Error(`no seconds for ${id}`);
  const pad = seconds[1];
  const line = `${pad}"bpm": ${(Math.round(m.bpm * 1000) / 1000).toFixed(3)},\n${pad}"beat": ${(Math.round(m.beat * 1000) / 1000).toFixed(3)},\n`;
  const cut = seconds.index + seconds[0].length;
  return text.slice(0, head) + body.slice(0, cut) + line + body.slice(cut) + text.slice(close);
}

function main(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = resolve(here, "..");
  const manifest = join(root, "assets/music.json");
  const verify = argv.includes("--verify");
  const only = argv.filter((a) => !a.startsWith("--"));
  let text = readFileSync(manifest, "utf8");
  for (const t of JSON.parse(text).tracks) {
    if (t.genre === null) continue;
    if (only.length && !only.includes(t.id)) continue;
    const m = measure(decode(join(root, "assets/music", `${t.id}.opus`)));
    process.stdout.write(`${t.id}\t${m.bpm.toFixed(3)}\t${m.beat.toFixed(3)}\thit ${(m.hit * 100).toFixed(0)}% (chance ${(m.chance * 100).toFixed(0)}%)\tcontrast ${m.contrast.toFixed(2)}\n`);
    if (!verify) text = stamped(text, t.id, m);
  }
  JSON.parse(text);
  if (!verify) writeFileSync(manifest, text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
