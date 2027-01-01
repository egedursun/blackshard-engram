// `waitFor` retries only while its callback throws: a callback that returns `querySelector`'s null resolves at once
// with null, and the click after it fails on a slow runner before a lazy pane has drawn ("Unable to fire a click
// event", the CI shards). `present` throws until the element is there, so `waitFor(() => present(...))` waits for it.
export function present<T>(found: T | null | undefined, what = "the element"): T {
  if (found === null || found === undefined) throw new Error(`${what} is not there yet`);
  return found;
}

// How long a test waits for a lazily loaded pane or dialog to draw (vitest's default 1 s is too short on CI runners).
export const LAZY = { timeout: 10_000 };
