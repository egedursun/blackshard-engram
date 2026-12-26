import * as THREE from "three";
import { PATTERN } from "./wear-rules";

const KINDS: Record<string, number> = { striped: 1, checked: 2, dotted: 3, camo: 4 };

const VERTEX = `
varying vec3 vPatPos;
varying vec3 vPatNormal;
`;

const FRAGMENT = `
uniform int uPatKind;
uniform float uPatScale;
uniform vec3 uPatSecond;
uniform vec3 uPatThird;
varying vec3 vPatPos;
varying vec3 vPatNormal;
float patHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float patNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(patHash(i), patHash(i + vec3(1, 0, 0)), f.x), mix(patHash(i + vec3(0, 1, 0)), patHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(patHash(i + vec3(0, 0, 1)), patHash(i + vec3(1, 0, 1)), f.x), mix(patHash(i + vec3(0, 1, 1)), patHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec2 patPlane(vec3 p, vec3 n) {
  vec3 a = abs(n);
  if (a.x > a.y && a.x > a.z) return p.zy;
  if (a.y > a.z) return p.xz;
  return p.xy;
}
`;

const APPLY = `
#include <color_fragment>
{
  vec3 p = vPatPos / uPatScale;
  if (uPatKind == 1) {
    diffuseColor.rgb = mix(diffuseColor.rgb, uPatSecond, step(0.5, fract(p.y)) * step(abs(normalize(vPatNormal).y), ${PATTERN.level.toFixed(3)}));
  } else if (uPatKind == 2) {
    float a = step(0.5, fract(p.x + p.z));
    float b = step(0.5, fract(p.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, uPatSecond, clamp(a * 0.6 + b * 0.6, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, uPatThird, a * b * 0.7);
  } else if (uPatKind == 3) {
    vec2 q = patPlane(p, vPatNormal);
    vec2 cell = fract(q + vec2(0.5 * step(0.5, fract(floor(q.y) * 0.5)), 0.0)) - 0.5;
    diffuseColor.rgb = mix(diffuseColor.rgb, uPatSecond, 1.0 - step(${PATTERN.dot.toFixed(3)}, length(cell)));
  } else if (uPatKind == 4) {
    float n = patNoise(p * 0.9) * 0.65 + patNoise(p * 2.1 + 7.0) * 0.35;
    diffuseColor.rgb = mix(diffuseColor.rgb, uPatSecond, step(${PATTERN.camo[0].toFixed(3)}, n));
    diffuseColor.rgb = mix(diffuseColor.rgb, uPatThird, step(${PATTERN.camo[1].toFixed(3)}, n));
  }
}
`;

export function patterned(m: THREE.MeshStandardMaterial, kind: string, second: string, third: string): void {
  const k = KINDS[kind];
  if (!k) return;
  const scale = PATTERN.scale[kind as keyof typeof PATTERN.scale];
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPatKind = { value: k };
    shader.uniforms.uPatScale = { value: scale };
    shader.uniforms.uPatSecond = { value: new THREE.Color(second) };
    shader.uniforms.uPatThird = { value: new THREE.Color(third) };
    shader.vertexShader = VERTEX + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvPatPos = position;\nvPatNormal = normal;");
    shader.fragmentShader = FRAGMENT + shader.fragmentShader.replace("#include <color_fragment>", APPLY);
  };
  m.customProgramCacheKey = () => `pattern:${kind}`;
  m.userData.pattern = kind;
}
