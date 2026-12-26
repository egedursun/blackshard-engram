type Throw = { name: string; points: number; double: boolean };

const DOUBLES_FIRST = [20, 16, 8, 18, 12, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];

function throws(): Throw[] {
  const out: Throw[] = [];
  for (let n = 20; n >= 1; n--) out.push({ name: `T${n}`, points: n * 3, double: false });
  out.push({ name: "25", points: 25, double: false });
  for (let n = 20; n >= 1; n--) out.push({ name: `S${n}`, points: n, double: false });
  for (let n = 20; n >= 1; n--) out.push({ name: `D${n}`, points: n * 2, double: true });
  out.push({ name: "Bull", points: 50, double: true });
  return out;
}

const ALL = throws();
const FINISHES = [...DOUBLES_FIRST.map((n) => ALL.find((t) => t.name === `D${n}`)!), ALL.find((t) => t.name === "Bull")!];

function setupRank(t: Throw): number {
  if (t.name.startsWith("T") && t.points > 20) return 100 - t.points;
  if (t.name.startsWith("S")) return 200 - t.points;
  if (t.name === "25") return 250;
  if (t.name.startsWith("T")) return 300 - t.points;
  return 400 - t.points;
}

const SETUPS = [...ALL].sort((a, b) => setupRank(a) - setupRank(b));

const memo = new Map<string, string[] | null>();

export function checkout(left: number, darts: number): string[] | null {
  const key = `${left}:${darts}`;
  if (memo.has(key)) return memo.get(key)!;
  let found: string[] | null = null;
  for (let use = 1; use <= darts && !found; use++) found = route(left, use);
  memo.set(key, found);
  return found;
}

function route(left: number, darts: number): string[] | null {
  if (darts === 1) {
    const f = FINISHES.find((t) => t.points === left);
    return f ? [f.name] : null;
  }
  for (const f of FINISHES) {
    const rest = left - f.points;
    if (rest <= 0) continue;
    const before = setup(rest, darts - 1);
    if (before) return [...before, f.name];
  }
  return null;
}

function setup(left: number, darts: number): string[] | null {
  if (darts === 1) {
    const t = SETUPS.find((s) => s.points === left);
    return t ? [t.name] : null;
  }
  for (const t of SETUPS) {
    if (t.points >= left) continue;
    const rest = setup(left - t.points, darts - 1);
    if (rest) return [t.name, ...rest];
  }
  return null;
}
