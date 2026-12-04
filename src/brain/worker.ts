import { generate } from "./generate";

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  const data = generate(event.data);
  const sets = [data.cortex, data.deep];
  const transfer: ArrayBuffer[] = [data.mesh.V.buffer as ArrayBuffer, data.mesh.N.buffer as ArrayBuffer];
  for (const s of sets) for (const a of [s.P, s.N, s.D, s.C, s.R, s.T, s.O]) transfer.push(a.buffer as ArrayBuffer);
  (self as unknown as Worker).postMessage({ V: data.mesh.V, N: data.mesh.N, cortex: data.cortex, deep: data.deep }, transfer);
};
