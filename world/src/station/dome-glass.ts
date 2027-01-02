import * as THREE from "three";

// The station dome's panes in first person (station/ceilings.ts): a faint tint that reads as glass, the night sky and
// its stars caught in it, and a brighter edge where the eye grazes the pane (a Fresnel term), so the vault reads as
// glass seen from under it, not as lines on the sky. One unlit shader, no textures, one draw call.
export function domeGlass(look: { tint: string; sky: string; base: number; edge: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "dome-glass",
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      tint: { value: new THREE.Color(look.tint) },
      sky: { value: new THREE.Color(look.sky) },
      base: { value: look.base },
      edge: { value: look.edge },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform vec3 sky;
      uniform float base;
      uniform float edge;
      varying vec3 vWorld;
      varying vec3 vNormal;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      void main() {
        vec3 v = normalize(vWorld - cameraPosition);
        vec3 n = normalize(vNormal);
        if (dot(n, v) > 0.0) n = -n;
        float f = pow(1.0 - abs(dot(n, v)), 3.0);
        vec3 r = reflect(v, n);
        // The sky caught in the pane: a soft gradient, and a sparse field of stars on the reflected direction.
        vec3 caught = mix(sky * 0.55, sky, clamp(r.y * 0.5 + 0.5, 0.0, 1.0));
        float star = step(0.9972, hash(floor(r * 160.0)));
        vec3 colour = tint * 0.5 + caught * (0.4 + 0.6 * f) + vec3(star) * 0.7;
        gl_FragColor = vec4(colour, clamp(base + edge * f + star * 0.2, 0.0, 0.55));
        #include <colorspace_fragment>
      }
    `,
  });
}
