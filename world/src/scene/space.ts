import * as THREE from "three";
import { houseBounds, type Side } from "../house";
import { SKY_PERIOD } from "../layout";
import { BRAND, GEM, PLANET_SEASONS } from "./theme";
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
export const PLANET_AT = new THREE.Vector3(7.64, -6.03, -8);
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
};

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
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vView;
${noise}
float layer(vec3 d, float scale, float density, float fade) {
  vec3 p = d * scale;
  vec3 id = floor(p);
  float h = hash3(id);
  if (h > density) return 0.0;
  vec3 s = normalize(id + 0.15 + 0.7 * hash33(id)) * scale;
  float px = max(max(length(dFdx(p)), length(dFdy(p))), 1e-5);
  float r = length(p - s) / px;
  float b = 0.35 + 0.65 * pow(hash3(id + 5.3), 3.0);
  float tw = 0.8 + 0.2 * sin(uTime * (0.7 + h * 2.3) + h * 40.0);
  return exp(-r * r * 1.3) * b * tw * (1.0 - smoothstep(fade * 0.5, fade, px));
}
void main() {
  vec3 d = normalize(vLocal);
  vec3 col = mix(uDeep, uHigh, smoothstep(-0.9, 0.6, d.y));
  vec3 bandN = normalize(vec3(-0.3, 0.9, -0.32));
  float band = exp(-pow(dot(d, bandN) * 2.6, 2.0));
  float n1 = fbm3(d * 2.2 + vec3(3.0, 1.0, 7.0));
  float n2 = fbm3(d * 4.1 + vec3(9.0, 4.0, 2.0));
  col += uNebA * pow(n1, 3.0) * band * 2.6 + uNebB * pow(n2, 3.2) * band * 2.0;
  float stars = layer(d, 60.0, 0.3, 0.6) * 2.3 + layer(d, 150.0, 0.22, 0.45) * 1.3 + layer(d, 320.0, 0.16, 0.3) * 0.8;
  col += vec3(0.88, 0.93, 1.0) * stars;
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

export type SkyLook = { land: THREE.Color; landHigh: THREE.Color; snow: number; sunTurn: number };

const LANDS = SEASONS.map((s) => ({ land: new THREE.Color(PLANET_SEASONS[s].land), high: new THREE.Color(PLANET_SEASONS[s].high), snow: PLANET_SEASONS[s].snow }));

export function planetLook(mix: SeasonMix, turn: number, out: SkyLook = { land: new THREE.Color(), landHigh: new THREE.Color(), snow: 0, sunTurn: 0 }): SkyLook {
  out.land.setRGB(0, 0, 0);
  out.landHigh.setRGB(0, 0, 0);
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
  });
  out.sunTurn = turn;
  return out;
}

export const SUN_AXIS = new THREE.Vector3().crossVectors(SUN, new THREE.Vector3(0, 1, 0)).normalize();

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
  const starMat = shader(skyFragment, { uTime: time, uDeep: { value: C.deep }, uHigh: { value: C.high }, uNebA: { value: C.nebulaA }, uNebB: { value: C.nebulaB } }, { side: THREE.BackSide, depthWrite: false });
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

  return {
    group,
    sky,
    planet,
    update(t) {
      time.value = reducedMotion ? 0 : t;
      sky.rotation.y = skyAngle(t, reducedMotion);
    },
    setSky(look) {
      land.value.copy(look.land);
      landHigh.value.copy(look.landHigh);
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
