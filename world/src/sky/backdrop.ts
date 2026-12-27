import { SCREEN_RIGHT, SCREEN_UP } from "../scene/camera";
import { BRAND, GEM, NEBULA_SEASONS, mixHex } from "../scene/theme";
import type { SeasonMix } from "../protocol";

export const BACKDROP = {
  id: "backdrop",
  delayMs: 1200,
  fadeMs: 2400,
  tile: 512,
  midStars: 70,
  seed: 20261227,
  glints: 13,
  glintSize: [7, 13] as const,
  twinkle: [5.5, 11] as const,
  parallax: { nebula: 0.35, stars: 0.9, glints: 1.6, planets: 0.6 },
  quantum: 0.25,
  nebula: { w: 224, h: 140, octaves: 4, scale: 3.2, day: 0.72, night: 1 },
  stars: { day: 0.6, night: 0.95 },
  dusk: 0.6,
  giant: { x: 0.83, y: 0.17, size: [40, 0.046, 74] as const, opacity: 0.86, tilt: -17, ring: 2.25, squash: 0.27 },
  moon: { x: 0.12, y: 0.8, size: [12, 0.015, 22] as const },
  galaxy: { x: 0.87, y: 0.87, w: 120, h: 36, tilt: -24 },
  meteor: { first: [45, 95] as const, every: [110, 260] as const, ms: 1100, length: 150, travel: 300, angle: [16, 30] as const },
  ship: { first: [160, 280] as const, every: [330, 560] as const, ms: 72000, drift: 0.12 },
};

export const BACKDROP_TONES = {
  violet: BRAND.violet,
  cyan: BRAND.cyan,
  pink: BRAND.pink,
  star: BRAND.foreground,
  starTints: [BRAND.lavender, GEM.ice] as const,
  giantBands: [mixHex(BRAND.lavender, GEM.iris, 0.22), mixHex(BRAND.lavender, GEM.blush, 0.4), mixHex(BRAND.lavender, BRAND.warning, 0.16), mixHex(BRAND.lavender, GEM.iris, 0.34), mixHex(BRAND.lavender, GEM.blush, 0.25)] as const,
  giantShade: BRAND.background,
  ring: mixHex(GEM.mist, GEM.ice, 0.3),
  moon: mixHex(BRAND.muted, GEM.mist, 0.35),
  galaxy: mixHex(GEM.blush, BRAND.foreground, 0.5),
  dusk: mixHex(GEM.hotPink, BRAND.warning, 0.3),
  meteor: mixHex(GEM.ice, BRAND.foreground, 0.5),
  hull: mixHex(BRAND.muted, BRAND.border, 0.45),
  engine: BRAND.cyan,
  nav: BRAND.destructive,
};

export type Rng = () => number;

export function rng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (r: Rng, range: readonly [number, number]) => range[0] + r() * (range[1] - range[0]);

export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${+a.toFixed(3)})`;
}

export type TileStar = { x: number; y: number; size: number; alpha: number; color: string };

export function midStars(seed = BACKDROP.seed, tile = BACKDROP.tile, count = BACKDROP.midStars): TileStar[] {
  const r = rng(seed);
  const out: TileStar[] = [];
  for (let i = 0; i < count; i++) {
    const tinted = r() < 0.24;
    out.push({ x: r() * tile, y: r() * tile, size: r() < 0.18 ? 2 : 1, alpha: 0.28 + r() * 0.5, color: tinted ? BACKDROP_TONES.starTints[Math.floor(r() * BACKDROP_TONES.starTints.length)] : BACKDROP_TONES.star });
  }
  return out;
}

export type Glint = { x: number; y: number; size: number; period: number; delay: number; color: string };

export function glints(seed = BACKDROP.seed + 1, count = BACKDROP.glints): Glint[] {
  const r = rng(seed);
  const tones = [BACKDROP_TONES.star, BACKDROP_TONES.star, ...BACKDROP_TONES.starTints];
  return Array.from({ length: count }, () => {
    const period = between(r, BACKDROP.twinkle);
    return { x: 0.03 + r() * 0.94, y: 0.03 + r() * 0.94, size: Math.round(between(r, BACKDROP.glintSize)) | 1, period, delay: -r() * period, color: tones[Math.floor(r() * tones.length)] };
  });
}

function lattice(seed: number): (x: number, y: number) => number {
  const r = rng(seed);
  const size = 64;
  const v = Float32Array.from({ length: size * size }, () => r());
  const at = (i: number, j: number) => v[(((j % size) + size) % size) * size + (((i % size) + size) % size)];
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const u = fx * fx * (3 - 2 * fx);
    const w = fy * fy * (3 - 2 * fy);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return a + (b - a) * w;
  };
}

export type NebulaField = { w: number; h: number; violet: Float32Array; cyan: Float32Array; pink: Float32Array };

export function nebulaField(w = BACKDROP.nebula.w, h = BACKDROP.nebula.h, seed = BACKDROP.seed): NebulaField {
  const n1 = lattice(seed + 11);
  const n2 = lattice(seed + 23);
  const fbm = (n: (x: number, y: number) => number, x: number, y: number) => {
    let s = 0;
    let a = 0.5;
    for (let o = 0; o < BACKDROP.nebula.octaves; o++) {
      s += a * n(x, y);
      x *= 2.03;
      y *= 2.03;
      a *= 0.5;
    }
    return s;
  };
  const violet = new Float32Array(w * h);
  const cyan = new Float32Array(w * h);
  const pink = new Float32Array(w * h);
  const k = BACKDROP.nebula.scale;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const u = i / w;
      const v = j / h;
      const across = v - (0.78 - 0.62 * u);
      const band = Math.exp(-across * across * 9);
      const a = fbm(n1, u * k * 1.6, v * k);
      const b = fbm(n2, u * k * 2.4 + 5, v * k * 1.5 + 3);
      const p = i + j * w;
      violet[p] = band * Math.pow(a, 2.4) * 1.5;
      cyan[p] = band * Math.pow(b, 2.8) * 1.4;
      pink[p] = band * Math.pow(a * b * 1.8, 2.4) * 1.2;
    }
  return { w, h, violet, cyan, pink };
}

export function seasonWeights(mix: SeasonMix): { violet: number; cyan: number; pink: number } {
  const out = { violet: 0, cyan: 0, pink: 0 };
  for (const s of Object.keys(NEBULA_SEASONS) as (keyof typeof NEBULA_SEASONS)[]) {
    out.violet += NEBULA_SEASONS[s].violet * mix[s];
    out.cyan += NEBULA_SEASONS[s].cyan * mix[s];
    out.pink += NEBULA_SEASONS[s].pink * mix[s];
  }
  return out;
}

export type SkyLight = { mix: SeasonMix; daylight: number; dusk: number; turn: number };

export type BackdropTone = { nebula: number; stars: number; dusk: number; violet: number; cyan: number; pink: number; lightX: number; lightY: number };

export function backdropTone(i: SkyLight): BackdropTone {
  const n = BACKDROP.nebula;
  const s = BACKDROP.stars;
  const golden = i.dusk * Math.min(1, 2 * i.daylight);
  const w = seasonWeights(i.mix);
  const peak = Math.max(w.violet, w.cyan, w.pink, 1);
  return {
    nebula: n.night + (n.day - n.night) * i.daylight,
    stars: s.night + (s.day - s.night) * i.daylight,
    dusk: golden * BACKDROP.dusk,
    violet: w.violet / peak,
    cyan: w.cyan / peak,
    pink: w.pink / peak,
    lightX: 50 - 26 * Math.cos(i.turn),
    lightY: 50 - 26 * Math.sin(i.turn) * 0.6 - 12,
  };
}

export type Pan = { x: number; y: number };

export function panOf(position: { x: number; y: number; z: number }, centre: { x: number; y: number; z: number }, out: Pan = { x: 0, y: 0 }): Pan {
  const dx = position.x - centre.x;
  const dy = position.y - centre.y;
  const dz = position.z - centre.z;
  out.x = dx * SCREEN_RIGHT.x + dy * SCREEN_RIGHT.y + dz * SCREEN_RIGHT.z;
  out.y = dx * SCREEN_UP.x + dy * SCREEN_UP.y + dz * SCREEN_UP.z;
  return out;
}

export function wrap(v: number, size: number): number {
  return ((v % size) + size) % size;
}

export type Backdrop = {
  root: HTMLElement;
  follow(position: { x: number; y: number; z: number }): void;
  sky(input: SkyLight): void;
  meteor(): void;
  ship(): void;
  dispose(): void;
};

export type BackdropOptions = { reducedMotion: boolean; centre: { x: number; y: number; z: number }; delayMs?: number; random?: Rng };

const CLASS = "bd";

function el(doc: Document, cls: string, parent: HTMLElement, tag = "div"): HTMLElement {
  const e = doc.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}

function paintNebula(doc: Document, field: NebulaField, values: Float32Array, hex: string): HTMLCanvasElement | null {
  const canvas = doc.createElement("canvas");
  canvas.width = field.w;
  canvas.height = field.h;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(field.w, field.h);
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const gg = (n >> 8) & 255;
  const b = n & 255;
  for (let p = 0; p < values.length; p++) {
    const q = p * 4;
    img.data[q] = r;
    img.data[q + 1] = gg;
    img.data[q + 2] = b;
    img.data[q + 3] = Math.min(255, Math.round(values[p] * 100));
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

function starTile(doc: Document, dpr: number): Promise<string | null> {
  const canvas = doc.createElement("canvas");
  const k = Math.max(1, Math.min(2, Math.round(dpr)));
  canvas.width = canvas.height = BACKDROP.tile * k;
  const g = canvas.getContext("2d");
  if (!g) return Promise.resolve(null);
  for (const s of midStars()) {
    g.globalAlpha = s.alpha;
    g.fillStyle = s.color;
    g.fillRect(Math.round(s.x * k), Math.round(s.y * k), s.size * k, s.size * k);
  }
  return new Promise((ok) => {
    if (!canvas.toBlob) return ok(null);
    canvas.toBlob((blob) => ok(blob ? URL.createObjectURL(blob) : null), "image/png");
  });
}

function giant(doc: Document, parent: HTMLElement): HTMLElement {
  const T = BACKDROP_TONES;
  const G = BACKDROP.giant;
  const box = el(doc, `${CLASS}-giant`, parent);
  box.style.left = `${G.x * 100}%`;
  box.style.top = `${G.y * 100}%`;
  box.style.setProperty("--g", `clamp(${G.size[0]}px, ${G.size[1] * 100}vw, ${G.size[2]}px)`);
  box.style.setProperty("--tilt", `${G.tilt}deg`);
  box.style.setProperty("--ring", `${G.ring}`);
  box.style.setProperty("--squash", `${G.squash}`);
  box.style.opacity = `${G.opacity}`;
  const ring = (cls: string) => {
    const r = el(doc, `${CLASS}-ring ${cls}`, box);
    r.style.background = `radial-gradient(closest-side, transparent 60%, ${rgba(T.ring, 0.1)} 62%, ${rgba(T.ring, 0.4)} 70%, ${rgba(T.ring, 0.14)} 78%, ${rgba(T.ring, 0.36)} 80%, ${rgba(T.ring, 0.24)} 92%, transparent 97%)`;
  };
  ring("back");
  const body = el(doc, `${CLASS}-body`, box);
  const bands = T.giantBands;
  const stops = [0, 9, 14, 23, 29, 38, 46, 52, 61, 70, 76, 85, 92, 100];
  const band = stops
    .slice(0, -1)
    .map((s, k) => `${bands[k % bands.length]} ${s}% ${stops[k + 1]}%`)
    .join(", ");
  body.style.background = `radial-gradient(circle at var(--lx, 30%) var(--ly, 26%), ${rgba(T.star, 0.1)} 0, transparent 28%, ${rgba(T.giantShade, 0.55)} 54%, ${rgba(T.giantShade, 0.95)} 80%), linear-gradient(180deg, ${band})`;
  body.style.boxShadow = `0 0 calc(var(--g) * 0.24) ${rgba(BRAND.lavender, 0.14)}`;
  ring("front");
  return box;
}

function moon(doc: Document, parent: HTMLElement): HTMLElement {
  const M = BACKDROP.moon;
  const m = el(doc, `${CLASS}-moon`, parent);
  m.style.left = `${M.x * 100}%`;
  m.style.top = `${M.y * 100}%`;
  m.style.setProperty("--m", `clamp(${M.size[0]}px, ${M.size[1] * 100}vw, ${M.size[2]}px)`);
  m.style.background = `radial-gradient(circle at var(--lx, 30%) var(--ly, 26%), ${rgba(BACKDROP_TONES.moon, 0.95)} 0, ${rgba(BACKDROP_TONES.moon, 0.75)} 34%, ${rgba(BACKDROP_TONES.giantShade, 0.9)} 74%)`;
  return m;
}

function galaxy(doc: Document, parent: HTMLElement): HTMLElement {
  const X = BACKDROP.galaxy;
  const g = el(doc, `${CLASS}-galaxy`, parent);
  g.style.left = `${X.x * 100}%`;
  g.style.top = `${X.y * 100}%`;
  g.style.width = `${X.w}px`;
  g.style.height = `${X.h}px`;
  g.style.transform = `translate(-50%, -50%) rotate(${X.tilt}deg)`;
  g.style.background = `radial-gradient(closest-side, ${rgba(BACKDROP_TONES.galaxy, 0.55)} 0, ${rgba(BRAND.lavender, 0.2)} 22%, ${rgba(BRAND.violet, 0.08)} 58%, transparent 100%)`;
  return g;
}

export function mountBackdrop(doc: Document, options: BackdropOptions): Backdrop {
  const random = options.random ?? Math.random;
  const still = options.reducedMotion;
  doc.getElementById(BACKDROP.id)?.remove();
  const root = doc.createElement("div");
  root.id = BACKDROP.id;
  root.setAttribute("aria-hidden", "true");
  root.className = still ? `${CLASS}-still` : "";
  doc.body.prepend(root);
  const nebula = el(doc, `${CLASS}-layer ${CLASS}-nebula`, root);
  const stars = el(doc, `${CLASS}-layer ${CLASS}-stars`, root);
  const far = el(doc, `${CLASS}-layer ${CLASS}-far`, root);
  const glintBox = el(doc, `${CLASS}-layer ${CLASS}-glints`, root);
  const dusk = el(doc, `${CLASS}-layer ${CLASS}-dusk`, root);
  dusk.style.background = `linear-gradient(0deg, ${rgba(BACKDROP_TONES.dusk, 0.16)} 0%, ${rgba(BACKDROP_TONES.dusk, 0.05)} 32%, transparent 60%)`;
  dusk.style.opacity = "0";
  galaxy(doc, far);
  const planet = giant(doc, far);
  const moonEl = moon(doc, far);
  for (const g of glints()) {
    const e = el(doc, `${CLASS}-glint`, glintBox, "i");
    e.style.left = `${(g.x * 100).toFixed(2)}%`;
    e.style.top = `${(g.y * 100).toFixed(2)}%`;
    e.style.setProperty("--s", `${g.size}px`);
    e.style.setProperty("--c", g.color);
    e.style.setProperty("--d", `${g.period.toFixed(2)}s`);
    e.style.setProperty("--delay", `${g.delay.toFixed(2)}s`);
  }
  const channels: { el: HTMLCanvasElement; key: "violet" | "cyan" | "pink" }[] = [];
  let tone: BackdropTone | null = null;
  let tileUrl: string | null = null;
  let disposed = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (f: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!disposed) f();
    }, ms);
    timers.add(t);
  };

  const applyTone = () => {
    if (!tone) return;
    nebula.style.opacity = channels.length ? `${tone.nebula.toFixed(3)}` : "0";
    for (const c of channels) c.el.style.opacity = tone[c.key].toFixed(3);
    stars.style.opacity = tileUrl ? tone.stars.toFixed(3) : "0";
    glintBox.style.opacity = tone.stars.toFixed(3);
    dusk.style.opacity = tone.dusk.toFixed(3);
    for (const e of [planet.querySelector<HTMLElement>(`.${CLASS}-body`), moonEl]) {
      e?.style.setProperty("--lx", `${tone.lightX.toFixed(1)}%`);
      e?.style.setProperty("--ly", `${tone.lightY.toFixed(1)}%`);
    }
  };

  const build = () => {
    const field = nebulaField();
    for (const key of ["violet", "cyan", "pink"] as const) {
      const c = paintNebula(doc, field, field[key], BACKDROP_TONES[key]);
      if (!c) continue;
      nebula.appendChild(c);
      channels.push({ el: c, key });
    }
    void starTile(doc, doc.defaultView?.devicePixelRatio ?? 1).then((url) => {
      if (disposed) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      tileUrl = url;
      if (url) stars.style.backgroundImage = `url(${url})`;
      applyTone();
    });
    applyTone();
  };
  later(build, options.delayMs ?? BACKDROP.delayMs);

  const meteorEl = el(doc, `${CLASS}-meteor`, root);
  meteorEl.style.width = `${BACKDROP.meteor.length}px`;
  meteorEl.style.background = `linear-gradient(90deg, transparent, ${rgba(BACKDROP_TONES.meteor, 0.15)} 40%, ${rgba(BACKDROP_TONES.meteor, 0.95)})`;
  const shipEl = el(doc, `${CLASS}-ship`, root);
  shipEl.style.setProperty("--hull", BACKDROP_TONES.hull);
  shipEl.style.setProperty("--engine", BACKDROP_TONES.engine);
  shipEl.style.setProperty("--engine-soft", rgba(BACKDROP_TONES.engine, 0.35));
  shipEl.style.setProperty("--nav", BACKDROP_TONES.nav);

  const size = () => ({ w: root.clientWidth || doc.defaultView?.innerWidth || 1, h: root.clientHeight || doc.defaultView?.innerHeight || 1 });
  const shown = () => !doc.hidden;

  const meteor = () => {
    if (still || !shown() || typeof meteorEl.animate !== "function") return;
    const M = BACKDROP.meteor;
    const { w, h } = size();
    const way = random() < 0.5 ? -1 : 1;
    const angle = between(random, M.angle) * way;
    const x0 = w * (0.15 + random() * 0.7);
    const y0 = h * (0.06 + random() * 0.4);
    const rad = (angle * Math.PI) / 180;
    const dx = Math.cos(rad) * M.travel * way;
    const dy = Math.abs(Math.sin(rad)) * M.travel;
    const rot = way > 0 ? Math.abs(angle) : 180 - Math.abs(angle);
    const at = (x: number, y: number, s: number) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rot.toFixed(1)}deg) scaleX(${s})`;
    meteorEl.animate(
      [
        { transform: at(x0, y0, 0.25), opacity: 0 },
        { transform: at(x0 + dx * 0.2, y0 + dy * 0.2, 0.8), opacity: 1, offset: 0.2 },
        { transform: at(x0 + dx, y0 + dy, 1), opacity: 0 },
      ],
      { duration: M.ms, easing: "cubic-bezier(0.25, 0.6, 0.4, 1)" },
    );
  };

  const ship = () => {
    if (still || !shown() || typeof shipEl.animate !== "function") return;
    const S = BACKDROP.ship;
    const { w, h } = size();
    const way = random() < 0.5 ? -1 : 1;
    const y0 = h * (0.1 + random() * 0.55);
    const y1 = y0 + h * S.drift * (random() - 0.5);
    const from = way > 0 ? -40 : w + 40;
    const to = way > 0 ? w + 40 : -40;
    const flip = way > 0 ? 1 : -1;
    shipEl.animate(
      [
        { transform: `translate(${from}px, ${y0.toFixed(1)}px) scaleX(${flip})`, opacity: 0 },
        { opacity: 1, offset: 0.06 },
        { opacity: 1, offset: 0.94 },
        { transform: `translate(${to}px, ${y1.toFixed(1)}px) scaleX(${flip})`, opacity: 0 },
      ],
      { duration: S.ms, easing: "linear" },
    );
  };

  const schedule = (first: readonly [number, number], every: readonly [number, number], run: () => void) => {
    const go = () => {
      run();
      later(go, between(random, every) * 1000);
    };
    later(go, between(random, first) * 1000);
  };
  if (!still) {
    schedule(BACKDROP.meteor.first, BACKDROP.meteor.every, meteor);
    schedule(BACKDROP.ship.first, BACKDROP.ship.every, ship);
  }

  const pan: Pan = { x: 0, y: 0 };
  let seenX = NaN;
  let seenY = NaN;
  const P = BACKDROP.parallax;
  const q = BACKDROP.quantum;
  const shift = (e: HTMLElement, k: number, tile = 0) => {
    const x = -pan.x * k;
    const y = pan.y * k;
    const tx = tile ? wrap(x, tile) : x;
    const ty = tile ? wrap(y, tile) : y;
    e.style.transform = `translate3d(${(Math.round(tx / q) * q).toFixed(2)}px, ${(Math.round(ty / q) * q).toFixed(2)}px, 0)`;
  };

  return {
    root,
    follow(position) {
      if (still) return;
      panOf(position, options.centre, pan);
      if (Math.abs(pan.x - seenX) * P.glints < q && Math.abs(pan.y - seenY) * P.glints < q) return;
      seenX = pan.x;
      seenY = pan.y;
      shift(nebula, P.nebula);
      shift(stars, P.stars, BACKDROP.tile);
      shift(far, P.planets);
      shift(glintBox, P.glints);
    },
    sky(input) {
      tone = backdropTone(input);
      applyTone();
    },
    meteor,
    ship,
    dispose() {
      disposed = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      if (tileUrl) URL.revokeObjectURL(tileUrl);
      root.remove();
    },
  };
}
