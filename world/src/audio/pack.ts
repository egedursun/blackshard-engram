import { PACK } from "./rules";

export type Poll = (on: (percent: number | null) => void) => () => void;

export function percentOf(body: unknown): number | null {
  const b = body as { ready?: unknown; percent?: unknown } | null;
  return b && b.ready === false && typeof b.percent === "number" ? b.percent : null;
}

async function ask(): Promise<unknown> {
  const answer = await fetch(PACK.route, { cache: "no-store" });
  return answer.ok ? answer.json().catch(() => null) : null;
}

export function pollPack(on: (percent: number | null) => void, asking: () => Promise<unknown> = ask, after = (run: () => void) => void setTimeout(run, PACK.pollMs)): () => void {
  let stopped = false;
  const poll = async () => {
    const answer = await asking().then(percentOf, () => undefined);
    if (stopped) return;
    if (answer !== undefined) on(answer);
    if (answer !== null) after(() => void poll());
  };
  void poll();
  return () => {
    stopped = true;
  };
}
