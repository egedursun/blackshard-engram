import * as THREE from "three";

const vertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragment = `
uniform vec2 uSize;
uniform float uTime;
varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

float stars(vec2 p, float scale, float threshold) {
  vec2 g = p * scale;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float h = hash(id);
  if (h < threshold) return 0.0;
  vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5;
  float d = length(f - o * 0.7);
  float b = (h - threshold) / (1.0 - threshold);
  float tw = 0.75 + 0.25 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
  return smoothstep(0.08 * (0.6 + b), 0.0, d) * b * tw;
}

void main() {
  vec2 p = vUv * uSize;
  vec3 deep = mix(vec3(0.012, 0.018, 0.045), vec3(0.03, 0.045, 0.1), vUv.y);
  float neb = fbm(p * 0.55 + vec2(3.0, 1.0));
  float band = exp(-pow((vUv.y - 0.35 - 0.25 * vUv.x) * 3.2, 2.0));
  vec3 col = deep + vec3(0.18, 0.1, 0.32) * pow(neb, 2.6) * band * 1.4 + vec3(0.05, 0.16, 0.24) * pow(fbm(p * 0.9 + 9.0), 3.0) * band;
  col += vec3(0.9, 0.95, 1.0) * stars(p, 9.0, 0.93);
  col += vec3(1.0, 0.92, 0.85) * stars(p + 13.0, 4.5, 0.965) * 1.4;
  col += vec3(0.8, 0.88, 1.0) * stars(p + 41.0, 18.0, 0.9) * 0.6;

  vec2 c = vec2(uSize.x * 0.8, uSize.y * -0.25);
  float r = uSize.y * 0.78;
  vec2 q = p - c;
  float d = length(q);
  if (d < r) {
    vec2 n2 = q / r;
    float z = sqrt(max(0.0, 1.0 - dot(n2, n2)));
    vec3 n = vec3(n2, z);
    vec3 L = normalize(vec3(-0.75, 0.55, 0.35));
    float lam = clamp(dot(n, L), 0.0, 1.0);
    float bands = fbm(vec2(n2.x * 2.0, n2.y * 9.0 + n2.x * 1.5) * 1.6);
    vec3 surf = mix(vec3(0.16, 0.36, 0.62), vec3(0.55, 0.78, 0.92), bands);
    surf = mix(surf, vec3(0.92, 0.96, 1.0), smoothstep(0.62, 0.8, fbm(n2 * 5.0 + 2.0)) * 0.7);
    vec3 planet = surf * (0.04 + 1.05 * pow(lam, 0.9));
    float rim = pow(1.0 - z, 3.0);
    planet += vec3(0.35, 0.6, 1.0) * rim * (0.25 + lam) * 0.9;
    planet += vec3(0.25, 0.45, 0.9) * pow(1.0 - z, 4.0) * 0.55;
    col = mix(col, planet, smoothstep(r, r - 0.01, d));
  }
  float atmo = smoothstep(r + uSize.y * 0.08, r, d) * step(r - 0.001, d);
  col += vec3(0.3, 0.55, 1.0) * atmo * 0.45;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function spaceMaterial(width: number, height: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { uSize: { value: new THREE.Vector2(width, height) }, uTime: { value: 0 } },
  });
}
