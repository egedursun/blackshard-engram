import type * as THREE from "three";
import type { Batches, Piece } from "../scene/instancer";
import { ownerBounds, ownerParts } from "../scene/occlusion";
import { loadStation, stationSteps, type StationLayer } from "./index";

// The live screen builds the station a step at a time and gives the browser a turn between steps, so the panel's
// sign-in, the socket and the house's frames are not held behind one long task. `keys`: how many item variants one
// step adds to the batches (each variant builds its model once; a step of 40 takes a few tens of milliseconds).
export const STEPWISE = { keys: 40 };

export type Pause = () => Promise<void>;

export const nextTask: Pause = () => new Promise<void>((done) => setTimeout(done, 0));

// Pieces split into steps of at most `keys` variants each; a variant's pieces stay in one step, in their order.
export function byVariants(pieces: readonly Piece[], keys: number = STEPWISE.keys): Piece[][] {
  const order: string[] = [];
  const of = new Map<string, Piece[]>();
  for (const p of pieces) {
    let list = of.get(p.key);
    if (!list) {
      of.set(p.key, (list = []));
      order.push(p.key);
    }
    list.push(p);
  }
  const out: Piece[][] = [];
  for (let i = 0; i < order.length; i += keys) out.push(order.slice(i, i + keys).flatMap((k) => of.get(k)!));
  return out;
}

export type Stepped = {
  layer: StationLayer;
  bounds: ReturnType<typeof ownerBounds>;
  parts: ReturnType<typeof ownerParts>;
  // Main-thread time spent building, and time spent between steps (the browser's turns and the shader compile).
  busy: number;
  waited: number;
};

// Builds the station a step at a time into `items`, its pieces hidden until the end; `compile` compiles the shaders of
// what it is given off the frame (renderer.compileAsync). The caller adds `layer.group` to the scene and announces it.
export async function stationStepwise(items: Batches, compile: (o: THREE.Object3D) => Promise<unknown>, options: { reducedMotion?: boolean } = {}, pause: Pause = nextTask): Promise<Stepped> {
  const began = performance.now();
  let busy = 0;
  const timed = <T>(step: () => T): T => {
    const t = performance.now();
    try {
      return step();
    } finally {
      busy += performance.now() - t;
    }
  };
  const steps = stationSteps(options);
  let step = timed(() => steps.next());
  while (!step.done) {
    await pause();
    step = timed(() => steps.next());
  }
  const layer = step.value;
  const owners = new Set(layer.pieces.map((p) => p.owner));
  for (const part of byVariants(layer.pieces)) {
    await pause();
    timed(() => {
      items.extend(part);
      for (const p of part) items.setHidden(p.owner, true);
    });
  }
  await pause();
  const bounds = timed(() => ownerBounds(layer.pieces, items.prototype));
  await pause();
  const parts = timed(() => ownerParts(layer.pieces, items.prototype));
  await Promise.all([compile(layer.group), compile(items.group)]).catch(() => {});
  timed(() => {
    for (const o of owners) items.setHidden(o, false);
  });
  return { layer, bounds, parts, busy, waited: performance.now() - began - busy };
}

// The station for the screen: a step at a time on the live screen, at once for a still or a demo.
export async function stationFor(items: Batches, compile: (o: THREE.Object3D) => Promise<unknown>, live: boolean, reducedMotion = false): Promise<Stepped> {
  if (live) return stationStepwise(items, compile, { reducedMotion });
  const began = performance.now();
  const layer = loadStation({ reducedMotion });
  items.extend(layer.pieces);
  return { layer, bounds: ownerBounds(layer.pieces, items.prototype), parts: ownerParts(layer.pieces, items.prototype), busy: performance.now() - began, waited: 0 };
}
