import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BRAND, RENDER } from "../../../scene/theme";
import { HOST } from "./rules";

export type SkillTokens = { mine: string; theirs: string; backdrop: string; text: string; muted: string; warning: string };

/// A frame's draw calls and triangles, the frames drawn, and what the pane's renderer holds on the GPU (geometries,
/// textures and compiled programs): counts a pane must keep flat over a whole game (tests/ui and e2e read them off
/// `window.__skill3d`).
export type Stats = { calls: number; triangles: number; frames: number; budget: number; geometries?: number; textures?: number; programs?: number };

export type RendererLike = Pick<THREE.WebGLRenderer, "setPixelRatio" | "setSize" | "render" | "dispose" | "info"> & Partial<Pick<THREE.WebGLRenderer, "outputColorSpace" | "toneMapping" | "toneMappingExposure" | "shadowMap" | "setClearColor" | "forceContextLoss" | "compileAsync">>;

export type HostOptions = {
  canvas: HTMLCanvasElement;
  name: string;
  budget: number;
  shadows?: boolean;
  environment?: boolean;
  pixelRatio?: number;
  far?: boolean;
  renderer?: (canvas: HTMLCanvasElement) => RendererLike;
  onBudget?: (s: Stats) => void;
};

export type Step = (dt: number, now: number) => boolean;

export type SkillHost = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  tokens: SkillTokens;
  readonly reduced: boolean;
  readonly stats: Stats;
  request(): void;
  animate(step: Step): () => void;
  resize(width: number, height: number): void;
  track<T extends { dispose(): void }>(resource: T): T;
  /// Compiles every material of the scene (hidden ones too) off the main thread where the GPU allows, drawing nothing
  /// until done, so the first frames and the first time a hidden part shows never stall on a shader compile.
  warm?(): Promise<void>;
  onReduced(cb: (reduced: boolean) => void): () => void;
  dispose(): void;
};

type Probe = Record<string, Stats>;

declare global {
  interface Window {
    __skill3d?: Probe;
  }
}

function cssVar(name: string, fallback: string): string {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function readTokens(): SkillTokens {
  return {
    mine: cssVar("--dart-flight", BRAND.cyan),
    theirs: cssVar("--dart-flight-them", BRAND.pink),
    backdrop: cssVar("--popover", BRAND.card),
    text: cssVar("--popover-foreground", BRAND.foreground),
    muted: cssVar("--muted-foreground", BRAND.muted),
    warning: cssVar("--warning", BRAND.warning),
  };
}

function motionQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
}

export type Hook = [THREE.EventDispatcher<{ dispose: object }>, (e: unknown) => void];

export function hooked<T>(into: Hook[], run: () => T): T {
  const proto = THREE.EventDispatcher.prototype as unknown as { addEventListener(this: Hook[0], type: string, fn: Hook[1]): void };
  const add = proto.addEventListener;
  proto.addEventListener = function (type, fn) {
    if (type === "dispose" && !this.hasEventListener("dispose", fn)) into.push([this, fn]);
    add.call(this, type, fn);
  };
  try {
    return run();
  } finally {
    proto.addEventListener = add;
  }
}

function webgl(canvas: HTMLCanvasElement, far: boolean): RendererLike {
  return new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "low-power", logarithmicDepthBuffer: far });
}

export function createHost(o: HostOptions): SkillHost {
  const renderer = o.renderer ? o.renderer(o.canvas) : webgl(o.canvas, o.far ?? false);
  const ratio = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, o.pixelRatio ?? HOST.pixelRatio);
  renderer.setPixelRatio(ratio);
  if ("outputColorSpace" in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
  if ("toneMapping" in renderer) renderer.toneMapping = RENDER.toneMapping;
  if ("toneMappingExposure" in renderer) renderer.toneMappingExposure = RENDER.exposure;
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = o.shadows ?? true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  renderer.info.autoReset = false;
  const tokens = readTokens();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(tokens.backdrop);
  const camera = new THREE.PerspectiveCamera(HOST.fov, 1, HOST.near, HOST.far);
  const owned = new Set<{ dispose(): void }>();
  const hooks: Hook[] = [];
  const track = <T extends { dispose(): void }>(r: T): T => {
    owned.add(r);
    return r;
  };
  if (o.environment ?? true) {
    const real = renderer as THREE.WebGLRenderer;
    if (typeof (real as { getContext?: unknown }).getContext === "function") {
      const env = hooked(hooks, () => {
        const pmrem = new THREE.PMREMGenerator(real);
        const made = pmrem.fromScene(new RoomEnvironment(), HOST.envBlur).texture;
        pmrem.dispose();
        return made;
      });
      scene.environment = track(env);
      scene.environmentIntensity = HOST.envIntensity;
    }
  }
  const stats: Stats = { calls: 0, triangles: 0, frames: 0, budget: o.budget, geometries: 0, textures: 0, programs: 0 };
  const query = motionQuery();
  let reduced = query?.matches ?? false;
  const reducedListeners = new Set<(r: boolean) => void>();
  const onMotion = (e: MediaQueryListEvent) => {
    reduced = e.matches;
    for (const cb of reducedListeners) cb(reduced);
  };
  query?.addEventListener?.("change", onMotion);
  const steps = new Set<Step>();
  let raf = 0;
  let pending = false;
  let last = 0;
  let lost = false;
  let disposed = false;
  let warming = false;
  let width = 0;
  let height = 0;
  const raf$ = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number;
  const caf$ = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : (id: number) => clearTimeout(id);
  const draw = () => {
    if (lost || disposed || warming || width === 0 || height === 0) return;
    renderer.info.reset();
    hooked(hooks, () => renderer.render(scene, camera));
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    stats.frames++;
    const info = renderer.info as Partial<THREE.WebGLInfo>;
    stats.geometries = info.memory?.geometries ?? 0;
    stats.textures = info.memory?.textures ?? 0;
    stats.programs = info.programs?.length ?? 0;
    if (stats.calls > o.budget) o.onBudget?.({ ...stats });
    if (typeof window !== "undefined" && window.__skill3d) window.__skill3d[o.name] = { ...stats };
  };
  const tick = (now: number) => {
    raf = 0;
    // While the materials compile nothing steps or draws (warm() shows hidden parts to the compiler meanwhile); it
    // picks up once they are done.
    if (warming) return;
    const dt = last ? Math.min(HOST.maxStep, (now - last) / 1000) : 0;
    last = now;
    for (const s of [...steps]) if (!s(dt, now)) steps.delete(s);
    pending = false;
    draw();
    if (steps.size > 0 && !disposed) raf = raf$(tick);
    else last = 0;
  };
  const schedule = () => {
    if (raf || disposed) return;
    raf = raf$(tick);
  };
  const resize = (w: number, h: number) => {
    width = Math.max(0, Math.round(w));
    height = Math.max(0, Math.round(h));
    if (width === 0 || height === 0) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    pending = true;
    schedule();
  };
  const parent = o.canvas.parentElement;
  const observer = typeof ResizeObserver === "function" && parent ? new ResizeObserver(() => resize(parent.clientWidth, o.canvas.clientHeight || parent.clientHeight)) : null;
  if (parent && observer) observer.observe(parent);
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
  };
  const onRestored = () => {
    lost = false;
    pending = true;
    schedule();
  };
  o.canvas.addEventListener("webglcontextlost", onLost);
  o.canvas.addEventListener("webglcontextrestored", onRestored);
  const onVisible = () => {
    if (typeof document !== "undefined" && !document.hidden && (pending || steps.size > 0)) schedule();
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
  return {
    scene,
    camera,
    tokens,
    get reduced() {
      return reduced;
    },
    get stats() {
      return stats;
    },
    request() {
      pending = true;
      schedule();
    },
    animate(step: Step) {
      steps.add(step);
      schedule();
      return () => {
        steps.delete(step);
      };
    },
    resize,
    track,
    async warm() {
      const real = renderer.compileAsync;
      if (!real || disposed) return;
      warming = true;
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (!o.visible) {
          hidden.push(o);
          o.visible = true;
        }
      });
      try {
        await hooked(hooks, () => real.call(renderer, scene, camera));
      } catch {
        // A GPU that cannot compile ahead compiles on the first draw instead.
      } finally {
        for (const o of hidden) o.visible = false;
        warming = false;
        if (!disposed) {
          pending = true;
          schedule();
        }
      }
    },
    onReduced(cb) {
      reducedListeners.add(cb);
      return () => reducedListeners.delete(cb);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (raf) caf$(raf);
      steps.clear();
      observer?.disconnect();
      query?.removeEventListener?.("change", onMotion);
      o.canvas.removeEventListener("webglcontextlost", onLost);
      o.canvas.removeEventListener("webglcontextrestored", onRestored);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
      for (const r of owned) r.dispose();
      owned.clear();
      renderer.dispose();
      for (const [target, fn] of hooks) target.removeEventListener("dispose", fn);
      hooks.length = 0;
      renderer.forceContextLoss?.();
      if (typeof window !== "undefined" && window.__skill3d) delete window.__skill3d[o.name];
    },
  };
}
