type Fiber = { tag: number; flags: number; type: unknown; child: Fiber | null; sibling: Fiber | null; alternate: Fiber | null };
type Root = { current: Fiber };

const COMPONENTS = new Set([0, 1, 11, 14, 15]);
const PERFORMED_WORK = 1;

export const renders = { on: false, count: 0, by: new Map<string, number>() };

function nameOf(f: Fiber): string {
  const t = f.type as { displayName?: string; name?: string; render?: { name?: string }; type?: { name?: string } } | null;
  return t?.displayName ?? t?.name ?? t?.render?.name ?? t?.type?.name ?? "anonymous";
}

function count(root: Root): void {
  const stack: [Fiber, Fiber | null][] = [[root.current, root.current.alternate]];
  while (stack.length) {
    const [next, prev] = stack.pop()!;
    if (COMPONENTS.has(next.tag) && (prev === null || (next.flags & PERFORMED_WORK) === PERFORMED_WORK)) {
      renders.count++;
      const name = nameOf(next);
      renders.by.set(name, (renders.by.get(name) ?? 0) + 1);
    }
    if (prev === null) for (let c = next.child; c; c = c.sibling) stack.push([c, null]);
    else if (next.child !== prev.child) for (let c = next.child; c; c = c.sibling) stack.push([c, c.alternate]);
  }
}

const scope = globalThis as Record<string, unknown>;
scope.__REACT_DEVTOOLS_GLOBAL_HOOK__ ??= {
  supportsFiber: true,
  isDisabled: false,
  renderers: new Map(),
  inject(this: { renderers: Map<number, unknown> }, renderer: unknown) {
    const id = this.renderers.size + 1;
    this.renderers.set(id, renderer);
    return id;
  },
  onScheduleFiberRoot() {},
  onCommitFiberUnmount() {},
  onPostCommitFiberRoot() {},
  checkDCE() {},
  onCommitFiberRoot(_id: number, root: Root) {
    if (renders.on) count(root);
  },
};
