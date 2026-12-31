import * as THREE from "three";
import { houseBounds, type Side } from "../house";
import { SKY_PERIOD, WINDOW_HEAD, WINDOW_SILL } from "../layout";
import { BRAND, GEM, NEBULA_SEASONS, PLANET_SEASONS } from "./theme";
import { ISO } from "./camera";
import type { SeasonMix } from "../protocol";
import { SEASONS } from "./daylight";

export const SKY_RADIUS = 60;
export const PLANET_RADIUS = 2.2;
export const MOON_RADIUS = 0.36;
export const ATMOSPHERE = 1.1;
export const MASK_PAD = 0.03;
export const MASK_OFFSET = 0.004;
export const MASK_ORDER = 20;

const bounds = houseBounds();
export const SKY_CENTRE = new THREE.Vector3((bounds[0] + bounds[2]) / 2, 0, (bounds[1] + bounds[3]) / 2);
// The planet rests framed whole across its width in the command room's north window, its moon beside it. It used to
// rest across the corridor's north pane and the command-room pane next to it, but the station's airlock took the
// corridor's window, leaving only a sliver of the planet at the command window's edge. This is the same orbit, 4.5
// degrees on (the same distance from SKY_CENTRE). The west wall's library window and the living room's glass wall
// could frame it across two panes again, but the living room would then draw the planet and its atmosphere and go
// over its draw-call budget (vite.config.ts ROOM_DRAWS); the command room drew them already.
export const PLANET_AT = new THREE.Vector3(10.77, -6.03, -9.96);
export const MOON_AT = new THREE.Vector3(12.5, -6.75, -9);
export const SUN = new THREE.Vector3(-15, 36, 21).normalize();
export const OUTSIDE_EDGE = new THREE.Vector2(bounds[0], bounds[1]);

const tone = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);

export const SKY_COLORS = {
  deep: new THREE.Color(0.005, 0.007, 0.022),
  high: new THREE.Color(0.012, 0.016, 0.05),
  nebulaA: tone(BRAND.violet, 0.16),
  nebulaB: tone(GEM.sea, 0.5),
  ocean: tone(GEM.indigo, 1.6).lerp(tone(GEM.teal, 0.9), 0.45),
  shallow: tone(GEM.sea, 1.0).lerp(tone(GEM.ice, 0.8), 0.25),
  cloud: new THREE.Color(0.86, 0.9, 0.96),
  night: new THREE.Color(0.008, 0.012, 0.035),
  air: tone(BRAND.cyan, 0.85).lerp(tone(BRAND.violet, 0.9), 0.3),
  moon: new THREE.Color(0.55, 0.56, 0.62),
  city: new THREE.Color(1.0, 0.72, 0.38).multiplyScalar(0.9),
  nebulaC: tone(BRAND.pink, 0.11),
  duskGlow: tone(GEM.hotPink, 0.05).lerp(tone(BRAND.warning, 0.04), 0.35),
  giantA: tone(BRAND.lavender, 0.62).lerp(tone(GEM.iris, 0.5), 0.25),
  giantB: tone(GEM.blush, 0.72).lerp(tone(BRAND.warning, 0.5), 0.2),
  ring: tone(GEM.mist, 0.5).lerp(tone(GEM.ice, 0.45), 0.3),
  galaxyCore: tone(GEM.blush, 0.55).lerp(tone(BRAND.foreground, 0.55), 0.5),
  shipHull: tone(BRAND.muted, 0.55),
  shipGlow: tone(BRAND.cyan, 1.1),
};

const DEG = Math.PI / 180;

export const BAND = { from: -150 * DEG, step: 7.5 * DEG, count: 32, half: 0.0112, rise: 0.62 };
export const BODIES = { count: 90, jitter: 0.1, lift: 0.35, size: [0.55, 0.9] as const, galaxy: 1.25, seed: 20261227, ring: [1.38, 2.2] as const, squash: 0.27 };
export const PLANET_KINDS = ["rock", "ice", "giant", "moon", "rose"] as const;
export const BODY_CELL = (Math.PI * 2) / BODIES.count;

export type Body = { az: number; lift: number; size: number; kind: number; galaxy: boolean; tilt: number };

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function skyBodies(): Body[] {
  const r = seeded(BODIES.seed);
  const kinds = [2, 0, 1, 3, 4, 2, 1, 0, 4, 3, 2, 1];
  let planet = 0;
  return Array.from({ length: BODIES.count }, (_, i) => {
    const galaxy = i % 2 === 1;
    const kind = galaxy ? 0 : kinds[planet++ % kinds.length];
    return {
      az: -Math.PI + (i + 0.5 + (r() - 0.5) * 2 * BODIES.jitter) * BODY_CELL,
      lift: (r() - 0.5) * 2 * BODIES.lift,
      size: BODIES.size[0] + r() * (BODIES.size[1] - BODIES.size[0]),
      kind,
      galaxy,
      tilt: (r() - 0.5) * 1.2,
    };
  });
}

export const PLANET_PALETTE: [THREE.Color, THREE.Color][] = [
  [tone(BRAND.lavender, 0.5), tone(GEM.iris, 0.42)],
  [tone(GEM.ice, 0.62), tone(GEM.sea, 0.6)],
  [SKY_COLORS.giantA, SKY_COLORS.giantB],
  [SKY_COLORS.moon, tone(BRAND.muted, 0.32)],
  [tone(BRAND.pink, 0.5), tone(GEM.wine, 0.6)],
];

export const skyAz = (d: THREE.Vector3) => Math.atan2(d.x, -d.z);
export const skyEl = (d: THREE.Vector3) => Math.asin(Math.max(-1, Math.min(1, d.y)));
export const METEOR = { every: 170, last: 1.3, travel: 0.075, slant: 0.3, tail: 0.03, width: 0.00035 };
export const SHIP = { every: 430, last: 52, travel: 0.14, slant: 0.03, size: 0.0007, fade: 0.1 };

function hash1(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export type SkyEvent = { k: number; at: number; progress: number };

export function skyEvent(kind: { every: number; last: number }, time: number, reducedMotion: boolean, salt = 0): SkyEvent | null {
  if (reducedMotion || time < 0) return null;
  const k = Math.floor(time / kind.every);
  const at = k * kind.every + hash1(k + salt) * (kind.every - kind.last);
  const progress = (time - at) / kind.last;
  return progress >= 0 && progress < 1 ? { k, at, progress } : null;
}

export type Opening = { side: Side; a: number; b: number; y0: number; y1: number };

export function skyAngle(time: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return -((time / SKY_PERIOD) % 1) * Math.PI * 2;
}

export function toSky(world: THREE.Vector3, angle: number): THREE.Vector3 {
  return world.clone().sub(SKY_CENTRE).applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
}

export function fromSky(local: THREE.Vector3, angle: number): THREE.Vector3 {
  return local.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle).add(SKY_CENTRE);
}

export function outside(p: THREE.Vector3): boolean {
  return p.x < OUTSIDE_EDGE.x || p.z < OUTSIDE_EDGE.y;
}

function sphereHit(origin: THREE.Vector3, dir: THREE.Vector3, centre: THREE.Vector3, radius: number): number | null {
  const oc = origin.clone().sub(centre);
  const b = oc.dot(dir);
  const c = oc.lengthSq() - radius * radius;
  const h = b * b - c;
  if (h < 0) return null;
  const s = Math.sqrt(h);
  const t0 = -b - s;
  const t1 = -b + s;
  return t0 > 0 ? t0 : t1 > 0 ? t1 : null;
}

export type SkySample = { direction: THREE.Vector3; planet: boolean; moon: boolean };

export function sampleSky(origin: THREE.Vector3, dir: THREE.Vector3, angle = 0): SkySample {
  const d = dir.clone().normalize();
  const far = sphereHit(origin, d, SKY_CENTRE, SKY_RADIUS);
  const hit = origin.clone().addScaledVector(d, far ?? SKY_RADIUS);
  const seen = (centre: THREE.Vector3, r: number) => {
    const t = sphereHit(origin, d, fromSky(centre.clone().sub(SKY_CENTRE), angle), r);
    return t !== null && outside(origin.clone().addScaledVector(d, t));
  };
  return { direction: toSky(hit, angle).normalize(), planet: seen(PLANET_AT, PLANET_RADIUS), moon: seen(MOON_AT, MOON_RADIUS) };
}

const common = `
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vView;
void main() {
  vLocal = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const noise = `
float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec3 hash33(vec3 p) {
  return vec3(hash3(p + 1.3), hash3(p + 7.1), hash3(p + 13.7));
}
float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), u.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), u.x), u.y);
  float b = mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), u.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise3(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}
`;

const outsideTest = `
uniform vec2 uEdge;
void clipInside() {
  if (vWorld.x > uEdge.x && vWorld.z > uEdge.y) discard;
}
`;

const finish = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

const skyFragment = `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uHigh;
uniform vec3 uNebA;
uniform vec3 uNebB;
uniform vec3 uNebC;
uniform vec3 uNebW;
uniform vec3 uDuskGlow;
uniform vec2 uLight;
uniform vec3 uSun;
uniform vec4 uBand[${BAND.count / 4}];
uniform vec4 uBodies[${BODIES.count}];
uniform vec3 uPal[${PLANET_KINDS.length * 2}];
uniform vec3 uRing;
uniform vec3 uGalaxyCore;
uniform float uSpin;
uniform vec4 uMeteor;
uniform vec3 uMeteorT;
uniform vec4 uShip;
uniform vec3 uShipT;
uniform vec3 uShipHull;
uniform vec3 uShipGlow;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vView;
${noise}
float layer(vec3 d, float scale, float density, float fade, out float hue) {
  vec3 p = d * scale;
  vec3 id = floor(p);
  float h = hash3(id);
  hue = hash3(id + 2.7);
  if (h > density) return 0.0;
  vec3 s = normalize(id + 0.15 + 0.7 * hash33(id)) * scale;
  float px = max(max(length(dFdx(p)), length(dFdy(p))), 1e-5);
  float r = length(p - s) / px;
  float b = 0.35 + 0.65 * pow(hash3(id + 5.3), 3.0);
  float tw = 0.74 + 0.26 * sin(uTime * (0.45 + h * 1.6) + h * 40.0);
  return exp(-r * r * 1.3) * b * tw * (1.0 - smoothstep(fade * 0.5, fade, px));
}
vec3 starTint(float h) {
  return h < 0.12 ? vec3(0.84, 0.76, 1.0) : h < 0.22 ? vec3(0.7, 0.94, 1.0) : h < 0.3 ? vec3(1.0, 0.78, 0.9) : h < 0.36 ? vec3(1.0, 0.88, 0.7) : vec3(0.9, 0.94, 1.0);
}
float bandEl(float azW) {
  float f = clamp((azW - ${BAND.from.toFixed(5)}) / ${BAND.step.toFixed(5)}, 0.0, ${(BAND.count - 1.001).toFixed(3)});
  int i = int(f);
  int j = i + 1;
  return mix(uBand[i / 4][i - (i / 4) * 4], uBand[j / 4][j - (j / 4) * 4], f - float(i));
}
float wrapPi(float a) {
  return mod(a + 3.14159265, 6.2831853) - 3.14159265;
}
vec3 planet(vec2 q, vec3 c, float az, float el, float kind, float aa, vec3 col) {
  float r2 = dot(q, q);
  int k = int(kind);
  vec3 a = uPal[k * 2];
  vec3 b = uPal[k * 2 + 1];
  float isGiant = step(1.5, kind) * step(kind, 2.5);
  vec2 t = vec2(0.95 * q.x + 0.31 * q.y, -0.31 * q.x + 0.95 * q.y);
  float rr = length(vec2(t.x, t.y / ${BODIES.squash.toFixed(3)}));
  float ring = isGiant * smoothstep(${BODIES.ring[0].toFixed(2)}, ${BODIES.ring[0].toFixed(2)} + aa * 4.0, rr) * (1.0 - smoothstep(${BODIES.ring[1].toFixed(2)} - aa * 4.0, ${BODIES.ring[1].toFixed(2)}, rr)) * (0.62 + 0.38 * sin(rr * 41.0));
  vec3 e1 = vec3(cos(az), 0.0, sin(az));
  vec3 e2 = vec3(-sin(az) * sin(el), cos(el), cos(az) * sin(el));
  float nz = sqrt(max(0.0, 1.0 - r2));
  vec3 n = e1 * q.x + e2 * q.y - c * nz;
  float lam = clamp(dot(n, uSun), 0.0, 1.0);
  float lat = t.y + 0.05 * sin(t.x * 4.0 + t.y * 9.0);
  float banded = 0.5 + 0.5 * sin(lat * (kind > 0.5 && kind < 2.5 ? 10.0 : 4.0) + 1.4 * sin(lat * 3.1));
  float mottle = noise3(n * 5.0 + kind * 7.0);
  vec3 surf = mix(a, b, kind > 2.5 && kind < 3.5 ? mottle : mix(banded, mottle, step(kind, 0.5) + step(3.5, kind) * 0.5));
  vec3 lit = surf * (0.16 + 0.84 * pow(lam, 0.85)) + b * 0.22 * pow(1.0 - nz, 2.0);
  float disc = 1.0 - smoothstep(1.0 - aa, 1.0, sqrt(r2));
  vec3 ringCol = uRing * (0.3 + 0.7 * clamp(dot(normalize(e1 * t.x + e2 * t.y), uSun) * 0.5 + 0.5, 0.0, 1.0));
  float front = step(t.y, 0.0);
  col = mix(col, ringCol, ring * (1.0 - front) * 0.8);
  col = mix(col, lit, disc);
  return mix(col, ringCol, ring * front * 0.8);
}
vec3 galaxy(vec2 q, float tilt, vec3 col) {
  float ct = cos(tilt);
  float st = sin(tilt);
  vec2 t = vec2(ct * q.x + st * q.y, (-st * q.x + ct * q.y) / 0.42);
  float r = length(t);
  if (r > 3.0) return col;
  float arms = 0.5 + 0.5 * cos(2.0 * atan(t.y, t.x) - 5.5 * log(r + 0.06));
  float g = exp(-r * r * 2.4) * (0.3 + 0.7 * arms * smoothstep(0.04, 0.35, r)) * 0.95;
  float core = exp(-r * r * 40.0);
  return col + mix(uNebA * 2.2 + uNebB * 0.6 + uNebC * 1.0, uGalaxyCore, core) * (g + core * 1.2);
}
vec3 bodies(vec3 d, float azL, float el, vec3 col, float px) {
  float cell = floor((azL + 3.14159265) / ${BODY_CELL.toFixed(6)});
  for (int k = -1; k <= 1; k++) {
    float c = mod(cell + float(k) + ${BODIES.count.toFixed(1)}, ${BODIES.count.toFixed(1)});
    vec4 B = uBodies[int(c)];
    float elB = bandEl(wrapPi(B.x - uSpin)) + B.y * ${BAND.half.toFixed(5)};
    float ce = cos(elB);
    vec2 off = vec2(wrapPi(azL - B.x) * ce, el - elB);
    if (B.w < 0.0) {
      col = galaxy(off / max(${(BAND.half * BODIES.galaxy).toFixed(5)} * B.z, px * 11.0), -B.w - 1.0, col);
      continue;
    }
    float r = min(max(${BAND.half.toFixed(5)} * B.z, px * 8.0), ${BAND.half.toFixed(5)});
    if (dot(off, off) > r * r * 5.0) continue;
    vec3 cdir = vec3(sin(B.x) * ce, sin(elB), -cos(B.x) * ce);
    col = planet(off / r, cdir, B.x, elB, B.w, px / r * 1.5 + 0.01, col);
  }
  return col;
}
void main() {
  vec3 d = normalize(vLocal);
  float px = max(length(fwidth(d)), 1e-5);
  float day = uLight.x;
  float dusk = uLight.y;
  vec3 col = mix(uDeep, uHigh, smoothstep(-0.9, 0.6, d.y)) * (1.0 + 0.25 * day);
  vec3 bandN = normalize(vec3(-0.3, 0.9, -0.32));
  float band = exp(-pow(dot(d, bandN) * 2.6, 2.0));
  float azL = atan(d.x, -d.z);
  float el = asin(clamp(d.y, -1.0, 1.0));
  float wash = exp(-pow((el - bandEl(wrapPi(azL - uSpin))) / ${(BAND.half * 2.6).toFixed(5)}, 2.0));
  float n1 = fbm3(d * 2.2 + vec3(3.0, 1.0, 7.0));
  float n2 = fbm3(d * 4.1 + vec3(9.0, 4.0, 2.0));
  float glow = band * 1.0 + wash * 0.3;
  col += (uNebA * uNebW.x * pow(n1, 3.0) * 2.6 + uNebB * uNebW.y * pow(n2, 3.2) * 2.0 + uNebC * uNebW.z * pow(n1 * n2 * 1.7, 2.6) * 1.6) * glow;
  float c1 = noise3(d * 9.0 + vec3(1.7, 4.2, 0.3));
  float c2 = noise3(d * 23.0 + vec3(5.0, 1.0, 2.0));
  float cl = c1 * 0.65 + c2 * 0.35;
  col += (uNebA * uNebW.x * smoothstep(0.3, 0.85, cl) * 2.4 + uNebB * uNebW.y * smoothstep(0.5, 0.95, c1 * 0.5 + n2 * 0.5) * 0.9 + uNebC * uNebW.z * smoothstep(0.55, 0.95, c2 * 0.6 + n1 * 0.4) * 2.6) * wash;
  col += uDuskGlow * dusk * wash * (0.35 + 0.65 * n2);
  float hA;
  float hB;
  float hC;
  float sA = layer(d, 60.0, 0.3, 0.6, hA);
  float sB = layer(d, 150.0, 0.22, 0.45, hB);
  float sC = layer(d, 320.0, 0.16, 0.3, hC);
  col += (starTint(hA) * sA * 2.3 + starTint(hB) * sB * 1.3 + starTint(hC) * sC * 0.8) * (1.0 - 0.3 * day);
  col = bodies(d, azL, el, col, px);
  if (uMeteor.w > 0.0) {
    vec3 v = d - uMeteor.xyz;
    float al = dot(v, uMeteorT);
    float perp = length(v - uMeteorT * al);
    float w = max(px * 1.1, ${METEOR.width.toFixed(5)});
    float trail = step(-${METEOR.tail.toFixed(4)}, al) * step(al, 0.0) * pow(max(1.0 + al / ${METEOR.tail.toFixed(4)}, 0.0), 2.2);
    col += vec3(0.82, 0.95, 1.0) * (exp(-perp * perp / (w * w)) * trail + exp(-dot(v, v) / (w * w * 3.0)) * 1.4) * uMeteor.w;
  }
  if (uShip.w > 0.0) {
    vec3 v = d - uShip.xyz;
    float S = max(${SHIP.size.toFixed(5)}, px * 1.25);
    vec3 side = cross(uShip.xyz, uShipT);
    float u = dot(v, uShipT) / S;
    float h = dot(v, side) / S;
    float hull = step(abs(u), 2.4) * step(abs(h), 0.55) + step(abs(u + 0.4), 1.0) * step(abs(h), 1.25);
    col = mix(col, uShipHull * (0.35 + 0.65 * step(0.0, h)), min(hull, 1.0) * uShip.w);
    float eng = exp(-((u + 2.9) * (u + 2.9) + h * h * 5.0) * 1.6);
    float trail = step(u, -2.9) * exp(-h * h * 9.0) * exp(min(u + 2.9, 0.0) * 0.3) * 0.25;
    float strobe = step(0.93, fract(uTime * 0.7)) * exp(-((u - 2.6) * (u - 2.6) + h * h) * 3.0);
    col += (uShipGlow * (eng * 1.3 + trail) + vec3(1.0, 0.96, 0.9) * strobe * 1.6) * uShip.w;
  }
  gl_FragColor = vec4(col, 1.0);
  ${finish}
}
`;

const planetFragment = `
uniform vec3 uSun;
uniform vec3 uOcean;
uniform vec3 uShallow;
uniform vec3 uCloud;
uniform vec3 uNight;
uniform vec3 uAir;
uniform vec3 uLand;
uniform vec3 uLandHigh;
uniform vec3 uCity;
uniform float uSnow;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vView;
${noise}
${outsideTest}
void main() {
  clipInside();
  vec3 n = normalize(vLocal);
  float lam = dot(n, uSun);
  float day = smoothstep(-0.12, 0.35, lam);
  float warp = fbm3(n * 3.0 + 4.0);
  float bands = fbm3(vec3(n.x * 1.6, n.y * 7.0 + warp * 1.4, n.z * 1.6) * 1.3);
  vec3 surf = mix(uOcean, uShallow, smoothstep(0.3, 0.75, bands));
  float rise = fbm3(n * 1.7 + vec3(11.0, 3.0, 5.0)) + 0.18 * warp;
  float land = smoothstep(0.6, 0.63, rise);
  float relief = fbm3(n * 6.0 + 2.0);
  vec3 ground = mix(uLand, uLandHigh, smoothstep(0.35, 0.7, relief));
  surf = mix(surf, ground, land);
  float lat = abs(n.y) + 0.12 * (relief - 0.5);
  float line = 1.0 - uSnow;
  float snow = smoothstep(line - 0.04, line + 0.03, lat) * (0.55 + 0.45 * land);
  surf = mix(surf, vec3(0.93, 0.96, 1.0), snow);
  float clouds = smoothstep(0.55, 0.78, fbm3(n * 4.5 + vec3(2.0, 0.0, 5.0)));
  surf = mix(surf, uCloud, clouds * 0.6);
  vec3 col = mix(uNight, surf * (0.06 + 0.82 * pow(clamp(lam, 0.0, 1.0), 0.85)), day);
  float lights = smoothstep(0.55, 0.85, noise3(n * 70.0)) * smoothstep(0.45, 0.7, fbm3(n * 9.0 + 1.0));
  col += uCity * lights * land * (1.0 - snow) * (1.0 - clouds * 0.7) * (1.0 - day);
  float facing = clamp(normalize(vView).z, 0.0, 1.0);
  float rim = pow(1.0 - facing, 2.6);
  col += uAir * rim * (0.12 + 0.8 * day);
  gl_FragColor = vec4(col, 1.0);
  ${finish}
}
`;

const airFragment = `
uniform vec3 uSun;
uniform vec3 uAir;
uniform float uScale;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vView;
${outsideTest}
void main() {
  clipInside();
  float nz = clamp(normalize(vView).z, 0.0, 1.0);
  float rho = sqrt(max(0.0, 1.0 - nz * nz)) * uScale;
  float outer = rho > 1.0 ? pow(clamp(1.0 - (rho - 1.0) / (uScale - 1.0), 0.0, 1.0), 2.2) : 0.0;
  float inner = rho <= 1.0 ? smoothstep(0.82, 1.0, rho) * 0.55 : 0.0;
  float lit = clamp(dot(normalize(vLocal), uSun) * 0.75 + 0.35, 0.05, 1.0);
  gl_FragColor = vec4(uAir * (outer + inner) * lit * 0.55, 1.0);
  ${finish}
}
`;

const moonFragment = `
uniform vec3 uSun;
uniform vec3 uMoon;
uniform vec3 uNight;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vView;
${noise}
${outsideTest}
void main() {
  clipInside();
  vec3 n = normalize(vLocal);
  float lam = clamp(dot(n, uSun), 0.0, 1.0);
  float maria = smoothstep(0.45, 0.7, fbm3(n * 2.6 + 11.0));
  vec3 surf = uMoon * (1.0 - 0.3 * maria);
  vec3 col = uNight + surf * (0.05 + 0.95 * pow(lam, 0.8));
  gl_FragColor = vec4(col, 1.0);
  ${finish}
}
`;

function stencilled(m: THREE.ShaderMaterial): THREE.ShaderMaterial {
  m.stencilWrite = true;
  m.stencilRef = 1;
  m.stencilFunc = THREE.EqualStencilFunc;
  m.stencilFail = THREE.KeepStencilOp;
  m.stencilZFail = THREE.KeepStencilOp;
  m.stencilZPass = THREE.KeepStencilOp;
  return m;
}

function shader(fragment: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  return stencilled(new THREE.ShaderMaterial({ vertexShader: common, fragmentShader: fragment, uniforms: { uEdge: { value: OUTSIDE_EDGE.clone() }, ...uniforms }, ...extra }));
}

export function maskGeometry(openings: Opening[], wallT: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const plane = -wallT - MASK_OFFSET;
  for (const o of openings) {
    const a = o.a - MASK_PAD;
    const b = o.b + MASK_PAD;
    const y0 = o.y0 - MASK_PAD;
    const y1 = o.y1 + MASK_PAD;
    const quad =
      o.side === "top"
        ? [
            [a, y0, plane],
            [b, y0, plane],
            [b, y1, plane],
            [a, y1, plane],
          ]
        : [
            [plane, y0, b],
            [plane, y0, a],
            [plane, y1, a],
            [plane, y1, b],
          ];
    for (const k of [0, 1, 2, 0, 2, 3]) positions.push(...quad[k]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

export type SkyLook = { land: THREE.Color; landHigh: THREE.Color; snow: number; sunTurn: number; day: number; dusk: number; nebula: THREE.Vector3 };

const LANDS = SEASONS.map((s) => ({ land: new THREE.Color(PLANET_SEASONS[s].land), high: new THREE.Color(PLANET_SEASONS[s].high), snow: PLANET_SEASONS[s].snow }));

export function planetLook(mix: SeasonMix, turn: number, out: SkyLook = { land: new THREE.Color(), landHigh: new THREE.Color(), snow: 0, sunTurn: 0, day: 1, dusk: 0, nebula: new THREE.Vector3() }, light: { daylight: number; dusk: number } = { daylight: 1, dusk: 0 }): SkyLook {
  out.land.setRGB(0, 0, 0);
  out.landHigh.setRGB(0, 0, 0);
  out.nebula.set(0, 0, 0);
  out.snow = 0;
  SEASONS.forEach((s, i) => {
    const w = mix[s];
    out.land.r += LANDS[i].land.r * w;
    out.land.g += LANDS[i].land.g * w;
    out.land.b += LANDS[i].land.b * w;
    out.landHigh.r += LANDS[i].high.r * w;
    out.landHigh.g += LANDS[i].high.g * w;
    out.landHigh.b += LANDS[i].high.b * w;
    out.snow += LANDS[i].snow * w;
    out.nebula.x += NEBULA_SEASONS[s].violet * w;
    out.nebula.y += NEBULA_SEASONS[s].cyan * w;
    out.nebula.z += NEBULA_SEASONS[s].pink * w;
  });
  out.sunTurn = turn;
  out.day = light.daylight;
  out.dusk = light.dusk;
  return out;
}

export const SUN_AXIS = new THREE.Vector3().crossVectors(SUN, new THREE.Vector3(0, 1, 0)).normalize();

const UP = new THREE.Vector3(0, 1, 0);

export const LANE_MIN = 2;

export function skyBand(y = WINDOW_SILL + (WINDOW_HEAD - WINDOW_SILL) * BAND.rise, steps = 240): number[] {
  const view = ISO.clone().negate();
  const seen: [number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const f = k / steps;
    for (const p of [new THREE.Vector3(bounds[0] + (bounds[2] - bounds[0]) * f, y, bounds[1]), new THREE.Vector3(bounds[0], y, bounds[1] + (bounds[3] - bounds[1]) * f)]) {
      const d = sampleSky(p, view, 0).direction;
      seen.push([skyAz(d), skyEl(d)]);
    }
  }
  seen.sort((a, b) => a[0] - b[0]);
  return Array.from({ length: BAND.count }, (_, i) => {
    const az = BAND.from + i * BAND.step;
    if (az <= seen[0][0]) return seen[0][1];
    if (az >= seen[seen.length - 1][0]) return seen[seen.length - 1][1];
    const k = seen.findIndex((s) => s[0] >= az);
    const [a0, e0] = seen[k - 1];
    const [a1, e1] = seen[k];
    return e0 + ((e1 - e0) * (az - a0)) / Math.max(1e-9, a1 - a0);
  });
}

export function bandAt(band: number[], azWorld: number): number {
  const f = Math.min(Math.max((azWorld - BAND.from) / BAND.step, 0), BAND.count - 1.001);
  const i = Math.floor(f);
  return band[i] + (band[i + 1] - band[i]) * (f - i);
}

function bandUniform(band: number[]): THREE.Vector4[] {
  return Array.from({ length: band.length / 4 }, (_, i) => new THREE.Vector4(band[i * 4], band[i * 4 + 1], band[i * 4 + 2], band[i * 4 + 3]));
}

export function eventLanes(openings: Opening[]): THREE.Vector3[] {
  const view = ISO.clone().negate();
  return openings
    .filter((o) => o.b - o.a >= LANE_MIN)
    .map((o) => {
      const a = (o.a + o.b) / 2;
      const y = (o.y0 + o.y1) / 2;
      const p = o.side === "top" ? new THREE.Vector3(a, y, bounds[1]) : new THREE.Vector3(bounds[0], y, a);
      return sampleSky(p, view, 0).direction;
    });
}

export type Space = {
  group: THREE.Group;
  sky: THREE.Group;
  planet: THREE.Mesh;
  update(time: number): void;
  setSky(look: SkyLook): void;
  windows(): THREE.Box3[];
};

export function buildSpace(openings: Opening[], wallT: number, reducedMotion: boolean): Space {
  const group = new THREE.Group();
  group.name = "space";

  const maskMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  maskMat.stencilWrite = true;
  maskMat.stencilRef = 1;
  maskMat.stencilFunc = THREE.AlwaysStencilFunc;
  maskMat.stencilZPass = THREE.ReplaceStencilOp;
  const mask = new THREE.Mesh(maskGeometry(openings, wallT), maskMat);
  mask.name = "space.windows";
  mask.renderOrder = MASK_ORDER;
  mask.frustumCulled = false;
  group.add(mask);

  const sky = new THREE.Group();
  sky.name = "space.sky";
  sky.position.copy(SKY_CENTRE);
  group.add(sky);

  const C = SKY_COLORS;
  const time = { value: 0 };
  const sun = { value: SUN.clone() };
  const resting = planetLook({ winter: 0, spring: 0, summer: 1, autumn: 0 }, 0);
  const land = { value: resting.land.clone() };
  const landHigh = { value: resting.landHigh.clone() };
  const snow = { value: resting.snow };
  const nebula = { value: resting.nebula.clone() };
  const light = { value: new THREE.Vector2(1, 0) };
  const spin = { value: 0 };
  const meteor = { value: new THREE.Vector4() };
  const meteorT = { value: new THREE.Vector3() };
  const ship = { value: new THREE.Vector4() };
  const shipT = { value: new THREE.Vector3() };
  const starMat = shader(
    skyFragment,
    {
      uTime: time,
      uDeep: { value: C.deep },
      uHigh: { value: C.high },
      uNebA: { value: C.nebulaA },
      uNebB: { value: C.nebulaB },
      uNebC: { value: C.nebulaC },
      uNebW: nebula,
      uDuskGlow: { value: C.duskGlow },
      uLight: light,
      uSun: sun,
      uBand: { value: bandUniform(skyBand()) },
      uBodies: { value: skyBodies().map((b) => new THREE.Vector4(b.az, b.lift, b.size, b.galaxy ? -1 - b.tilt : b.kind)) },
      uPal: { value: PLANET_PALETTE.flat() },
      uRing: { value: C.ring },
      uGalaxyCore: { value: C.galaxyCore },
      uSpin: spin,
      uMeteor: meteor,
      uMeteorT: meteorT,
      uShip: ship,
      uShipT: shipT,
      uShipHull: { value: C.shipHull },
      uShipGlow: { value: C.shipGlow },
    },
    { side: THREE.BackSide, depthWrite: false },
  );
  const stars = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 64, 32), starMat);
  stars.name = "space.stars";
  stars.renderOrder = MASK_ORDER + 1;
  stars.frustumCulled = false;
  sky.add(stars);

  const local = (p: THREE.Vector3) => p.clone().sub(SKY_CENTRE);
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(PLANET_RADIUS, 64, 48),
    shader(planetFragment, { uSun: sun, uOcean: { value: C.ocean }, uShallow: { value: C.shallow }, uCloud: { value: C.cloud }, uNight: { value: C.night }, uAir: { value: C.air }, uLand: land, uLandHigh: landHigh, uCity: { value: C.city }, uSnow: snow }),
  );
  planet.name = "space.planet";
  planet.position.copy(local(PLANET_AT));
  planet.renderOrder = MASK_ORDER + 2;
  sky.add(planet);

  const air = new THREE.Mesh(
    new THREE.SphereGeometry(PLANET_RADIUS * ATMOSPHERE, 48, 32),
    shader(airFragment, { uSun: sun, uAir: { value: C.air }, uScale: { value: ATMOSPHERE } }, { blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  air.name = "space.atmosphere";
  air.position.copy(planet.position);
  air.renderOrder = MASK_ORDER + 4;
  sky.add(air);

  const moon = new THREE.Mesh(new THREE.SphereGeometry(MOON_RADIUS, 32, 20), shader(moonFragment, { uSun: { value: SUN.clone() }, uMoon: { value: C.moon }, uNight: { value: C.night } }));
  moon.name = "space.moon";
  moon.position.copy(local(MOON_AT));
  moon.renderOrder = MASK_ORDER + 3;
  sky.add(moon);

  const lanes = eventLanes(openings);
  const head = new THREE.Vector3();
  const along = new THREE.Vector3();
  const place = (kind: typeof METEOR | typeof SHIP, e: SkyEvent | null, salt: number, out: THREE.Vector4, dir: THREE.Vector3, alpha: number, t: number) => {
    if (!e || !lanes.length) {
      out.w = 0;
      return;
    }
    const lane = lanes[Math.floor(hash1(e.k * 3 + salt) * lanes.length) % lanes.length];
    const angle = skyAngle(t, false);
    const way = hash1(e.k * 5 + salt) < 0.5 ? -1 : 1;
    along.crossVectors(UP, lane).normalize().multiplyScalar(way).addScaledVector(UP, -kind.slant).normalize().applyAxisAngle(UP, -angle);
    head.copy(lane).applyAxisAngle(UP, -angle).addScaledVector(along, kind.travel * (e.progress - 0.5)).normalize();
    dir.copy(along);
    out.set(head.x, head.y, head.z, alpha);
  };

  return {
    group,
    sky,
    planet,
    update(t) {
      time.value = reducedMotion ? 0 : t;
      sky.rotation.y = skyAngle(t, reducedMotion);
      spin.value = sky.rotation.y;
      const m = skyEvent(METEOR, t, reducedMotion, 1);
      place(METEOR, m, 1, meteor.value, meteorT.value, m ? Math.pow(Math.sin(Math.PI * m.progress), 0.7) * 1.2 : 0, t);
      const s = skyEvent(SHIP, t, reducedMotion, 7);
      place(SHIP, s, 7, ship.value, shipT.value, s ? Math.min(1, s.progress / SHIP.fade, (1 - s.progress) / SHIP.fade) : 0, t);
    },
    setSky(look) {
      land.value.copy(look.land);
      landHigh.value.copy(look.landHigh);
      nebula.value.copy(look.nebula);
      light.value.set(look.day, look.dusk);
      snow.value = look.snow;
      sun.value.copy(SUN).applyAxisAngle(SUN_AXIS, look.sunTurn);
    },
    windows() {
      const pos = mask.geometry.getAttribute("position");
      const out: THREE.Box3[] = [];
      for (let i = 0; i + 5 < pos.count; i += 6) {
        const b = new THREE.Box3();
        for (let k = 0; k < 6; k++) b.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, i + k));
        out.push(b.applyMatrix4(mask.matrix));
      }
      return out;
    },
  };
}
