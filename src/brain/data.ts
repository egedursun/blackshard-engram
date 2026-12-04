import { BRAIN_META } from "./catalog";
import type { BrainData, PointSet } from "./generate";

interface Generated {
  V: Float32Array;
  N: Float32Array;
  cortex: PointSet;
  deep: PointSet;
}

let pending: Promise<BrainData> | null = null;

function generateInWorker(buffer: ArrayBuffer): Promise<Generated> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  return new Promise<Generated>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Generated>) => resolve(e.data);
    worker.onerror = (e) => reject(new Error(e.message || "brain worker"));
    worker.onmessageerror = () => reject(new Error("brain worker"));
    worker.postMessage(buffer, [buffer]);
  }).finally(() => worker.terminate());
}

export function loadBrain(): Promise<BrainData> {
  if (pending) return pending;
  pending = (async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}brain/brain.bin`);
    if (!response.ok) throw new Error(`brain ${response.status}`);
    const buffer = await response.arrayBuffer();
    const result = await generateInWorker(buffer.slice(0));
    const { nv, nf, ncat } = BRAIN_META;
    const F = new Uint16Array(buffer, nv * 6, nf * 3);
    const sdOffset = nv * 6 + nf * 6 + nv * 2;
    const SD = Array.from({ length: ncat }, (_, j) => new Int8Array(buffer, sdOffset + j * nv, nv));
    return { mesh: { V: result.V, N: result.N, F, SD }, cortex: result.cortex, deep: result.deep };
  })();
  pending.catch(() => {
    pending = null;
  });
  return pending;
}
