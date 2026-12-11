import * as THREE from "three";

import { createOrb } from "./orb.js";
import { BRAIN_META } from "./catalog";

const NCAT = BRAIN_META.ncat;
const NU = NCAT + 2;
const EMIT = 0.045;
const BIRTH = 0.55;
const REPLAY_REGION = 3;
const ORB_RATE = [0.5, 0.8, 1.2];
const ORB_CORE = 1.5;
const ORB_MNI = [0, 4, -40];
const ORB_R = 0.33;
const ORB_H = ORB_R / 0.6;
const ORB_POS = new THREE.Vector3(ORB_MNI[0] / 100, (ORB_MNI[2] - 6) / 100 + 0.02, -(ORB_MNI[1] + 18) / 100);

const PUSH_GLSL = `
  uniform vec3 uOrbP; uniform float uOrbR;
  vec3 orbPush(vec3 p){
    float w = uOrbR*.15, a = uOrbR + w; vec3 d = p - uOrbP; float r = length(d);
    if(uOrbR <= 0. || r >= a) return p;
    float rn = uOrbR + w*pow(r/a, a/w);
    return uOrbP + (r > 1e-5 ? d/r : vec3(0.,1.,0.))*rn;
  }
  vec3 orbPushN(vec3 p, vec3 n){
    if(uOrbR <= 0. || distance(p, uOrbP) >= uOrbR*1.15 + .01) return n;
    vec3 t1 = normalize(cross(n, abs(n.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.))), t2 = cross(n, t1);
    vec3 p0 = orbPush(p), m = cross(orbPush(p + t1*.004) - p0, orbPush(p + t2*.004) - p0);
    m = normalize(m); return dot(m, n) < 0. ? -m : m;
  }`;

const ADD = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

const HIDE = "gl_Position = vec4(2.,2.,2.,1.); gl_PointSize = 0.;";

const POINT_VS = `
  uniform float uPR, uRef, uFlareK, uTime, uFocusOn, uGhost, uFlare, uDeep, uShell, uOrbLight, uEmit, uBirth;
  uniform vec3 uPal[${NU}]; uniform vec3 uOrbC;
  uniform float uFrom[${NU}], uTo[${NU}], uT0[${NU}], uSpread[${NU}], uFocus[${NU}], uPulse[${NU}];
  ${PUSH_GLSL}
  attribute vec3 aNormal; attribute float aDepth, aCat, aRand, aT, aO;
  varying vec3 vC; varying float vA; varying float vS;
  void main(){
    vS = 0.;
    int ci = int(aCat+.5);
    vec3 col = uPal[ci];
    float fr = uFrom[ci], to = uTo[ci], t0 = uT0[ci], sp = uSpread[ci], fm = uFocus[ci], pl = uPulse[ci];
    vA = 1.;
    vec3 P = orbPush(position), PN = orbPushN(position, aNormal);
    vec4 mv = modelViewMatrix*vec4(P,1.);
    vec3 n = normalize(normalMatrix*PN), v = normalize(-mv.xyz);
    vec3 L1 = normalize(vec3(-.45,.8,.55));
    float key = max(dot(n,L1),0.), rim = pow(1.-abs(dot(n,v)),2.2);
    float dd = smoothstep(.08,.9,aDepth);
    float kk = aT >= to ? -1. : (aT < fr ? 1e4 : uTime - t0 - (aT - fr)/max(to - fr, 1.)*sp - aO*uEmit);
    float p = clamp(kk/uBirth, 0., 1.);
    bool off = uFocusOn > .5 && fm < .5;
    bool chosen = uFocusOn > .5 && fm > .5;
    vec3 c;
    if(uFlare>.5){
      if(kk < 0. || p >= 1. || off){ ${HIDE} vC = col; return; }
      float rise = smoothstep(0., .07, p), fade = pow(1.-p, 1.6);
      vC = col * (.95*fade + .05) * rise;
      vA = fade * rise;
      vS = 1.;
      gl_PointSize = 1.9*uPR*(uRef/-mv.z)*(2.2 + 8.5*fade) * rise * uFlareK;
      gl_Position = projectionMatrix*mv;
      return;
    }
    if(uGhost>.5){
      if(kk >= 0. || off || chosen){ ${HIDE} vC = col; return; }
      c = vec3(.5,.53,.66)*(.45+.45*key);
      if(pl > .001) c = mix(c, col*(.55+.45*key), pl*(.32 + .26*sin(uTime*2.4 + aRand*.6)));
      if(dot(n,v) < 0.) c *= (1.-uShell)*(1.-uShell);
      vA = .55; vC = c;
      gl_PointSize = 1.2*uPR*(uRef/-mv.z);
      gl_Position = projectionMatrix*mv;
      return;
    }
    if(chosen){ kk = max(kk, uBirth); p = 1.; }
    if(kk < 0.){ ${HIDE} vC = col; return; }
    c = col*(.7+.55*key)*(1.-dd*.22)*(.92+.16*aRand);
    c = mix(vec3(dot(c, vec3(.3,.59,.11))), c, 1.5);
    float size = 2.75;
    if(p < 1.){
      size *= smoothstep(0., .12, p) * (1. + .5*pow(1.-p, 2.));
      c = mix(c, mix(col, vec3(1.), .4), pow(1.-p, 2.));
    }
    if(uFocusOn > .5){
      if(fm < .5){ ${HIDE} vC = c; return; }
      vec3 g = vec3(.72,.74,.82);
      c = g*(.62+.45*key) + g*rim*.3;
    }
    if(uDeep > .5) c *= 1. - uShell;
    vec3 ol = uOrbP - P; float od = length(ol);
    float ow = exp(-pow(max(od - uOrbR*.85, 0.), 2.)/.03);
    if(!chosen) c = mix(c, c*.55 + uOrbC*.9, ow * (.25 + .75*max(dot(PN, ol/od), 0.)) * uOrbLight);
    vC = c;
    gl_PointSize = size*uPR*(uRef/-mv.z);
    gl_Position = projectionMatrix*mv;
  }`;

const POINT_FS = `
  varying vec3 vC; varying float vA; varying float vS;
  void main(){
    vec2 q = gl_PointCoord-.5;
    float d = length(q);
    if(vS > .5){
      float glow = exp(-d*d*36.);
      float spikes = exp(-abs(q.x)*70.)*exp(-abs(q.y)*5.5) + exp(-abs(q.y)*70.)*exp(-abs(q.x)*5.5);
      float I = .7*glow + .9*spikes;
      float core = exp(-d*d*260.)*vA;
      if(I + core < .01) discard;
      gl_FragColor = vec4(vC*I + mix(vC, vec3(.9), .5)*core, 1.);
      return;
    }
    if(d>.5) discard;
    gl_FragColor = vec4(vC*(1.-.2*smoothstep(.25,.5,d)),vA);
  }`;

const FILL_GLSL = `
  uniform float uFocusOn, uFill[${NU}], uFocus[${NU}];
  float regionFill(float cat){
    int ci = int(cat + .5);
    return ci == 0 || (uFocusOn > .5 && uFocus[ci] < .5) ? 0. : clamp(uFill[ci], 0., 1.);
  }`;

function smoothNormals(N, F, nv, nfs) {
  const SN = N.slice();
  const acc = new Float32Array(nv * 3);
  for (let it = 0; it < 14; it++) {
    acc.fill(0);
    for (let t = 0; t < nfs; t++) {
      const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3;
      for (let k = 0; k < 3; k++) {
        const s = SN[a + k] + SN[b + k] + SN[c + k];
        acc[a + k] += s; acc[b + k] += s; acc[c + k] += s;
      }
    }
    for (let i = 0; i < nv * 3; i += 3) {
      const l = Math.hypot(acc[i], acc[i + 1], acc[i + 2]);
      if (l > 0) { SN[i] = acc[i] / l; SN[i + 1] = acc[i + 1] / l; SN[i + 2] = acc[i + 2] / l; }
    }
  }
  return SN;
}

const surfaceCache = new WeakMap();

function surfaces(mesh, nfs) {
  let s = surfaceCache.get(mesh);
  if (s) return s;
  const { V, N, F, SD } = mesh;
  const nv = V.length / 3;
  const offset = (k) => { const o = new Float32Array(nv * 3); for (let i = 0; i < nv * 3; i++) o[i] = V[i] + N[i] * k; return o; };
  const VCAT = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    let best = -1, bv = -1e9, u = 0;
    for (let k = 0; k < NCAT; k++) { const v = SD[k][i]; u += v / 254 + 0.5; if (v > bv) { bv = v; best = k; } }
    VCAT[i] = u > 0.5 ? best + 1 : 0;
  }
  const NG = Math.ceil(NCAT / 4);
  const haloF = [];
  for (let g = 0; g < NG; g++) {
    const A = new Float32Array(nv * 4).fill(-1);
    for (let k = 0; k < 4; k++) { const j = g * 4 + k; if (j >= NCAT) continue; const sd = SD[j]; for (let i = 0; i < nv; i++) A[i * 4 + k] = sd[i] / 254; }
    haloF.push(A);
  }
  s = { OV: offset(-0.009), RV: offset(0.004), FV: offset(0.005), HV: offset(0.006), SN: smoothNormals(N, F, nv, nfs), VCAT, haloF, NG, shellIndex: new Uint16Array(F.subarray(0, nfs * 3)) };
  surfaceCache.set(mesh, s);
  return s;
}

function thin(set, stride) {
  if (stride <= 1) return set;
  const n = Math.floor(set.C.length / stride);
  const out = { P: new Float32Array(n * 3), N: new Float32Array(n * 3), D: new Float32Array(n), C: new Float32Array(n), R: new Float32Array(n), T: new Float32Array(n), O: new Float32Array(n) };
  for (let k = 0; k < n; k++) {
    const i = k * stride;
    out.P[k * 3] = set.P[i * 3]; out.P[k * 3 + 1] = set.P[i * 3 + 1]; out.P[k * 3 + 2] = set.P[i * 3 + 2];
    out.N[k * 3] = set.N[i * 3]; out.N[k * 3 + 1] = set.N[i * 3 + 1]; out.N[k * 3 + 2] = set.N[i * 3 + 2];
    out.D[k] = set.D[i]; out.C[k] = set.C[i]; out.R[k] = set.R[i]; out.T[k] = set.T[i]; out.O[k] = set.O[i];
  }
  return out;
}

function pointGeometry(o) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(o.P, 3));
  g.setAttribute("aNormal", new THREE.BufferAttribute(o.N, 3));
  g.setAttribute("aDepth", new THREE.BufferAttribute(o.D, 1));
  g.setAttribute("aCat", new THREE.BufferAttribute(o.C, 1));
  g.setAttribute("aRand", new THREE.BufferAttribute(o.R, 1));
  g.setAttribute("aT", new THREE.BufferAttribute(o.T, 1));
  g.setAttribute("aO", new THREE.BufferAttribute(o.O, 1));
  return g;
}

export function createBrain(canvas, data, options) {
  const opts = Object.assign({ order: [], contain: 0, interactive: false, stride: 1, fps: 30, tilt: -0.3, zoom: 1, lift: 0, colors: [], units: [], nfShell: 66960 }, options);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  canvas.style.filter = "contrast(1.35) saturate(1.25)";
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  const clock0 = performance.now();
  const now = () => (performance.now() - clock0) / 1000;

  const grey = new THREE.Vector3(0.7, 0.72, 0.82);
  const pal = [grey];
  for (let c = 1; c <= NCAT; c++) { const k = new THREE.Color(opts.colors[c] || "#b4b8cc"); pal.push(new THREE.Vector3(k.r, k.g, k.b)); }
  pal.push(grey);
  const arr = (v) => new Array(NU).fill(v);
  const U = {
    uPR: { value: renderer.getPixelRatio() }, uRef: { value: 3.9 }, uFlareK: { value: 1 }, uTime: { value: 0 }, uShell: { value: 0.5 }, uPal: { value: pal },
    uEmit: { value: EMIT }, uBirth: { value: BIRTH }, uGhost: { value: 0 }, uFlare: { value: 0 }, uDeep: { value: 0 }, uOrbLight: { value: 1 },
    uOrbP: { value: new THREE.Vector3(0, -9, 0) }, uOrbC: { value: new THREE.Vector3() }, uOrbR: { value: 0 },
    uFrom: { value: arr(0) }, uTo: { value: arr(0) }, uT0: { value: arr(-1e6) }, uSpread: { value: arr(0) }, uFocus: { value: arr(0) }, uPulse: { value: arr(0) }, uFill: { value: arr(0) }, uFocusOn: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: POINT_VS, fragmentShader: POINT_FS });
  const deepMat = mat.clone(); deepMat.uniforms = Object.assign({}, U, { uDeep: { value: 1 } }); deepMat.transparent = true;
  const ghostMat = mat.clone(); ghostMat.uniforms = Object.assign({}, U, { uGhost: { value: 1 } }); ghostMat.transparent = true; ghostMat.depthWrite = false;
  const flareMat = mat.clone(); flareMat.uniforms = Object.assign({}, U, { uFlare: { value: 1 } }); flareMat.transparent = true; flareMat.depthWrite = false; flareMat.blending = THREE.AdditiveBlending;

  const nfs = opts.nfShell;
  const S = surfaces(data.mesh, nfs);
  const { F, N } = data.mesh;

  const occGeo = new THREE.BufferGeometry();
  occGeo.setAttribute("position", new THREE.BufferAttribute(S.OV, 3));
  occGeo.setAttribute("aCat", new THREE.BufferAttribute(S.VCAT, 1));
  occGeo.setIndex(new THREE.BufferAttribute(S.shellIndex, 1));
  const shell = new THREE.Mesh(occGeo, new THREE.ShaderMaterial({
    uniforms: { uOrbP: U.uOrbP, uOrbR: U.uOrbR, uShell: U.uShell, uPal: U.uPal, uFill: U.uFill, uFocus: U.uFocus, uFocusOn: U.uFocusOn },
    vertexShader: `attribute float aCat; varying float vFill; varying vec3 vCol; ${PUSH_GLSL} ${FILL_GLSL} uniform vec3 uPal[${NU}];
      void main(){
        int ci = int(aCat + .5);
        vCol = ci > 0 ? uPal[ci] : vec3(0.);
        vFill = regionFill(aCat);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(orbPush(position), 1.);
      }`,
    fragmentShader: `uniform float uShell; varying float vFill; varying vec3 vCol;
      void main(){
        vec3 dark = vec3(.047,.059,.133);
        float f = gl_FrontFacing ? smoothstep(0., 1., vFill) : 0.;
        gl_FragColor = vec4(mix(dark, vCol*.38, f), mix(uShell, max(uShell, .88), f));
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  shell.renderOrder = 5;

  const rimGeo = new THREE.BufferGeometry();
  rimGeo.setAttribute("position", new THREE.BufferAttribute(S.RV, 3));
  rimGeo.setAttribute("aSN", new THREE.BufferAttribute(S.SN, 3));
  rimGeo.setIndex(new THREE.BufferAttribute(S.shellIndex, 1));
  const rim = new THREE.Mesh(rimGeo, new THREE.ShaderMaterial({
    uniforms: { uOrbP: U.uOrbP, uOrbC: U.uOrbC, uOrbR: U.uOrbR },
    vertexShader: `attribute vec3 aSN; varying float vF; varying float vO; ${PUSH_GLSL}
      void main(){ vec3 P = orbPush(position); vec4 mv = modelViewMatrix*vec4(P,1.); vec3 n = normalize(normalMatrix*orbPushN(position, aSN));
        vF = 1.-abs(dot(n, normalize(-mv.xyz)));
        vO = exp(-pow(max(distance(P, uOrbP) - uOrbR*.85, 0.), 2.)/.03);
        gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uOrbC; varying float vF; varying float vO;
      void main(){ float a = smoothstep(.62, .97, vF); a *= a; if(a < .005) discard;
        gl_FragColor = vec4(mix(vec3(.78,.84,1.), uOrbC*1.2 + .15, min(vO*1.2, 1.)) * a * 1.15, 1.); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  rim.renderOrder = 9;

  const filmGeo = new THREE.BufferGeometry();
  filmGeo.setAttribute("position", new THREE.BufferAttribute(S.FV, 3));
  filmGeo.setAttribute("aN", new THREE.BufferAttribute(N, 3));
  filmGeo.setAttribute("aCat", new THREE.BufferAttribute(S.VCAT, 1));
  filmGeo.setIndex(new THREE.BufferAttribute(S.shellIndex, 1));
  const film = new THREE.Mesh(filmGeo, new THREE.ShaderMaterial({
    uniforms: { uOrbP: U.uOrbP, uOrbR: U.uOrbR, uTime: U.uTime, uFill: U.uFill, uFocus: U.uFocus, uFocusOn: U.uFocusOn },
    vertexShader: `attribute vec3 aN; attribute float aCat; varying vec3 vP, vN, vV; varying float vFill; ${PUSH_GLSL} ${FILL_GLSL}
      void main(){
        vFill = regionFill(aCat);
        vP = position; vec4 mv = modelViewMatrix*vec4(orbPush(position),1.);
        vN = normalize(normalMatrix*orbPushN(position, aN)); vV = -mv.xyz; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; varying vec3 vP, vN, vV; varying float vFill;
      float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
      float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<3;i++){s+=a*n3(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
      void main(){
        vec3 n = normalize(vN), v = normalize(vV); if(dot(n,v) < 0.) n = -n;
        float cs = max(dot(n,v), 0.), F = .04 + .96*pow(1.-cs, 5.);
        float t = uTime;
        vec3 q = vP*4.2;
        float th = fbm(q + vec3(fbm(q*.7 + vec3(0., t*.03, 0.))*1.4, t*.035, -t*.025));
        float ct = sqrt(max(0., 1. - (1.-cs*cs)/1.69));
        vec3 film = .5 + .5*cos(6.2832*(th*.5*ct + vec3(0.,.33,.67)));
        vec3 L = normalize(vec3(-.45,.8,.55)), L2 = normalize(vec3(.6,.2,.7));
        float sp = pow(max(dot(n, normalize(L+v)), 0.), 90.), sp2 = pow(max(dot(n, normalize(L2+v)), 0.), 40.);
        vec3 fc = mix(film, vec3(1.), .12);
        float k = .2*mix(1., 1.5, smoothstep(0., 1., vFill));
        float a = clamp(.15 + .45*F, 0., .85)*k;
        vec3 c = fc*(.2 + .75*F)*k + vec3(1.)*sp*(.3 + .25*k) + mix(fc, vec3(1.), .5)*sp2*.15*k;
        float ts = t*2.5;
        vec3 M1 = normalize(vec3(cos(ts*.23)*.9, .4 + .4*sin(ts*.14), .6 + .4*sin(ts*.23)));
        vec3 M2 = normalize(vec3(-sin(ts*.17 + 1.7)*.9, -.15 + .45*cos(ts*.12), .6 + .35*cos(ts*.17)));
        vec3 H1 = normalize(M1 + v), H2 = normalize(M2 + v);
        float c1 = max(dot(n, H1), 0.), c2 = max(dot(n, H2), 0.);
        float g1 = pow(c1, 9.), g2 = pow(c2, 11.);
        vec3 s1 = .5 + .5*cos(6.2832*(th*2.6*(.55 + .9*c1) + vec3(0.,.33,.67)));
        vec3 s2 = .5 + .5*cos(6.2832*(th*2.6*(.55 + .9*c2) + .4 + vec3(0.,.33,.67)));
        vec3 sheen = pow(s1, vec3(1.4))*g1 + pow(s2, vec3(1.4))*g2*.8;
        c += sheen*.2*2.5;
        a = min(a + (g1 + g2)*.06*.2, .9);
        gl_FragColor = vec4(c, a);
      }`,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }));
  film.renderOrder = 9;

  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute("position", new THREE.BufferAttribute(S.HV, 3));
  S.haloF.forEach((A, g) => haloGeo.setAttribute("aF" + g, new THREE.BufferAttribute(A, 4)));
  haloGeo.setIndex(new THREE.BufferAttribute(F, 1));
  const NG = S.NG;
  const haloMat = new THREE.ShaderMaterial({
    uniforms: { uOrbP: U.uOrbP, uOrbR: U.uOrbR, uTime: U.uTime, uFocus: U.uFocus, uFocusOn: U.uFocusOn, uPal: U.uPal, uPR: U.uPR },
    vertexShader: `${Array.from({ length: NG }, (_, g) => `attribute vec4 aF${g}; varying vec4 vF${g};`).join(" ")}
      varying vec3 vP; ${PUSH_GLSL}
      void main(){ ${Array.from({ length: NG }, (_, g) => `vF${g} = aF${g};`).join(" ")} vP = position;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(orbPush(position), 1.); }`,
    fragmentShader: `${Array.from({ length: NG }, (_, g) => `varying vec4 vF${g};`).join(" ")}
      varying vec3 vP; uniform float uTime, uPR, uFocusOn, uFocus[${NU}]; uniform vec3 uPal[${NU}];
      float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
      void main(){
        float f[${NG * 4}];
        ${Array.from({ length: NG }, (_, g) => `f[${g * 4}]=vF${g}.x; f[${g * 4 + 1}]=vF${g}.y; f[${g * 4 + 2}]=vF${g}.z; f[${g * 4 + 3}]=vF${g}.w;`).join(" ")}
        float b1 = -9., b2 = -9., u = 0.; int k1 = -1;
        for(int k = 0; k < ${NCAT}; k++){ float v = f[k]; u += v + .5; if(v > b1){ b2 = b1; b1 = v; k1 = k; } else if(v > b2) b2 = v; }
        float m1 = b1 - b2, m2 = u - .5;
        float p1 = m1/max(fwidth(m1), 1e-5), p2 = abs(m2)/max(fwidth(m2), 1e-5);
        float d = m2 > 0. ? min(p1, p2) : p2;
        d /= uPR*.3;
        float g = exp(-d*d/2.2) + .4*exp(-d/5.);
        int ci = k1 + 1; vec3 col = vec3(0.); float fm = 0.;
        for(int i = 1; i < ${NCAT + 1}; i++) if(i == ci){ col = uPal[i]; fm = uFocus[i]; }
        if(uFocusOn > .5 && fm < .5) discard;
        float sh = .75 + .5*n3(vP*55. + vec3(uTime*.25, -uTime*.18, uTime*.2));
        vec3 c = (col*1.15 + .08) * g * sh * 2.5;
        if(max(c.r, max(c.g, c.b)) < .003) discard;
        gl_FragColor = vec4(c, 0.);
      }`,
    transparent: true, depthWrite: false, ...ADD,
  });
  haloMat.extensions.derivatives = true;
  const regionHalo = new THREE.Mesh(haloGeo, haloMat);
  regionHalo.renderOrder = 10.55;
  regionHalo.frustumCulled = false;


  const sc = document.createElement("canvas"); sc.width = sc.height = 128;
  const sx = sc.getContext("2d"), grd = sx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(0,0,0,.55)"); grd.addColorStop(0.6, "rgba(0,0,0,.2)"); grd.addColorStop(1, "rgba(0,0,0,0)");
  sx.fillStyle = grd; sx.fillRect(0, 0, 128, 128);
  const shadowTex = new THREE.CanvasTexture(sc);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.6), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -0.82;
  scene.add(shadow);

  const group = new THREE.Group();
  group.add(shell, rim, film, regionHalo);
  scene.add(group);

  const orb = createOrb(THREE, renderer.capabilities.isWebGL2);
  const orbRT = new THREE.WebGLRenderTarget(160, 160, { depthBuffer: false, stencilBuffer: false });
  const orbScene = new THREE.Scene();
  const orbCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const orbQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), orb.material); orbQuad.frustumCulled = false; orbScene.add(orbQuad);
  const uOrbPx = { value: 0.004 };
  const cardVS = `varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(0.,0.,0.,1.); mv.xy += position.xy; gl_Position = projectionMatrix*mv; }`;
  const card = (body) => new THREE.ShaderMaterial({
    uniforms: { map: { value: orbRT.texture }, uOrbC: U.uOrbC, uOrbPx },
    vertexShader: cardVS,
    fragmentShader: body
      ? `uniform sampler2D map; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); if(c.a < .999) discard; gl_FragColor = vec4(c.rgb, 1.); }`
      : `uniform sampler2D map; uniform vec3 uOrbC; uniform float uOrbPx; varying vec2 vUv;
         float rngA(vec2 uv, float r){ float mn = 1., mx = 0.; for(int i = 0; i < 8; i++){ float a = .7854*float(i); float s = texture2D(map, uv + vec2(cos(a), sin(a))*r).a; mn = min(mn, s); mx = max(mx, s); } return mx - mn; }
         void main(){ vec4 c = texture2D(map, vUv);
           float r = uOrbPx;
           float rim = rngA(vUv, 1.2*r) + .22*(rngA(vUv, 3.*r) + rngA(vUv, 6.*r));
           vec3 add = (uOrbC*1.25 + .12)*rim*1.2;
           if(c.a + max(c.r, max(c.g, c.b)) + max(add.r, max(add.g, add.b)) < .002) discard;
           gl_FragColor = vec4(c.rgb + add, c.a); }`,
    transparent: !body, depthWrite: body, depthTest: true,
    blending: body ? THREE.NormalBlending : THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const orbPlane = new THREE.PlaneGeometry(2 * ORB_H, 2 * ORB_H);
  const orbBody = new THREE.Mesh(orbPlane, card(true));
  const orbGlow = new THREE.Mesh(orbPlane, card(false));
  orbGlow.material.depthFunc = THREE.LessEqualDepth;
  orbBody.renderOrder = 2; orbGlow.renderOrder = 12;
  const orbMask = new THREE.Mesh(rimGeo, new THREE.ShaderMaterial({
    uniforms: { uOrbP: U.uOrbP, uOrbR: U.uOrbR, uOrbZ: { value: 1e9 } },
    vertexShader: `varying float vZ; ${PUSH_GLSL}
      void main(){ vec4 mv = modelViewMatrix*vec4(orbPush(position), 1.); vZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uOrbZ; varying float vZ; void main(){ if(vZ > uOrbZ) discard; gl_FragColor = vec4(0.); }`,
    side: THREE.DoubleSide, colorWrite: false, depthWrite: false, depthTest: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.ReplaceStencilOp,
  }));
  orbMask.renderOrder = 1.9; orbMask.frustumCulled = false;
  group.add(orbMask);
  const maskTest = (m) => Object.assign(m, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
  maskTest(orbBody.material); maskTest(orbGlow.material);
  [orbBody, orbGlow].forEach((m) => { m.position.copy(ORB_POS); m.frustumCulled = false; group.add(m); });
  orb.st.coreK = ORB_CORE;
  for (let i = 0; i < 20; i++) orb.step(1 / 30);
  U.uOrbP.value.copy(ORB_POS); U.uOrbR.value = ORB_R;
  const orbHalo = new THREE.Mesh(new THREE.PlaneGeometry(ORB_R * 3.6, ORB_R * 3.6), new THREE.ShaderMaterial({
    uniforms: { uOrbC: U.uOrbC },
    vertexShader: cardVS,
    fragmentShader: `uniform vec3 uOrbC; varying vec2 vUv;
      void main(){ float r = length(vUv-.5)*2.; float g = exp(-pow(max(r-.42,0.),2.)/.045) * smoothstep(1., .8, r);
        if(g < .004) discard; gl_FragColor = vec4((uOrbC*.8 + .06)*g*1.21, 0.); }`,
    transparent: true, depthWrite: false, ...ADD,
  }));
  orbHalo.position.copy(ORB_POS); orbHalo.renderOrder = 11; orbHalo.frustumCulled = false; maskTest(orbHalo.material);
  group.add(orbHalo);

  const cortex = thin(data.cortex, opts.stride);
  const deep = thin(data.deep, opts.stride);
  const cortexGeo = pointGeometry(cortex);
  const deepGeo = pointGeometry(deep);
  const points = new THREE.Points(cortexGeo, mat);
  const deepPts = new THREE.Points(deepGeo, deepMat);
  points.renderOrder = 1; deepPts.renderOrder = 10.5;
  const ghosts = [new THREE.Points(cortexGeo, ghostMat), new THREE.Points(deepGeo, ghostMat)];
  ghosts.forEach((g) => { g.renderOrder = 6; });
  const flares = [new THREE.Points(cortexGeo, flareMat), new THREE.Points(deepGeo, flareMat)];
  flares.forEach((g) => { g.renderOrder = 10.6; g.visible = false; });
  [points, deepPts, ...ghosts, ...flares].forEach((o) => { o.frustumCulled = false; group.add(o); });

  const center = new THREE.Vector3();
  let spanXZ = 0, spanY = 0;
  {
    const V = data.mesh.V;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < V.length; i += 3) for (let k = 0; k < 3; k++) { const v = V[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    lo[1] = Math.min(lo[1], ORB_POS.y - ORB_R);
    center.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
    shadow.position.y = lo[1] - center.y - 0.03;
    for (let i = 0; i < V.length; i += 3) {
      const r = Math.hypot(V[i] - center.x, V[i + 2] - center.z);
      if (r > spanXZ) spanXZ = r;
    }
    spanY = (hi[1] - lo[1]) / 2;
  }
  for (const child of group.children) child.position.sub(center);
  const orbLocal = ORB_POS.clone().sub(center);

  const units = opts.units;
  const R0 = { y: 1.25, x: opts.tilt };
  let rotY = R0.y, rotX = R0.x, vY = 0, vX = 0, zoom = opts.zoom, rotating = true;
  let width = 1, height = 1, fit = 3.9, flareUntil = -1, fillUntil = -1, active = true, disposed = false, drawn = false, raf = 0, lastFrame = 0, lastStep = performance.now();
  const orbOffset = new THREE.Vector3();

  function updateGhosts() {
    let any = false;
    for (let c = 1; c <= NCAT; c++) if (U.uTo.value[c] < (units[c] || 1) || U.uPulse.value[c] > 0) any = true;
    ghosts.forEach((g) => { g.visible = any; });
  }

  function shownFill(t) {
    for (let c = 1; c <= NCAT; c++) {
      const u = units[c] || 1, from = U.uFrom.value[c], to = U.uTo.value[c], sp = U.uSpread.value[c], t0 = U.uT0.value[c];
      const k = sp > 0 ? Math.max(0, Math.min(1, (t - t0) / sp)) : t >= t0 ? 1 : 0;
      U.uFill.value[c] = (from + (to - from) * k) / u;
    }
  }

  function replay() {
    let at = now() + 0.35;
    const order = opts.order.length ? opts.order : Array.from({ length: NCAT }, (_, i) => [i + 1]);
    for (let c = 1; c <= NCAT; c++) { U.uFrom.value[c] = 0; U.uT0.value[c] = -1e6; U.uSpread.value[c] = 0; }
    for (const cats of order) {
      if (!cats.some((c) => U.uTo.value[c] > 0)) continue;
      for (const c of cats) {
        if (U.uTo.value[c] <= 0) continue;
        U.uT0.value[c] = at;
        U.uSpread.value[c] = REPLAY_REGION;
      }
      at += REPLAY_REGION;
    }
    flareUntil = at + EMIT + BIRTH + 0.1;
    fillUntil = at + 0.1;
    flares.forEach((g) => { g.visible = true; });
    ghosts.forEach((g) => { g.visible = true; });
    shownFill(now());
  }

  function setFill(next, pulse, animate) {
    const t = now();
    for (let c = 1; c <= NCAT; c++) {
      const u = units[c] || 1;
      const to = Math.max(0, Math.min(u, Math.round(next[c] || 0)));
      const cur = U.uTo.value[c];
      if (animate && to > cur) {
        U.uFrom.value[c] = cur;
        U.uT0.value[c] = t;
        U.uSpread.value[c] = Math.min(1.6, 0.25 + (1.4 * (to - cur)) / u);
        flareUntil = Math.max(flareUntil, t + U.uSpread.value[c] + EMIT + BIRTH + 0.1);
        fillUntil = Math.max(fillUntil, t + U.uSpread.value[c] + 0.1);
      } else if (to !== cur) {
        U.uFrom.value[c] = to;
        U.uT0.value[c] = -1e6;
        U.uSpread.value[c] = 0;
      }
      U.uTo.value[c] = to;
      U.uPulse.value[c] = pulse && pulse[c] ? 1 : 0;
    }
    flares.forEach((g) => { g.visible = flareUntil > t; });
    shownFill(t);
    updateGhosts();
  }

  function setFocus(cats) {
    const on = Array.isArray(cats) && cats.length > 0;
    for (let c = 0; c < NU; c++) U.uFocus.value[c] = on && cats.includes(c) ? 1 : 0;
    U.uFocusOn.value = on ? 1 : 0;
    points.renderOrder = on ? 9.4 : 1;
    mat.transparent = on;
    mat.needsUpdate = true;
  }

  function resize(w, h) {
    width = Math.max(1, Math.round(w));
    height = Math.max(1, Math.round(h));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    U.uPR.value = renderer.getPixelRatio();
    renderer.setSize(width, height, false);
    U.uFlareK.value = Math.max(0.4, Math.min(1, Math.min(width, height) / 560));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const tan = Math.tan((17.5 * Math.PI) / 180);
    fit = opts.contain > 0 ? spanXZ + (Math.max(spanXZ / camera.aspect, spanY) * opts.contain) / tan : Math.max(3.9, 3.2 / camera.aspect);
    if (!active) draw();
  }

  function renderOrb(dt) {
    orbOffset.copy(orbLocal).applyMatrix4(group.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    orbMask.material.uniforms.uOrbZ.value = -orbOffset.z;
    const px = ((2 * ORB_H) / (2 * Math.max(0.2, -orbOffset.z) * Math.tan((17.5 * Math.PI) / 180))) * renderer.domElement.height;
    uOrbPx.value = 1 / Math.max(px, 1);
    const n = Math.round(Math.max(96, Math.min(640, px)));
    if (Math.abs(n - orbRT.width) > orbRT.width * 0.12) orbRT.setSize(n, n);
    const s = orb.st.S, rate = s[0] * ORB_RATE[0] + s[1] * ORB_RATE[1] + s[2] * ORB_RATE[2];
    orb.step(dt * rate);
    orb.draw(orbRT.width, orbRT.height);
    const a = orb.material.uniforms.emA.value, b = orb.material.uniforms.emB.value;
    U.uOrbC.value.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
    renderer.setRenderTarget(orbRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(orbScene, orbCam); renderer.setRenderTarget(null);
  }

  const pointers = new Map();
  let pinch = 0;
  const onDown = (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); vX = vY = 0; canvas.style.cursor = "grabbing"; };
  const onMove = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const [px, py] = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) { const dx = e.clientX - px, dy = e.clientY - py; rotY += dx * 0.008; rotX += dy * 0.006; vY = dx * 0.4; vX = dy * 0.3; }
    else if (pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom = Math.min(2, Math.max(0.4, (zoom * pinch) / d)); pinch = d; }
  };
  const onUp = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = 0; if (!pointers.size) canvas.style.cursor = "grab"; };
  const onWheel = (e) => { e.preventDefault(); zoom = Math.min(2, Math.max(0.4, zoom * (1 + e.deltaY * 0.001))); };
  if (opts.interactive) {
    canvas.style.cursor = "grab";
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
  }

  const interval = 1000 / opts.fps;
  function frame(stamp) {
    raf = 0;
    if (!active) return;
    raf = requestAnimationFrame(frame);
    if (stamp - lastFrame < interval - 2) return;
    lastFrame = stamp;
    draw();
  }

  function draw() {
    if (disposed) return;
    drawn = true;
    const t0 = performance.now();
    const real = Math.max(0, Math.min(0.25, (t0 - lastStep) / 1000));
    const dt = Math.min(0.05, real);
    lastStep = t0;
    if (!pointers.size && Math.abs(vY) + Math.abs(vX) > 0.01) { rotY += vY * dt * 0.02; rotX += vX * dt * 0.02; vY *= 0.94; vX *= 0.94; }
    if (rotating && !pointers.size) rotY += dt * 0.3;
    const t = now();
    U.uTime.value = t;
    if (flareUntil > 0 && t > flareUntil) { flareUntil = -1; flares.forEach((g) => { g.visible = false; }); updateGhosts(); }
    if (fillUntil > 0) { shownFill(t); if (t > fillUntil) fillUntil = -1; }
    rotX = Math.max(-1.3, Math.min(1.3, rotX));
    group.rotation.set(rotX, rotY, 0, "XYZ");
    const dist = fit * zoom;
    camera.position.set(0, dist * 0.17 + opts.lift, dist);
    camera.lookAt(0, opts.lift, 0);
    group.updateMatrixWorld();
    camera.updateMatrixWorld();
    renderOrb(dt);
    renderer.render(scene, camera);
  }

  function start() {
    if (raf || !active) return;
    lastStep = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function setActive(on) {
    if (active === on) return;
    active = on;
    if (on) start();
    else {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (!drawn) draw();
    }
  }

  start();

  return {
    setFill,
    replay,
    setFocus,
    resize,
    setActive,
    setOrb(mode) { orb.setMode(mode); },
    setRotating(on) { rotating = on; },
    resetView() { rotY = R0.y; rotX = R0.x; vX = vY = 0; zoom = opts.zoom; },
    capture(x, y) {
      if (disposed) return;
      group.rotation.set(x, y, 0, "XYZ");
      const dist = fit * zoom;
      camera.position.set(0, opts.lift, dist);
      camera.lookAt(0, opts.lift, 0);
      group.updateMatrixWorld();
      camera.updateMatrixWorld();
      shadow.visible = false;
      renderOrb(0);
      renderer.render(scene, camera);
      shadow.visible = true;
      group.rotation.set(rotX, rotY, 0, "XYZ");
    },
    dispose() {
      if (disposed) return;
      active = false;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      disposed = true;
      if (opts.interactive) {
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onUp);
        canvas.removeEventListener("wheel", onWheel);
      }
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      orbScene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      orb.material.dispose();
      orbRT.dispose();
      shadowTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
