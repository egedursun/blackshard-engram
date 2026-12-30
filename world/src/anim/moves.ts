import { animations } from "./animations";
import { EK_B, EXTRA_IDS } from "./ekb";
import type { Group, Kit, MoveDef } from "./kits/types";

export type Handoff = { from: string; at: number };

export type MoveTable = {
  MOVES: MoveDef[];
  HANDOFF: Record<string, Handoff>;
  move(id: string): MoveDef;
  hasMove(id: string): boolean;
  kitOf(kind: string): Kit | undefined;
};

export const LOAD = { retry: 1000, tries: 5 };

type Slot = { table: MoveTable | null; loading: Promise<MoveTable> | null; waiting: (() => void)[] };

const holder = globalThis as { __engramMoves?: Slot };
const slot: Slot = (holder.__engramMoves ??= { table: null, loading: null, waiting: [] });

// Each move's group while the kits still load: the timing table (assets/animations.json), which is written from the
// move definitions themselves and so names every move the kits will (the stations' and venues' too), then the Ek B
// lines for any the table does not time.
const groups = new Map<string, Group>([...[...EK_B, ...EXTRA_IDS].map((l) => [l.id, l.group] as const), ...animations.map((a) => [a.id, a.group] as const)]);

export function useMoves(table: MoveTable): void {
  slot.table = table;
  const waiting = slot.waiting.splice(0);
  for (const f of waiting) f();
}

export function movesReady(): boolean {
  return slot.table !== null;
}

export function whenMoves(f: () => void): void {
  if (slot.table) f();
  else slot.waiting.push(f);
}

export function loadMoves(load: () => Promise<MoveTable> = () => import("./kits"), wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<MoveTable> {
  if (slot.table) return Promise.resolve(slot.table);
  if (!slot.loading) {
    const attempt = async (n: number): Promise<MoveTable> => {
      try {
        return await load();
      } catch (e) {
        if (n + 1 >= LOAD.tries) throw e;
        await wait(LOAD.retry * (n + 1));
        return attempt(n + 1);
      }
    };
    slot.loading = attempt(0).then(
      (t) => {
        useMoves(t);
        return t;
      },
      (e) => {
        slot.loading = null;
        throw e;
      },
    );
  }
  return slot.loading;
}

function table(id: string): MoveTable {
  if (!slot.table) throw new Error(`moves are still loading: ${id}`);
  return slot.table;
}

export function move(id: string): MoveDef {
  return table(id).move(id);
}

export function hasMove(id: string): boolean {
  return slot.table ? slot.table.hasMove(id) : false;
}

export function kitOf(kind: string): Kit | undefined {
  return table(kind).kitOf(kind);
}

export function handoff(id: string): Handoff | undefined {
  return slot.table?.HANDOFF[id];
}

export function groupOf(id: string): Group | null {
  if (slot.table) return slot.table.hasMove(id) ? slot.table.move(id).group : null;
  return groups.get(id) ?? null;
}
