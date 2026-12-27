import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BRAND, RENDER } from "../../../scene/theme";
import { GAME_CANVAS_EVENT, type GameCanvas } from "../../../live/visibility";
import { HOST } from "./rules";

export type SkillTokens = { mine: string; theirs: string; backdrop: string; text: string; muted: string; warning: string };

export type Stats = { calls: number; triangles: number; frames: number; budget: number };

export type RendererLike = Pick<THREE.WebGLRenderer, "setPixelRatio" | "setSize" | "render" | "dispose" | "info"> & Partial<Pick<THREE.WebGLRenderer, "outputColorSpace" | "toneMapping" | "toneMappingExposure" | "shadowMap" | "setClearColor" | "forceContextLoss">>;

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

function announce(state: GameCanvas): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
  window.dispatchEvent(new CustomEvent<GameCanvas>(GAME_CANVAS_EVENT, { detail: state }));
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
  const stats: Stats = { calls: 0, triangles: 0, frames: 0, budget: o.budget };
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
  let width = 0;
  let height = 0;
  let busy: boolean | null = null;
  let calm: ReturnType<typeof setTimeout> | null = null;
  const tell = (now: boolean) => {
    if (busy === now || disposed) return;
    busy = now;
    announce({ open: true, busy: now });
  };
  const said = (now: boolean) => {
    if (calm !== null) clearTimeout(calm);
    calm = null;
    if (now || busy === null) tell(now);
    else if (busy) calm = setTimeout(() => tell(false), HOST.calmMs);
  };
  const raf$ = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number;
  const caf$ = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : (id: number) => clearTimeout(id);
  const draw = () => {
    if (lost || disposed || width === 0 || height === 0) return;
    renderer.info.reset();
    hooked(hooks, () => renderer.render(scene, camera));
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    stats.frames++;
    if (stats.calls > o.budget) o.onBudget?.({ ...stats });
    if (typeof window !== "undefined" && window.__skill3d) window.__skill3d[o.name] = { ...stats };
  };
  const tick = (now: number) => {
    raf = 0;
    const dt = last ? Math.min(HOST.maxStep, (now - last) / 1000) : 0;
    last = now;
    for (const s of [...steps]) if (!s(dt, now)) steps.delete(s);
    pending = false;
    draw();
    if (steps.size > 0 && !disposed) raf = raf$(tick);
    else last = 0;
    said(steps.size > 0);
  };
  const schedule = () => {
    if (raf || disposed) return;
    raf = raf$(tick);
  };
  said(false);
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
      said(true);
      schedule();
      return () => {
        steps.delete(step);
      };
    },
    resize,
    track,
    onReduced(cb) {
      reducedListeners.add(cb);
      return () => reducedListeners.delete(cb);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (raf) caf$(raf);
      if (calm !== null) clearTimeout(calm);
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
      announce({ open: false, busy: false });
      if (typeof window !== "undefined" && window.__skill3d) delete window.__skill3d[o.name];
    },
  };
}
