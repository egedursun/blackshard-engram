import { PACK } from "./rules";

export type PackState = { percent: number; bytes: number | null; total: number | null };

export type Poll = (on: (state: PackState | null) => void) => () => void;

export function percentOf(body: unknown): number | null {
  return packOf(body)?.percent ?? null;
}

export function packOf(body: unknown): PackState | null {
  const b = body as { ready?: unknown; percent?: unknown; bytes?: unknown; total?: unknown } | null;
  if (!b || b.ready !== false || typeof b.percent !== "number") return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  return { percent: b.percent, bytes: n(b.bytes), total: n(b.total) };
}

async function ask(): Promise<unknown> {
  const answer = await fetch(PACK.route, { cache: "no-store" });
  return answer.ok ? answer.json().catch(() => null) : null;
}

export function pollPack(on: (state: PackState | null) => void, asking: () => Promise<unknown> = ask, after = (run: () => void) => void setTimeout(run, PACK.pollMs)): () => void {
  let stopped = false;
  const poll = async () => {
    const answer = await asking().then(packOf, () => undefined);
    if (stopped) return;
    if (answer !== undefined) on(answer);
    if (answer !== null) after(() => void poll());
  };
  void poll();
  return () => {
    stopped = true;
  };
}
