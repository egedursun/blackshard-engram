import * as THREE from "three";

export function haloMaterial(color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader:
      "uniform vec3 uColor; uniform float uStrength; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.2); gl_FragColor = vec4(uColor * a * uStrength, 1.0); }",
  });
}

export function boxHaloMaterial(color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader:
      "uniform vec3 uColor; uniform float uStrength; varying vec2 vUv; void main(){ vec2 q = abs(vUv - 0.5) * 2.0; float d = max(q.x, q.y); float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.0); gl_FragColor = vec4(uColor * a * uStrength, 1.0); }",
  });
}

const unit = new THREE.PlaneGeometry(1, 1);

export function halo(color: string): THREE.Mesh {
  const m = new THREE.Mesh(unit, haloMaterial(color));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

export function setHalo(m: THREE.Mesh, strength: number, color?: string): void {
  const u = (m.material as THREE.ShaderMaterial).uniforms;
  u.uStrength.value = strength;
  if (color) (u.uColor.value as THREE.Color).set(color);
}

export function fxMat(color: string, glow = 1.2, opacity = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: new THREE.Color(color),
    emissiveIntensity: glow,
    roughness: 0.4,
    metalness: 0,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
}

export function fade(m: THREE.Object3D, opacity: number): void {
  m.visible = opacity > 0.01;
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const mat = mesh.material as THREE.Material & { userData: { baseOpacity?: number } };
    if (mat.userData.baseOpacity === undefined) mat.userData.baseOpacity = mat.opacity;
    if (mesh.userData.baseShadow === undefined) mesh.userData.baseShadow = mesh.castShadow;
    mesh.castShadow = mesh.userData.baseShadow && opacity > 0.98 && mat.userData.baseOpacity >= 1;
    mat.transparent = true;
    mat.opacity = mat.userData.baseOpacity * opacity;
    mat.depthWrite = opacity > 0.98 && mat.userData.baseOpacity >= 1;
  });
}

export function cloneMaterials(root: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const map = new Map<string, THREE.Material>();
  const out: THREE.MeshStandardMaterial[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const src = mesh.material as THREE.Material;
    if ((src as THREE.ShaderMaterial).isShaderMaterial) return;
    let c = map.get(src.uuid);
    if (!c) {
      c = src.clone();
      map.set(src.uuid, c);
      if ((c as THREE.MeshStandardMaterial).isMeshStandardMaterial) out.push(c as THREE.MeshStandardMaterial);
    }
    mesh.material = c;
  });
  return out;
}
