import type { Piece } from "./instancer";

// The live screen builds the station a step at a time and gives the browser a turn between steps, so the panel's
// sign-in, the socket and the house's frames are not held behind one long task. `keys`: how many item variants one
// step adds to the batches (each variant builds its model once; a step of 40 takes a few tens of milliseconds).
export const STEPWISE = { keys: 40 };

export type Pause = () => Promise<void>;

export const nextTask: Pause = () => new Promise<void>((done) => setTimeout(done, 0));

export async function runSteps<T>(steps: Generator<void, T>, pause: Pause = nextTask): Promise<T> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await pause();
  }
}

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
